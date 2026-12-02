import type { Express } from 'express'
import { Writable } from 'node:stream'
import { createApp } from '../src/app.js'
import type { AppConfig } from '../src/config/env.js'
import { createLogger, type Logger } from '../src/lib/logger.js'
import { AppError } from '../src/lib/errors.js'
import { requireJson } from '../src/middleware/requireJson.js'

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

export function createTestApp(overrides: Partial<AppConfig> = {}): TestApp {
  const logs = captureLogs()
  const app = createApp({ config: testConfig(overrides), logger: logs.logger, configureTestRoutes: testRoutes })
  return { app, logs }
}

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
