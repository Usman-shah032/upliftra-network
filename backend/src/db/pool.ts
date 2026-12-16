import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import { Pool, type PoolConfig } from 'pg'
import { AppError } from '../lib/errors.js'
import type { Logger } from '../lib/logger.js'
import type { DatabaseConfig } from './config.js'
import { DATABASE_SCHEMA, RUNTIME_TABLE_GRANTS, type AccountTableName } from './constants.js'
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
  /** Resolves with a driver result; the probe reads its `rows` and nothing else. */
  query(text: string): Promise<unknown>
  /** Releasing with an error destroys the client instead of returning it to the pool. */
  release(err?: Error): void
}

export interface CloseResult {
  readonly forced: boolean
}

export interface DatabaseProbe {
  /**
   * Readiness check. Resolves when one bounded, read-only catalog query
   * through the pool succeeds within the readiness deadline AND reports
   * every required application table as present in schema `upliftra` with
   * the privilege the runtime role needs (see `READINESS_REQUIRED_TABLES`);
   * rejects with `AppError('DATABASE_UNAVAILABLE', 503)` whose `cause`
   * holds the underlying failure for safe server-side classification.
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

export type ReadinessPrivilege = 'USAGE' | 'SELECT' | 'INSERT' | 'UPDATE' | 'DELETE'

/**
 * One privilege the readiness probe requires: on the application schema
 * (`USAGE`), on a table, or on one column of a table (column-level INSERT or
 * UPDATE, where the matrix grants exactly those columns and never the
 * table-level privilege).
 */
export interface ReadinessCheck {
  readonly name: string
  readonly privilege: ReadinessPrivilege
  readonly column: string | null
}

/**
 * Everything the runtime role must hold for the API to work, derived from
 * the privilege matrix (`RUNTIME_TABLE_GRANTS`) so a future table or column
 * joins the check automatically:
 *
 * - `USAGE` on schema `upliftra`;
 * - table-level SELECT where the role reads the table, table-level INSERT
 *   where the matrix says `'all'`, table-level DELETE where granted;
 * - column-level INSERT for a column list, column-level UPDATE for every
 *   updatable column. Table-level UPDATE is never granted by design and is
 *   therefore never required.
 *
 * `schema_migrations` is excluded on purpose: the runtime role has no access
 * to it, so the probe cannot and must not compare migration history. Only
 * positive requirements are checked; the absence of privileges the matrix
 * forbids is the migrator-role verification's job, not readiness.
 */
export const READINESS_REQUIRED_CHECKS: readonly ReadinessCheck[] = [
  { name: DATABASE_SCHEMA, privilege: 'USAGE', column: null },
  ...(Object.entries(RUNTIME_TABLE_GRANTS) as Array<[AccountTableName, (typeof RUNTIME_TABLE_GRANTS)[AccountTableName]]>).flatMap(
    ([name, grant]): ReadinessCheck[] => {
      const checks: ReadinessCheck[] = []
      if (grant.select) checks.push({ name, privilege: 'SELECT', column: null })
      if (grant.insert === 'all') checks.push({ name, privilege: 'INSERT', column: null })
      else if (grant.insert !== false) for (const column of grant.insert) checks.push({ name, privilege: 'INSERT', column })
      if (grant.update !== false) for (const column of grant.update) checks.push({ name, privilege: 'UPDATE', column })
      if (grant.delete) checks.push({ name, privilege: 'DELETE', column: null })
      return checks
    },
  ),
]

/** The tables the probe requires (every table with at least one check). */
export const READINESS_REQUIRED_TABLES: readonly AccountTableName[] = [
  ...new Set(READINESS_REQUIRED_CHECKS.filter((check) => check.privilege !== 'USAGE').map((check) => check.name as AccountTableName)),
]

function sqlLiteral(value: string | null): string {
  if (value === null) return 'NULL'
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(value)) throw new Error('readiness check names must be plain identifiers')
  return `'${value}'`
}

/**
 * One read-only statement against the system catalogue that answers every
 * required check with `granted` = true, false, or NULL when the object does
 * not exist (schema, table or column), so a missing object never turns into
 * a query error. It touches no application row, needs only the catalogue
 * access every role has, runs under the pool's `statement_timeout`, and
 * every name in it is a constant of this module validated as a plain
 * identifier (never input), so inlining them keeps the client interface to
 * a plain text query.
 */
export const READINESS_SQL = [
  'WITH required(name, privilege, column_name) AS (',
  `  VALUES ${READINESS_REQUIRED_CHECKS.filter((check) => check.privilege !== 'USAGE')
    .map((check, index) => `(${sqlLiteral(check.name)}, ${sqlLiteral(check.privilege)}, ${index === 0 ? 'NULL::text' : sqlLiteral(check.column)})`)
    .join(',\n         ')}`,
  '), app_tables AS (',
  '  SELECT c.oid, c.relname',
  '    FROM pg_catalog.pg_class c',
  '    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace',
  `   WHERE n.nspname = ${sqlLiteral(DATABASE_SCHEMA)}`,
  "     AND c.relkind IN ('r', 'p')",
  ')',
  `SELECT ${sqlLiteral(DATABASE_SCHEMA)} AS name, 'USAGE' AS privilege, NULL::text AS column_name,`,
  `       (SELECT pg_catalog.has_schema_privilege(n.oid, 'USAGE') FROM pg_catalog.pg_namespace n WHERE n.nspname = ${sqlLiteral(DATABASE_SCHEMA)}) AS granted`,
  'UNION ALL',
  'SELECT r.name, r.privilege, r.column_name,',
  '       CASE WHEN t.oid IS NULL THEN NULL',
  '            WHEN r.column_name IS NULL THEN pg_catalog.has_table_privilege(t.oid, r.privilege)',
  '            WHEN a.attnum IS NULL THEN NULL',
  '            ELSE pg_catalog.has_column_privilege(t.oid, a.attnum, r.privilege)',
  '       END AS granted',
  '  FROM required r',
  '  LEFT JOIN app_tables t ON t.relname = r.name',
  '  LEFT JOIN pg_catalog.pg_attribute a',
  '         ON r.column_name IS NOT NULL AND a.attrelid = t.oid AND a.attname = r.column_name',
  '        AND a.attnum > 0 AND NOT a.attisdropped',
].join('\n')

// The first VALUES row carries the only explicit type, so it must be a
// table-level check (column NULL): SELECT on the first table of the matrix.
if (READINESS_REQUIRED_CHECKS[1]?.column !== null) throw new Error('readiness: the first table check must be table-level')

export interface ReadinessRow {
  readonly name: string
  readonly privilege: string
  readonly column_name: string | null
  /** true / false from the catalogue; null when the schema, table or column does not exist. */
  readonly granted: boolean | null
}

export interface SchemaVerdict {
  /** `missing` when schema `upliftra` does not exist, `no_usage` when the role cannot use it. */
  readonly schema: 'ok' | 'missing' | 'no_usage'
  /** Required tables absent from the schema. */
  readonly missingTables: readonly string[]
  /** Required columns absent from an existing table, as `table.column`. */
  readonly missingColumns: readonly string[]
  /** Existing objects without the privilege the role needs, as `PRIVILEGE table` or `PRIVILEGE table.column`. */
  readonly missingPrivileges: readonly string[]
}

function checkKey(check: { name: string; privilege: string; column: string | null }): string {
  return `${check.privilege} ${check.name}${check.column === null ? '' : `.${check.column}`}`
}

/** Pure comparison of the catalogue rows against the required checks. A check without a row counts as not granted. */
export function verifyReadinessRows(rows: readonly ReadinessRow[]): SchemaVerdict {
  const byKey = new Map(rows.map((row) => [checkKey({ name: row.name, privilege: row.privilege, column: row.column_name }), row]))
  const usage = byKey.get(`USAGE ${DATABASE_SCHEMA}`)
  const schema = usage === undefined || usage.granted === null ? 'missing' : usage.granted ? 'ok' : 'no_usage'
  const missingTables = new Set<string>()
  const missingColumns = new Set<string>()
  const missingPrivileges: string[] = []
  for (const check of READINESS_REQUIRED_CHECKS) {
    if (check.privilege === 'USAGE') continue
    const row = byKey.get(checkKey(check))
    if (row === undefined || row.granted === null) {
      // No such object. A column-level check whose table exists (some
      // other row of that table came back non-null) names the column;
      // otherwise the table itself is missing.
      const tableExists = rows.some((r) => r.name === check.name && r.granted !== null)
      if (check.column !== null && tableExists) missingColumns.add(`${check.name}.${check.column}`)
      else missingTables.add(check.name)
      continue
    }
    if (row.granted !== true) missingPrivileges.push(checkKey(check))
  }
  return { schema, missingTables: [...missingTables], missingColumns: [...missingColumns], missingPrivileges }
}

export function isReady(verdict: SchemaVerdict): boolean {
  return verdict.schema === 'ok' && verdict.missingTables.length === 0 && verdict.missingColumns.length === 0 && verdict.missingPrivileges.length === 0
}

function readinessRows(result: unknown): readonly ReadinessRow[] | undefined {
  const rows = (result as { rows?: unknown })?.rows
  if (!Array.isArray(rows)) return undefined
  const parsed: ReadinessRow[] = []
  for (const row of rows) {
    if (typeof row !== 'object' || row === null) return undefined
    const { name, privilege, column_name, granted } = row as Record<string, unknown>
    if (typeof name !== 'string' || typeof privilege !== 'string') return undefined
    if (column_name !== null && column_name !== undefined && typeof column_name !== 'string') return undefined
    if (granted !== null && granted !== undefined && typeof granted !== 'boolean') return undefined
    parsed.push({ name, privilege, column_name: column_name ?? null, granted: granted ?? null })
  }
  return parsed
}

class SchemaMismatch extends Error {
  constructor() {
    super('the application schema, a required table, column or privilege is missing')
    this.name = 'SchemaMismatch'
  }
}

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
 * client, run the catalogue query, compare, release it. Every `ping()` caller, however many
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
  /** The last schema verdict logged at warn; repeats of the same verdict go to debug (readiness is polled). */
  let lastSchemaWarning: string | undefined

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
    let result: unknown
    try {
      result = await client.query(READINESS_SQL)
    } catch (err) {
      client.release(err instanceof Error ? err : new Error('readiness query failed'))
      throw unavailable('query', err)
    }
    // The statement succeeded, so the connection is healthy and goes back to
    // the pool whatever the verdict; a schema gap is a deployment fault, not
    // a connection fault.
    client.release()
    const rows = readinessRows(result)
    const verdict = rows ? verifyReadinessRows(rows) : undefined
    if (!verdict || !isReady(verdict)) {
      // Table, column and privilege names are constants of this backend,
      // never data, so naming them is safe and is exactly what an operator
      // needs after a deploy. Readiness is polled, so the same verdict is
      // warned once and then repeated at debug until it changes or the
      // probe succeeds.
      const fields = {
        operation: 'readiness',
        schema: verdict?.schema ?? 'unparsed',
        missingTables: verdict?.missingTables ?? [],
        missingColumns: verdict?.missingColumns ?? [],
        missingPrivileges: verdict?.missingPrivileges ?? [],
        parsed: verdict !== undefined,
      }
      const key = JSON.stringify(fields)
      const level = key === lastSchemaWarning ? 'debug' : 'warn'
      lastSchemaWarning = key
      logger[level](fields, 'readiness: the application schema, a required table, column or privilege is missing for the runtime role')
      throw unavailable('schema', new SchemaMismatch())
    }
    lastSchemaWarning = undefined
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
