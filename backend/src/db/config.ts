import { isAbsolute } from 'node:path'
import { z } from 'zod'
import { EnvValidationError, type EnvIssue, type EnvSource, type NodeEnv } from '../config/env.js'

/**
 * Database configuration: explicit `DATABASE_*` variables only, validated
 * against an allowlist of approved runtime identities.
 *
 * Two identities exist today. Each is a complete tuple (host, port, database,
 * user, TLS mode); a partial match is rejected, and no other host, database
 * or user is accepted at runtime:
 *
 * - `cloud`: the Supabase Session Pooler host, port 5432, database
 *   `postgres`, user `upliftra_app.<project-ref>`, verified TLS. This is the
 *   DEVELOPMENT environment (NODE_ENV development). The project reference
 *   is not committed; only its shape is checked.
 * - `local-test`: 127.0.0.1:5432, database `upliftra_test`, user
 *   `upliftra_test_user`. Only for NODE_ENV test, and the only identity for
 *   which `DATABASE_SSL_MODE=disable` is accepted.
 *
 * NODE_ENV production has no approved identity yet and fails closed, so the
 * development project can never be mistaken for a production deployment.
 *
 * Validating these values proves the configuration names an approved
 * identity. It does not prove what the server will grant; that is checked
 * against server-reported identity by `testGuard.ts` before any test query.
 *
 * Ambient PostgreSQL configuration is rejected outright: node-postgres reads
 * `PG*` variables for every option the caller leaves unset, `DATABASE_URL`
 * style strings can override explicit parameters, and
 * `NODE_TLS_REJECT_UNAUTHORIZED` would silently disable certificate checks.
 */

export const DATABASE_ENV_VARIABLES = [
  'DATABASE_HOST',
  'DATABASE_PORT',
  'DATABASE_NAME',
  'DATABASE_USER',
  'DATABASE_PASSWORD',
  'DATABASE_SSL_MODE',
  'DATABASE_SSL_CA_PATH',
  'DATABASE_POOL_MAX',
] as const
export type DatabaseEnvVariable = (typeof DATABASE_ENV_VARIABLES)[number]

/** Variables that must not be present alongside explicit database configuration. */
export const REJECTED_AMBIENT_VARIABLES: readonly string[] = [
  'DATABASE_URL',
  'POSTGRES_URL',
  'POSTGRESQL_URL',
  'PG_CONNECTION_STRING',
  'NODE_PG_FORCE_NATIVE',
  'NODE_TLS_REJECT_UNAUTHORIZED',
]
/** Any variable starting with `PG` (PGHOST, PGPASSWORD, PGSSLMODE, PGOPTIONS, ...). */
const AMBIENT_PG_PATTERN = /^PG[A-Z0-9_]*$/

export const APPROVED_CLOUD_HOSTS: readonly string[] = ['aws-1-ap-northeast-1.pooler.supabase.com']
export const CLOUD_PORT = 5432
export const CLOUD_DATABASE = 'postgres'
/** `upliftra_app.<project-ref>`; Supabase project references are 20 lowercase letters. */
export const CLOUD_RUNTIME_USER_PATTERN = /^upliftra_app\.[a-z]{20}$/

export const TEST_DATABASE_IDENTITY = {
  host: '127.0.0.1',
  port: 5432,
  name: 'upliftra_test',
  user: 'upliftra_test_user',
  schema: 'upliftra',
} as const

export const DEFAULT_CLOUD_POOL_MAX = 3
export const DEFAULT_TEST_POOL_MAX = 2
export const MAX_POOL_MAX = 10

export type DatabaseProfile = 'cloud' | 'local-test'

export type DatabaseSslConfig =
  | { readonly mode: 'verify-full'; readonly caPath: string }
  | { readonly mode: 'disable' }

export interface DatabaseConfig {
  readonly profile: DatabaseProfile
  readonly host: string
  readonly port: number
  readonly name: string
  readonly user: string
  /** Exactly as supplied: never trimmed, never logged. */
  readonly password: string
  readonly ssl: DatabaseSslConfig
  readonly poolMax: number
}

const RULES: Record<DatabaseEnvVariable, string> = {
  DATABASE_HOST: 'must be a hostname or IP address',
  DATABASE_PORT: 'must be an integer between 1 and 65535',
  DATABASE_NAME: 'must be a lowercase PostgreSQL identifier',
  DATABASE_USER: 'must be a PostgreSQL role name (letters, digits, underscore, dot)',
  DATABASE_PASSWORD: 'is required and must not be empty',
  DATABASE_SSL_MODE: 'must be verify-full or disable',
  DATABASE_SSL_CA_PATH: 'must be an absolute path to a PEM CA certificate when DATABASE_SSL_MODE is verify-full',
  DATABASE_POOL_MAX: `must be an integer between 1 and ${MAX_POOL_MAX}`,
}

const integerString = z
  .string()
  .regex(/^\d+$/)
  .transform((value) => Number(value))

const valueSchema = z.object({
  DATABASE_HOST: z.string().regex(/^[A-Za-z0-9.\-[\]:]+$/),
  DATABASE_PORT: integerString.pipe(z.number().int().min(1).max(65535)),
  DATABASE_NAME: z.string().regex(/^[a-z_][a-z0-9_]{0,62}$/),
  DATABASE_USER: z.string().regex(/^[A-Za-z0-9_.]{1,128}$/),
  DATABASE_PASSWORD: z.string().min(1),
  DATABASE_SSL_MODE: z.enum(['verify-full', 'disable']),
  DATABASE_SSL_CA_PATH: z.string().refine((value) => isAbsolute(value)).optional(),
  DATABASE_POOL_MAX: integerString.pipe(z.number().int().min(1).max(MAX_POOL_MAX)).optional(),
})

function pick(source: EnvSource): Partial<Record<DatabaseEnvVariable, string>> {
  const picked: Partial<Record<DatabaseEnvVariable, string>> = {}
  for (const name of DATABASE_ENV_VARIABLES) {
    const raw = source[name]
    if (typeof raw !== 'string') continue
    // The password is the only value kept byte-for-byte; everything else is a
    // host, number or path where surrounding whitespace is never meaningful.
    const value = name === 'DATABASE_PASSWORD' ? raw : raw.trim()
    if (value !== '') picked[name] = value
  }
  return picked
}

/** Names (never values) of ambient variables that would influence connections. */
export function findAmbientDatabaseVariables(source: EnvSource): string[] {
  return Object.keys(source)
    .filter((key) => source[key] !== undefined)
    .filter((key) => REJECTED_AMBIENT_VARIABLES.includes(key) || AMBIENT_PG_PATTERN.test(key))
    .sort()
}

/**
 * Parse database configuration from a string map.
 *
 * @throws {EnvValidationError} naming each offending variable and its rule;
 * values are never included.
 */
export function parseDatabaseEnv(source: EnvSource, nodeEnv: NodeEnv): DatabaseConfig {
  const issues: EnvIssue[] = []

  for (const name of findAmbientDatabaseVariables(source)) {
    issues.push({ variable: name, message: 'must not be set; only explicit DATABASE_* variables are accepted' })
  }
  if (issues.length > 0) throw new EnvValidationError(issues)

  const picked = pick(source)
  for (const name of ['DATABASE_HOST', 'DATABASE_PORT', 'DATABASE_NAME', 'DATABASE_USER', 'DATABASE_PASSWORD', 'DATABASE_SSL_MODE'] as const) {
    if (picked[name] === undefined) issues.push({ variable: name, message: 'is required' })
  }
  if (issues.length > 0) throw new EnvValidationError(issues)

  const result = valueSchema.safeParse(picked)
  if (!result.success) {
    const seen = new Set<string>()
    for (const issue of result.error.issues) {
      const variable = String(issue.path[0] ?? 'unknown')
      if (seen.has(variable)) continue
      seen.add(variable)
      issues.push({ variable, message: RULES[variable as DatabaseEnvVariable] ?? 'is invalid' })
    }
    throw new EnvValidationError(issues)
  }

  const v = result.data
  const profile = classifyIdentity(v.DATABASE_HOST, v.DATABASE_PORT, v.DATABASE_NAME, v.DATABASE_USER, nodeEnv, issues)

  let ssl: DatabaseSslConfig | undefined
  if (v.DATABASE_SSL_MODE === 'verify-full') {
    if (v.DATABASE_SSL_CA_PATH === undefined) {
      issues.push({ variable: 'DATABASE_SSL_CA_PATH', message: RULES.DATABASE_SSL_CA_PATH })
    } else {
      ssl = { mode: 'verify-full', caPath: v.DATABASE_SSL_CA_PATH }
    }
  } else if (profile === 'local-test') {
    ssl = { mode: 'disable' }
  } else {
    issues.push({
      variable: 'DATABASE_SSL_MODE',
      message: 'disable is only accepted for the isolated local test database under NODE_ENV=test',
    })
  }

  if (issues.length > 0 || profile === undefined || ssl === undefined) {
    throw new EnvValidationError(issues)
  }

  return {
    profile,
    host: v.DATABASE_HOST,
    port: v.DATABASE_PORT,
    name: v.DATABASE_NAME,
    user: v.DATABASE_USER,
    password: v.DATABASE_PASSWORD,
    ssl,
    poolMax: v.DATABASE_POOL_MAX ?? (profile === 'cloud' ? DEFAULT_CLOUD_POOL_MAX : DEFAULT_TEST_POOL_MAX),
  }
}

function classifyIdentity(
  host: string,
  port: number,
  name: string,
  user: string,
  nodeEnv: NodeEnv,
  issues: EnvIssue[],
): DatabaseProfile | undefined {
  const t = TEST_DATABASE_IDENTITY
  const isTest = host === t.host && port === t.port && name === t.name && user === t.user
  const isCloud =
    APPROVED_CLOUD_HOSTS.includes(host) && port === CLOUD_PORT && name === CLOUD_DATABASE && CLOUD_RUNTIME_USER_PATTERN.test(user)

  if (nodeEnv === 'test') {
    if (isTest) return 'local-test'
    reportIdentityMismatch(issues, 'test', { host: host === t.host, port: port === t.port, name: name === t.name, user: user === t.user })
    return undefined
  }

  if (nodeEnv === 'production') {
    // The provisioned Supabase project is the DEVELOPMENT environment. No
    // production database has been approved, so production fails closed
    // rather than silently reusing development credentials.
    for (const variable of ['DATABASE_HOST', 'DATABASE_PORT', 'DATABASE_NAME', 'DATABASE_USER'] as const) {
      issues.push({ variable, message: 'no production database identity has been approved yet; production startup is refused' })
    }
    return undefined
  }

  if (isCloud) return 'cloud'
  reportIdentityMismatch(issues, nodeEnv, {
    host: APPROVED_CLOUD_HOSTS.includes(host),
    port: port === CLOUD_PORT,
    name: name === CLOUD_DATABASE,
    user: CLOUD_RUNTIME_USER_PATTERN.test(user),
  })
  return undefined
}

function reportIdentityMismatch(
  issues: EnvIssue[],
  nodeEnv: NodeEnv,
  matches: { host: boolean; port: boolean; name: boolean; user: boolean },
): void {
  const message = `is not part of an approved runtime database identity for NODE_ENV=${nodeEnv}`
  if (!matches.host) issues.push({ variable: 'DATABASE_HOST', message })
  if (!matches.port) issues.push({ variable: 'DATABASE_PORT', message })
  if (!matches.name) issues.push({ variable: 'DATABASE_NAME', message })
  if (!matches.user) issues.push({ variable: 'DATABASE_USER', message })
}
