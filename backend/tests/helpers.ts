import type { Express } from 'express'
import { Writable } from 'node:stream'
import { createApp } from '../src/app.js'
import type { AppConfig } from '../src/config/env.js'
import type { DatabaseConfig } from '../src/db/config.js'
import type { PoolClientLike, PoolLike } from '../src/db/pool.js'
import { createLogger, type Logger } from '../src/lib/logger.js'
import { AppError } from '../src/lib/errors.js'
import { requireJson } from '../src/middleware/requireJson.js'
import type { ReadinessDependency } from '../src/modules/readiness/router.js'

export const TEST_ORIGIN = 'http://localhost:5173'

export function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    nodeEnv: 'test',
    host: '127.0.0.1',
    port: 5000,
    appOrigin: TEST_ORIGIN,
    logLevel: 'trace',
    trustProxy: false,
    shutdownTimeoutMs: 1000,
    ...overrides,
  }
}

export interface CapturedLogs {
  readonly logger: Logger
  /** Every log line written so far, parsed from JSON. */
  lines(): Record<string, unknown>[]
  /** Raw text of everything written so far. */
  raw(): string
}

/** A logger whose output is kept in memory so tests can inspect it. */
export function captureLogs(): CapturedLogs {
  let buffer = ''
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      buffer += chunk.toString()
      callback()
    },
  })
  const logger = createLogger({ level: 'trace', destination: stream })
  return {
    logger,
    raw: () => buffer,
    lines: () =>
      buffer
        .split('\n')
        .filter((line) => line.trim() !== '')
        .map((line) => JSON.parse(line) as Record<string, unknown>),
  }
}

/** Routes that only exist inside tests, used to exercise parsing and error paths. */
export function testRoutes(app: Express): void {
  app.post('/__test/echo', requireJson(), (req, res) => {
    res.status(200).json({ received: req.body as unknown })
  })
  app.get('/__test/error-app', () => {
    throw new AppError('EXPECTED_FAILURE', 422, 'Expected failure for tests.', {
      details: [{ path: 'field', message: 'is required' }],
    })
  })
  app.get('/__test/error-sync', () => {
    throw new Error('secret-sync-message')
  })
  app.get('/__test/error-async', async () => {
    await Promise.reject(new Error('secret-async-message'))
  })
  app.get('/__test/error-nested', () => {
    const root = new Error('postgres://dummy-db-user:dummy-db-pass@db.example.test/upliftra')
    const cause = new Error('verification failed for dummy-verification-token-321', { cause: root })
    throw new Error('outer with dummy-password-123 and dummy-session-token-456', { cause })
  })
  app.get('/__test/error-uncontrolled', () => {
    const error = new Error('dummy-message-secret-aaa')
    error.name = 'DummyNameSecret-bbb'
    Object.assign(error, { code: 'DUMMY_CODE_SECRET_CCC', stack: `Forged: dummy-stack-secret-ddd\n    at evil (dummy-frame-secret-eee:1:1)` })
    throw error
  })
  app.get('/__test/throw-string', () => {
    throw 'dummy-thrown-string-secret-fff'
  })
  app.get('/__test/throw-object', () => {
    throw { token: 'dummy-thrown-object-secret-ggg', message: 'dummy-object-message-hhh' }
  })
  app.get('/__test/headers-sent', (_req, res) => {
    res.status(200).write('partial')
    throw new Error('secret-after-headers')
  })
  app.get('/__test/slow', async (_req, res) => {
    await new Promise((resolve) => setTimeout(resolve, 300))
    res.status(200).json({ ok: true })
  })
  app.get('/__test/hang', () => {
    // Never responds; used to verify forced shutdown after the timeout.
  })
  app.get('/__test/items/:id', (req, res) => {
    res.status(200).json({ id: req.params['id'] })
  })
}

export interface TestApp {
  readonly app: Express
  readonly logs: CapturedLogs
}

export interface TestAppOptions {
  /** Readiness dependency for `/ready`; omitted means no database is attached. */
  readonly database?: ReadinessDependency
}

export function createTestApp(overrides: Partial<AppConfig> = {}, options: TestAppOptions = {}): TestApp {
  const logs = captureLogs()
  const app = createApp({
    config: testConfig(overrides),
    logger: logs.logger,
    database: options.database,
    configureTestRoutes: testRoutes,
  })
  return { app, logs }
}

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

/** Synthetic local-test database configuration; the password is a dummy and never used to connect. */
export function testDatabaseConfig(overrides: Partial<DatabaseConfig> = {}): DatabaseConfig {
  return {
    profile: 'local-test',
    host: '127.0.0.1',
    port: 5432,
    name: 'upliftra_test',
    user: 'upliftra_test_user',
    password: 'dummy-test-password-not-real',
    ssl: { mode: 'disable' },
    poolMax: 2,
    ...overrides,
  }
}

/** Environment variables for a child process that must build a pool without ever connecting. */
export const CHILD_DATABASE_ENV: Record<string, string> = {
  DATABASE_HOST: '127.0.0.1',
  DATABASE_PORT: '5432',
  DATABASE_NAME: 'upliftra_test',
  DATABASE_USER: 'upliftra_test_user',
  DATABASE_PASSWORD: 'dummy-child-password-not-real',
  DATABASE_SSL_MODE: 'disable',
}

export interface FakePoolOptions {
  readonly connectDelayMs?: number
  readonly connectError?: Error
  readonly queryDelayMs?: number
  readonly queryError?: Error
  readonly endDelayMs?: number
}

export interface FakeClientRecord {
  /** Arguments of every `release()` call; `undefined` means released healthy. */
  readonly releases: (Error | undefined)[]
}

export interface FakePool {
  readonly pool: PoolLike
  readonly clients: FakeClientRecord[]
  readonly connects: () => number
  readonly ends: () => number
  emitError(err: Error): void
}

/** An in-memory stand-in for `pg.Pool`: no sockets, deterministic delays, recorded releases. */
export function createFakePool(options: FakePoolOptions = {}): FakePool {
  const clients: FakeClientRecord[] = []
  let connects = 0
  let ends = 0
  let errorListener: ((err: Error) => void) | undefined

  const wait = (ms: number | undefined) =>
    ms === undefined ? Promise.resolve() : new Promise<void>((resolve) => setTimeout(resolve, ms).unref())

  const pool: PoolLike = {
    totalCount: 0,
    idleCount: 0,
    waitingCount: 0,
    async connect(): Promise<PoolClientLike> {
      connects += 1
      await wait(options.connectDelayMs)
      if (options.connectError) throw options.connectError
      const record: FakeClientRecord = { releases: [] }
      clients.push(record)
      return {
        async query() {
          await wait(options.queryDelayMs)
          if (options.queryError) throw options.queryError
          return { rows: [{ '?column?': 1 }] }
        },
        release(err?: Error) {
          record.releases.push(err)
        },
      }
    },
    async end() {
      ends += 1
      await wait(options.endDelayMs)
    },
    on(_event, listener) {
      errorListener = listener
      return pool
    },
  }

  return {
    pool,
    clients,
    connects: () => connects,
    ends: () => ends,
    emitError: (err) => errorListener?.(err),
  }
}
