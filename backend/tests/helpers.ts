import type { Express } from 'express'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Writable } from 'node:stream'
import { pathToFileURL } from 'node:url'
import { createApp } from '../src/app.js'
import { createAuthModule, type AuthModule } from '../src/auth/module.js'
import type { EdgeConfig } from '../src/config/edge.js'
import type { AppConfig } from '../src/config/env.js'
import type { DatabaseConfig } from '../src/db/config.js'
import { READINESS_REQUIRED_CHECKS, type PoolClientLike, type PoolLike, type ReadinessRow } from '../src/db/pool.js'
import { createLogger, type Logger } from '../src/lib/logger.js'
import { AppError } from '../src/lib/errors.js'
import { requireJson } from '../src/middleware/requireJson.js'
import { clientKey } from '../src/auth/rateLimit.js'
import { clientIp } from '../src/auth/request.js'
import type { ReadinessDependency } from '../src/modules/readiness/router.js'
import { createEmailDispatcher, type EmailDispatcher } from '../src/email/dispatcher.js'
import { createFakeEmailSender, type FakeEmailSender } from '../src/email/fake.js'
import { createManualClock, type ManualClock } from '../src/lib/clock.js'
import { createProfileModule, type ProfileModule } from '../src/profile/module.js'
import { createMembersModule, type MembersModule } from '../src/members/module.js'
import type { ObjectStorage } from '../src/storage/types.js'
import type { AccountCategory, LegalDocument } from '../src/db/constants.js'
import type { LegalVersions } from '../src/legal/requirements.js'
import { createFakeHasher, type FakeHasher } from './support/fake-hasher.js'
import { MemoryAuthStore } from './support/memory-auth-store.js'
import { MemoryProfileStore } from './support/memory-profile-store.js'
import { MemoryMembersStore } from './support/memory-members-store.js'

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
  // Under the edge-protected prefix: reports the identity every limiter and audit record would use.
  app.get('/api/v1/__test/identity', (req, res) => {
    res.status(200).json({ key: clientKey(req), ip: clientIp(req), edge: res.locals.edge ?? null })
  })
  app.post('/api/v1/__test/identity', requireJson(), (req, res) => {
    res.status(200).json({ key: clientKey(req), ip: clientIp(req), received: req.body as unknown })
  })
}

export interface TestApp {
  readonly app: Express
  readonly logs: CapturedLogs
}

export interface TestAppOptions {
  /** Log capture to build the app on; omitted means a fresh one. */
  readonly logs?: CapturedLogs
  /** Edge authentication; omitted means off (nothing mounted). */
  readonly edge?: EdgeConfig
  /** Readiness dependency for `/ready`; omitted means no database is attached. */
  readonly database?: ReadinessDependency
  /** Authentication module; omitted means no `/api/v1/auth` routes. */
  readonly auth?: AuthModule
  /** Profile module; omitted means no `/api/v1/profile` routes. */
  readonly profile?: ProfileModule
  /** Members module; omitted means no `/api/v1/members` routes. */
  readonly members?: MembersModule
}

export function createTestApp(overrides: Partial<AppConfig> = {}, options: TestAppOptions = {}): TestApp {
  const logs = options.logs ?? captureLogs()
  const app = createApp({
    config: testConfig(overrides),
    logger: logs.logger,
    edge: options.edge,
    database: options.database,
    auth: options.auth,
    profile: options.profile,
    members: options.members,
    configureTestRoutes: testRoutes,
  })
  return { app, logs }
}

/* ------------------------------------------------------------------------ */
/* Authentication harness: memory store, fake hasher, fake e-mail, clock     */
/* ------------------------------------------------------------------------ */

export const TEST_LEGAL: LegalVersions = { termsVersion: '2026-12-draft', privacyVersion: '2026-12-draft', adultEligibilityVersion: '2026-12-draft' }
export const TEST_EPOCH = new Date('2026-12-10T10:00:00.000Z')

/** The declarations a client sends when it accepts the given versions (the `legal` body of registration, the body of `/legal/accept`). */
export function legalDeclarations(versions: LegalVersions = TEST_LEGAL): Record<LegalDocument, { version: string; accepted: true }> {
  return {
    terms: { version: versions.termsVersion, accepted: true },
    privacy: { version: versions.privacyVersion, accepted: true },
    adult_eligibility: { version: versions.adultEligibilityVersion, accepted: true },
  }
}

export interface AuthHarness extends TestApp {
  readonly store: MemoryAuthStore
  readonly email: FakeEmailSender
  readonly hasher: FakeHasher
  readonly clock: ManualClock
  readonly module: AuthModule
  /** The module's background e-mail dispatcher (await `idle()` before asserting on an asynchronous failure). */
  readonly delivery: EmailDispatcher
  /** Profile side of the same harness: shares the account map and the clock. */
  readonly profileStore: MemoryProfileStore
  readonly profile: ProfileModule
  /** Member discovery over the same account, role, profile and picture maps. */
  readonly membersStore: MemoryMembersStore
  readonly members: MembersModule
}

export interface AuthHarnessOptions {
  readonly cookieSecure?: boolean
  readonly appOrigin?: string
  readonly limiters?: Parameters<typeof createAuthModule>[0]['limiters']
  /** Dispatcher limits for the harness; omitted means the production limits. */
  readonly deliveryLimits?: Parameters<typeof createEmailDispatcher>[0]['limits']
  readonly profileLimiters?: Parameters<typeof createProfileModule>[0]['limiters']
  readonly membersLimiters?: Parameters<typeof createMembersModule>[0]['limiters']
  /** Object storage for pictures; omitted means the explicit "none" provider (picture routes answer 503). */
  readonly storage?: ObjectStorage
  /** Admission limiter for receiving upload bodies; omitted means the production policy. */
  readonly pictureUploads?: Parameters<typeof createProfileModule>[0]['uploads']
  /** Absolute deadline for receiving one upload body (ms); omitted means the production policy. */
  readonly pictureUploadDeadlineMs?: number
  /** Admission limiter for picture decoding; omitted means the production policy. */
  readonly pictureProcessing?: Parameters<typeof createProfileModule>[0]['processing']
  /** Image pipeline double; omitted means the real sharp pipeline. */
  readonly processPicture?: Parameters<typeof createProfileModule>[0]['processPicture']
  /** Deterministic picture version generator for assertions on object keys. */
  readonly newPictureVersion?: () => string
  /** The current legal versions the module is built with; omitted means `TEST_LEGAL`. */
  readonly legal?: LegalVersions
  /** Whether the registration routes accept new accounts; omitted means open. */
  readonly registrationOpen?: boolean
  /** The categories `POST /register/complete` accepts; omitted means every category. */
  readonly registrationCategories?: readonly AccountCategory[]
  /** An existing store to build on (a second module over the same accounts, as after a deployment with new versions); omitted means a fresh one. */
  readonly store?: MemoryAuthStore
  /** The clock to build on, with `store`; omitted means a fresh manual clock at `TEST_EPOCH`. */
  readonly clock?: ManualClock
}

export function createAuthHarness(options: AuthHarnessOptions = {}): AuthHarness {
  const clock = options.clock ?? createManualClock(TEST_EPOCH)
  const store = options.store ?? new MemoryAuthStore(clock)
  const email = createFakeEmailSender()
  const hasher = createFakeHasher()
  const appOrigin = options.appOrigin ?? TEST_ORIGIN
  const logs = captureLogs()
  const delivery = createEmailDispatcher({ sender: email, logger: logs.logger, limits: options.deliveryLimits, clock })
  const module = createAuthModule({
    store,
    email,
    logger: logs.logger,
    delivery,
    hasher,
    clock,
    appOrigin,
    legal: options.legal ?? TEST_LEGAL,
    cookieSecure: options.cookieSecure ?? false,
    registrationOpen: options.registrationOpen,
    registrationCategories: options.registrationCategories,
    limiters: options.limiters,
  })
  const profileStore = new MemoryProfileStore(store, clock)
  const profile = createProfileModule({
    store: profileStore,
    clock,
    limiters: options.profileLimiters,
    storage: options.storage,
    uploads: options.pictureUploads,
    uploadDeadlineMs: options.pictureUploadDeadlineMs,
    processing: options.pictureProcessing,
    processPicture: options.processPicture,
    newPictureVersion: options.newPictureVersion,
  })
  const membersStore = new MemoryMembersStore(store, profileStore)
  const members = createMembersModule({ store: membersStore, profiles: profileStore, pictures: profile.pictures, clock, limiters: options.membersLimiters })
  const base = createTestApp({ appOrigin }, { logs, auth: module, profile, members })
  return { ...base, store, email, hasher, clock, module, delivery, profileStore, profile, membersStore, members }
}

/** Reads the raw token out of the first fake e-mail's link fragment. */
export function tokenFromEmail(text: string): string {
  const match = /#t=([A-Za-z0-9_-]{43})/.exec(text)
  if (!match) throw new Error('no token link in e-mail text')
  return match[1] as string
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

/* ------------------------------------------------------------------------ */
/* Offline network guard and isolated child processes                        */
/* ------------------------------------------------------------------------ */

export interface GuardTarget {
  readonly port?: number | string
  readonly host?: string
  readonly path?: string
}

export interface GuardVerdict {
  readonly allowed: boolean
  readonly reason: string
}

export interface OfflineGuard {
  readonly installed: true
  readonly mode: 'registry' | 'deny-all'
  evaluate(target: GuardTarget): GuardVerdict
  parseConnectArguments(args: unknown[]): GuardTarget
  allowPort(port: number): void
  revokePort(port: number): void
  allowedPorts(): number[]
  blockedAttempts(): ReadonlyArray<GuardTarget & { readonly reason: string }>
}

/**
 * The guard installed by `tests/support/offline-network-guard.mjs`. Throws
 * when absent so a suite started without the guard fails closed instead of
 * running with outbound networking available.
 */
export function offlineGuard(): OfflineGuard {
  const guard = (globalThis as { __upliftraOfflineGuard?: OfflineGuard }).__upliftraOfflineGuard
  if (!guard?.installed) {
    throw new Error('offline network guard is not installed; run the suite through "npm test"')
  }
  return guard
}

export const BACKEND_DIR = new URL('..', import.meta.url)
export const ENTRY_PATH = new URL('./src/index.ts', BACKEND_DIR)
export const GUARD_URL = new URL('./tests/support/offline-network-guard.mjs', BACKEND_DIR).href
export const TSX_LOADER_URL = pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href

/** Fresh empty working directory for a child process, under the (TEMP/TMP-controlled) temp root. */
export function createIsolatedWorkdir(prefix: string, files: Record<string, string> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content)
  return dir
}

/** Operating-system variables a Node child needs to start; nothing else is inherited. */
const PASSTHROUGH_OS_VARIABLES = ['PATH', 'SYSTEMROOT', 'WINDIR', 'COMSPEC'] as const

/**
 * Minimal, explicitly constructed child environment. The parent's
 * environment is never spread in: only the OS variables above, the isolated
 * temp directory, the network guard in deny-all mode, and the synthetic
 * values the test supplies.
 */
export function createIsolatedChildEnv(workdir: string, extra: Record<string, string>): Record<string, string> {
  const env: Record<string, string> = {}
  for (const name of PASSTHROUGH_OS_VARIABLES) {
    const value = process.env[name] ?? process.env[name.toLowerCase()] ?? process.env[name[0] + name.slice(1).toLowerCase()]
    if (value !== undefined) env[name] = value
  }
  env['TEMP'] = workdir
  env['TMP'] = workdir
  env['NODE_OPTIONS'] = `--import ${GUARD_URL}`
  env['UPLIFTRA_OFFLINE_GUARD_MODE'] = 'deny-all'
  return { ...env, ...extra }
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

/**
 * Synthetic e-mail configuration for the same child: the file outbox in a
 * temporary directory outside the tree. Nothing is ever sent, and the entry
 * point creates the directory only when a message is written. The caller
 * owns the directory: create it in a `before` hook and remove it in `after`.
 */
export function createChildEmailEnv(): { env: Record<string, string>; cleanup: () => void } {
  const directory = mkdtempSync(join(tmpdir(), 'upliftra-child-outbox-'))
  return {
    env: { EMAIL_PROVIDER: 'file', EMAIL_FROM: 'no-reply@upliftra.test', EMAIL_OUTBOX_DIR: directory },
    cleanup: () => rmSync(directory, { recursive: true, force: true }),
  }
}

export interface FakePoolOptions {
  readonly connectDelayMs?: number
  readonly connectError?: Error
  readonly queryDelayMs?: number
  readonly queryError?: Error
  readonly endDelayMs?: number
  /** Rows the readiness query answers with; defaults to every required table, fully granted. */
  readonly readinessRows?: readonly ReadinessRow[]
  /** Raw result for the readiness query (takes precedence over `readinessRows`); for malformed-result cases. */
  readonly readinessResult?: unknown
}

/** The catalogue rows of a database on which every migration is applied and granted as the matrix says: one row per required check, all granted. */
export function healthyReadinessRows(): ReadinessRow[] {
  return READINESS_REQUIRED_CHECKS.map((check) => ({ name: check.name, privilege: check.privilege, column_name: check.column, granted: true }))
}

/** Readiness rows as a database without the given table answers them: `granted` NULL for every check on it. */
export function readinessRowsWithoutTable(table: string): ReadinessRow[] {
  return healthyReadinessRows().map((row) => (row.name === table && row.privilege !== 'USAGE' ? { ...row, granted: null } : row))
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
          if (options.readinessResult !== undefined) return options.readinessResult
          return { rows: options.readinessRows ?? healthyReadinessRows() }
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
