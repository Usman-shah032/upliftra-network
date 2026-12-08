import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import { Pool, type PoolConfig } from 'pg'
import { AppError } from '../lib/errors.js'
import type { Logger } from '../lib/logger.js'
import type { DatabaseConfig } from './config.js'
import { schema, type Schema } from './schema/index.js'
import { loadVerifiedTls, type VerifiedTlsOptions } from './tls.js'

/**
 * Timeouts and sizes, chosen for a Supabase Free project behind the Session
 * Pooler (a small per-project connection quota) and a single API instance:
 *
 * - connect 5 s: long enough for a TLS handshake to Tokyo, short enough that
 *   a dead network fails fast; pg removes the pending request on expiry.
 * - statement 5 s (server side, sent at startup) and query 5 s (client side):
 *   no readiness or future request query should run longer; the server
 *   limit bounds work even if the client gives up.
 * - idle 30 s: idle pool clients are closed well before the pooler reclaims
 *   them, avoiding stale sockets.
 * - readiness 2 s: the documented upper bound for a `/ready` response.
 * - close 5 s: how long shutdown waits for the pool to drain before reporting
 *   a forced close.
 */
export const DATABASE_TIMEOUTS = {
  connectMs: 5_000,
  statementMs: 5_000,
  queryMs: 5_000,
  idleMs: 30_000,
  readinessMs: 2_000,
  closeMs: 5_000,
} as const

export const APPLICATION_NAME = 'upliftra-api'

/** Every option is explicit so node-postgres never consults `PG*` variables or `.pgpass`. */
export function buildPoolOptions(config: DatabaseConfig, tls: VerifiedTlsOptions | undefined): PoolConfig {
  return {
    host: config.host,
    port: config.port,
    database: config.name,
    user: config.user,
    password: config.password,
    ssl: tls ? { ca: [...tls.ca], rejectUnauthorized: tls.rejectUnauthorized, servername: tls.servername } : false,
    sslnegotiation: 'postgres',
    application_name: APPLICATION_NAME,
    max: config.poolMax,
    connectionTimeoutMillis: DATABASE_TIMEOUTS.connectMs,
    idleTimeoutMillis: DATABASE_TIMEOUTS.idleMs,
    statement_timeout: DATABASE_TIMEOUTS.statementMs,
    query_timeout: DATABASE_TIMEOUTS.queryMs,
    allowExitOnIdle: false,
  }
}

/** The subset of `pg.Pool` the readiness probe depends on; tests supply fakes. */
export interface PoolLike {
  connect(): Promise<PoolClientLike>
  end(): Promise<void>
  on(event: 'error', listener: (err: Error) => void): unknown
  readonly totalCount: number
  readonly idleCount: number
  readonly waitingCount: number
}

export interface PoolClientLike {
  query(text: string): Promise<unknown>
  /** Releasing with an error destroys the client instead of returning it to the pool. */
  release(err?: Error): void
}

export interface CloseResult {
  readonly forced: boolean
}

export interface DatabaseProbe {
  /**
   * Readiness check. Resolves when one `SELECT 1` through the pool succeeds
   * within the readiness deadline; rejects with
   * `AppError('DATABASE_UNAVAILABLE', 503)` whose `cause` holds the underlying
   * failure for safe server-side classification.
   */
  ping(): Promise<void>
  /**
   * Stops new checks, waits for the underlying operation and ends the pool,
   * all within `budgetMs`. Idempotent: later calls return the first result.
   */
  close(budgetMs?: number): Promise<CloseResult>
  readonly closing: boolean
}

export interface ProbeTimeouts {
  readonly readinessMs: number
  readonly closeMs: number
}

const READINESS_SQL = 'SELECT 1'

function unavailable(reason: string, cause?: unknown): AppError {
  return new AppError('DATABASE_UNAVAILABLE', 503, `The database is not available (${reason}).`, { cause })
}

class Deadline extends Error {
  constructor() {
    super('readiness deadline exceeded')
    this.name = 'Deadline'
  }
}

function deadline(ms: number): { promise: Promise<never>; clear: () => void } {
  let handle: NodeJS.Timeout | undefined
  const promise = new Promise<never>((_resolve, reject) => {
    handle = setTimeout(() => reject(new Deadline()), ms)
  })
  return {
    promise,
    clear: () => {
      if (handle) clearTimeout(handle)
    },
  }
}

/**
 * Readiness and shutdown behaviour over any pool-shaped object.
 *
 * There is at most ONE underlying database operation at any time: acquire a
 * client, run `SELECT 1`, release it. Every `ping()` caller, however many
 * arrive concurrently or in sequence, attaches to that operation and races
 * it against its own readiness deadline. A caller that times out gets a 503
 * while the operation keeps running to completion; the next caller attaches
 * to the same operation instead of starting another, so pool acquisitions
 * can never accumulate. Only once the operation settles does the next
 * `ping()` start a new one, so results are always fresh and never cached.
 *
 * The underlying operation itself is bounded by node-postgres: the pool's
 * `connectionTimeoutMillis` (a connection that completes after that is
 * parked idle by pg-pool, not leaked), the server-side `statement_timeout`
 * and the client-side `query_timeout`. node-postgres has no cancellation
 * API; when the client reports a failed or timed-out query it is released
 * with an error so pg-pool destroys it rather than reusing a connection that
 * may still have a statement in flight. Whether the server actually cancels
 * that statement is a server-side `statement_timeout` matter and is not
 * verified offline.
 */
export function createDatabaseProbe(pool: PoolLike, logger: Logger, timeouts: ProbeTimeouts): DatabaseProbe {
  let current: Promise<void> | undefined
  let closePromise: Promise<CloseResult> | undefined
  let closing = false

  pool.on('error', (err) => {
    logger.warn({ err, operation: 'database-idle-client' }, 'database idle client error')
  })

  async function runUnderlying(): Promise<void> {
    let client: PoolClientLike
    try {
      client = await pool.connect()
    } catch (err) {
      throw unavailable('connect', err)
    }
    try {
      await client.query(READINESS_SQL)
    } catch (err) {
      client.release(err instanceof Error ? err : new Error('readiness query failed'))
      throw unavailable('query', err)
    }
    client.release()
  }

  function underlying(): Promise<void> {
    if (!current) {
      current = runUnderlying().finally(() => {
        current = undefined
      })
      // A caller may give up before the operation settles; the operation's
      // own rejection is surfaced to whoever is still attached, so an
      // unobserved rejection here must not become an unhandled rejection.
      current.catch(() => undefined)
    }
    return current
  }

  return {
    get closing() {
      return closing
    },
    async ping() {
      if (closing) throw unavailable('closing')
      const limit = deadline(timeouts.readinessMs)
      try {
        await Promise.race([underlying(), limit.promise])
      } catch (err) {
        if (err instanceof Deadline) throw unavailable('timeout')
        throw err
      } finally {
        limit.clear()
      }
    },
    close(budgetMs = timeouts.closeMs) {
      if (closePromise) return closePromise
      closing = true
      closePromise = (async () => {
        const limit = deadline(budgetMs)
        try {
          if (current) await Promise.race([current.catch(() => undefined), limit.promise])
          await Promise.race([pool.end(), limit.promise])
          return { forced: false }
        } catch {
          return { forced: true }
        } finally {
          limit.clear()
        }
      })()
      return closePromise
    },
  }
}

export interface DatabaseHandle extends DatabaseProbe {
  readonly pool: Pool
  /**
   * Drizzle over the managed pool, typed with the account schema mirror
   * (`src/db/schema/`). Typing only: no query runs until a later approved
   * phase calls it, and construction never connects.
   */
  readonly orm: NodePgDatabase<Schema>
}

export interface CreateDatabaseOptions {
  readonly config: DatabaseConfig
  readonly logger: Logger
  /** Test hook: build the pool from the explicit options without connecting. */
  readonly createPool?: (options: PoolConfig) => Pool
  readonly timeouts?: ProbeTimeouts
}

/**
 * Builds the pool, the Drizzle instance and the probe. Nothing here opens a
 * socket: pg connects lazily on the first `connect()`/query, and the
 * certificate file is the only I/O performed.
 */
export function createDatabase({ config, logger, createPool, timeouts }: CreateDatabaseOptions): DatabaseHandle {
  const tls = config.ssl.mode === 'verify-full' ? loadVerifiedTls(config.ssl.caPath, config.host) : undefined
  const pool = (createPool ?? ((options) => new Pool(options)))(buildPoolOptions(config, tls))
  const probe = createDatabaseProbe(pool, logger, timeouts ?? DATABASE_TIMEOUTS)
  const orm = drizzle({ client: pool, schema })
  return {
    pool,
    orm,
    ping: () => probe.ping(),
    close: (budgetMs) => probe.close(budgetMs),
    get closing() {
      return probe.closing
    },
  }
}
