import { describeError } from '../lib/errors.js'
import { TEST_DATABASE_IDENTITY, type DatabaseConfig } from './config.js'

/**
 * Fail-closed guards for the owner-run integration test. Configuration
 * validation (`parseDatabaseEnv`) proves the variables name the approved
 * local test identity; the server-identity check below proves the connected
 * PostgreSQL session really is that identity with the expected privileges.
 * Both must pass before any other statement runs.
 */

export const TEST_IDENTITY_QUERY = `
SELECT
  current_database()                                   AS database_name,
  current_user::text                                   AS current_user_name,
  session_user::text                                   AS session_user_name,
  current_schema()                                     AS current_schema_name,
  host(inet_server_addr())                             AS server_address,
  inet_server_port()                                   AS server_port,
  has_schema_privilege('${TEST_DATABASE_IDENTITY.schema}', 'USAGE')  AS schema_usage,
  has_schema_privilege('${TEST_DATABASE_IDENTITY.schema}', 'CREATE') AS schema_create,
  split_part(version(), ' ', 2)                        AS server_version
`

export interface ServerIdentityRow {
  readonly database_name: string
  readonly current_user_name: string
  readonly session_user_name: string
  readonly current_schema_name: string | null
  readonly server_address: string | null
  readonly server_port: number | null
  readonly schema_usage: boolean
  readonly schema_create: boolean
  readonly server_version: string
}

export class TestDatabaseGuardError extends Error {
  readonly failures: readonly string[]

  constructor(failures: readonly string[]) {
    super(`Test database guard failed: ${failures.join('; ')}`)
    this.name = 'TestDatabaseGuardError'
    this.failures = failures
  }
}

/** Configuration-level guard: only the local test identity may be used by integration tests. */
export function assertTestDatabaseConfig(config: DatabaseConfig): void {
  const failures: string[] = []
  const t = TEST_DATABASE_IDENTITY
  if (config.profile !== 'local-test') failures.push('profile is not local-test')
  if (config.host !== t.host) failures.push('host is not the loopback test host')
  if (config.port !== t.port) failures.push('port is not the test port')
  if (config.name !== t.name) failures.push('database is not the test database')
  if (config.user !== t.user) failures.push('user is not the test runtime role')
  if (failures.length > 0) throw new TestDatabaseGuardError(failures)
}

/**
 * Server-reported identity guard. Every mismatch is reported by field name;
 * values are not echoed except the schema name, which is a fixed constant.
 * `current_schema()` must be exactly the application schema: the test roles
 * were provisioned with that `search_path`, so anything else (including
 * `public` or null) means the session is not the one that was approved.
 */
export function verifyServerIdentity(row: ServerIdentityRow | undefined): void {
  if (!row) throw new TestDatabaseGuardError(['identity query returned no row'])
  const failures: string[] = []
  const t = TEST_DATABASE_IDENTITY
  if (row.database_name !== t.name) failures.push('current_database() differs from the test database')
  if (row.current_user_name !== t.user) failures.push('current_user differs from the test runtime role')
  if (row.session_user_name !== t.user) failures.push('session_user differs from the test runtime role')
  if (row.current_schema_name !== t.schema) failures.push(`current_schema() is not ${t.schema}`)
  if (row.server_address !== t.host) failures.push('inet_server_addr() is not the loopback address')
  if (row.server_port !== t.port) failures.push('inet_server_port() is not the test port')
  if (row.schema_usage !== true) failures.push(`USAGE on schema ${t.schema} is missing`)
  if (row.schema_create !== false) failures.push(`CREATE on schema ${t.schema} must not be granted to the runtime role`)
  if (failures.length > 0) throw new TestDatabaseGuardError(failures)
}

export interface IdentityQueryClient {
  query(text: string): Promise<{ rows: unknown[] }>
}

/**
 * Runs the identity query on `client`, verifies it, and only then runs
 * `operation`. A guard failure propagates before `operation` is called.
 */
export async function runGuarded<T>(client: IdentityQueryClient, operation: () => Promise<T>): Promise<T> {
  const result = await client.query(TEST_IDENTITY_QUERY)
  verifyServerIdentity(result.rows[0] as ServerIdentityRow | undefined)
  return operation()
}

/**
 * Converts any failure of an integration step into an error whose message
 * and stack contain only the step name and the safe diagnostic fields.
 * Driver errors can quote hosts, users, SQL or connection details, and the
 * test runner prints whatever it is given, so the raw error never leaves
 * this function. Guard and configuration errors are already safe and are
 * passed through unchanged.
 */
export function sanitizeIntegrationError(step: string, error: unknown): Error {
  if (error instanceof TestDatabaseGuardError) return error
  if (error instanceof Error && error.name === 'EnvValidationError') return error
  const diagnostic = describeError(error)
  const parts = Object.entries(diagnostic).map(([key, value]) => `${key}=${String(value)}`)
  const safe = new Error(`integration step '${step}' failed: ${parts.join(' ')}`)
  safe.name = 'IntegrationStepError'
  safe.stack = `${safe.name}: ${safe.message}`
  return safe
}
