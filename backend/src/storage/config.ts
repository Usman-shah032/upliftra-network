import { EnvValidationError, type EnvIssue, type EnvSource, type NodeEnv } from '../config/env.js'

/**
 * Object storage configuration. Explicit `STORAGE_*` and `SUPABASE_STORAGE_*`
 * variables only; nothing is read from any other name, and in particular
 * never from `SUPABASE_URL`, `SUPABASE_KEY`, `SUPABASE_SERVICE_ROLE_KEY` or
 * any variable the Supabase CLI or dashboard might export.
 *
 * - `supabase` (any environment, and the only provider accepted in
 *   production): Supabase Storage over its HTTPS REST API with a dedicated
 *   named **secret** key (`sb_secret_...`). Needs `SUPABASE_STORAGE_URL`
 *   (the exact project origin), `SUPABASE_STORAGE_KEY` and `STORAGE_BUCKET`.
 * - unset or `none` (development and test only): no object storage. The
 *   picture routes answer 503 `STORAGE_UNAVAILABLE` before any mutation.
 *   Refused in production.
 * - There is no local file provider and never a fallback between providers.
 *
 * Credential model (documented residual risk): a Supabase secret key is an
 * elevated project credential. It bypasses Row Level Security and can act on
 * every bucket of the project; a dedicated named key gives independent
 * rotation and revocation, not reduced permissions. The key is therefore
 * server-only, is sent on the `apikey` header to the project origin only,
 * is never logged, never placed in an error, a diagnostic object or a
 * response, and never reaches the frontend. Legacy JWT keys (`service_role`,
 * `anon`, anything starting with `eyJ`) are refused by shape.
 *
 * Validation messages name the variable and the rule, never the value.
 */

export const STORAGE_ENV_VARIABLES = ['STORAGE_PROVIDER', 'SUPABASE_STORAGE_URL', 'SUPABASE_STORAGE_KEY', 'STORAGE_BUCKET'] as const
export type StorageEnvVariable = (typeof STORAGE_ENV_VARIABLES)[number]

export const STORAGE_PROVIDERS = ['none', 'supabase'] as const

export interface NoStorageConfig {
  readonly provider: 'none'
}

export interface SupabaseStorageConfig {
  readonly provider: 'supabase'
  /** Exact project origin, `https://<project ref>.supabase.co`, no path or trailing slash. */
  readonly url: string
  /** The `sb_secret_...` key; server-only. */
  readonly key: string
  readonly bucket: string
}

export type StorageConfig = NoStorageConfig | SupabaseStorageConfig

/** Exact Supabase project origin: `https://` + 20 lowercase letters + `.supabase.co`, nothing else. */
export const SUPABASE_PROJECT_ORIGIN_PATTERN = /^https:\/\/[a-z]{20}\.supabase\.co$/
/** Shape of a Supabase secret API key; the value is never echoed. Legacy JWTs do not match. */
export const SUPABASE_SECRET_KEY_PATTERN = /^sb_secret_[A-Za-z0-9_-]{20,200}$/
/** Supabase bucket name: 3-63 lowercase letters, digits and hyphens, starting and ending alphanumeric. */
export const STORAGE_BUCKET_PATTERN = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/

const PROVIDER_RULE = `must be one of ${STORAGE_PROVIDERS.join(', ')} (none is for development and test only; unset means none)`
const PRODUCTION_PROVIDER_RULE = 'must be supabase in production (running without object storage is for development and test only)'
const URL_RULE = 'must be the exact Supabase project origin https://<20 lowercase letters>.supabase.co (no path, query, trailing slash or uppercase)'
const KEY_RULE = 'must be a Supabase secret API key: sb_secret_ followed by 20 to 200 letters, digits, underscores or hyphens (legacy JWT keys are not accepted)'
const BUCKET_RULE = 'must be a bucket name of 3 to 63 lowercase letters, digits or hyphens, starting and ending with a letter or digit'

function pick(source: EnvSource, name: StorageEnvVariable): string | undefined {
  const raw = source[name]
  return typeof raw === 'string' && raw.trim() !== '' ? raw.trim() : undefined
}

/**
 * @throws {EnvValidationError} naming the variable and rule, never the value.
 */
export function parseStorageEnv(source: EnvSource, nodeEnv: NodeEnv): StorageConfig {
  const issues: EnvIssue[] = []
  const provider = pick(source, 'STORAGE_PROVIDER') ?? 'none'

  if (provider !== 'none' && provider !== 'supabase') {
    issues.push({ variable: 'STORAGE_PROVIDER', message: nodeEnv === 'production' ? PRODUCTION_PROVIDER_RULE : PROVIDER_RULE })
    throw new EnvValidationError(issues)
  }
  if (provider === 'none') {
    if (nodeEnv === 'production') {
      issues.push({ variable: 'STORAGE_PROVIDER', message: `is required; ${PRODUCTION_PROVIDER_RULE}` })
      throw new EnvValidationError(issues)
    }
    return { provider: 'none' }
  }

  const url = pick(source, 'SUPABASE_STORAGE_URL')
  if (url === undefined || !SUPABASE_PROJECT_ORIGIN_PATTERN.test(url)) {
    issues.push({ variable: 'SUPABASE_STORAGE_URL', message: url === undefined ? `is required; ${URL_RULE}` : URL_RULE })
  }
  const key = pick(source, 'SUPABASE_STORAGE_KEY')
  if (key === undefined || !SUPABASE_SECRET_KEY_PATTERN.test(key)) {
    issues.push({ variable: 'SUPABASE_STORAGE_KEY', message: key === undefined ? `is required; ${KEY_RULE}` : KEY_RULE })
  }
  const bucket = pick(source, 'STORAGE_BUCKET')
  if (bucket === undefined || !STORAGE_BUCKET_PATTERN.test(bucket)) {
    issues.push({ variable: 'STORAGE_BUCKET', message: bucket === undefined ? `is required; ${BUCKET_RULE}` : BUCKET_RULE })
  }

  if (issues.length > 0) throw new EnvValidationError(issues)
  return { provider: 'supabase', url: url as string, key: key as string, bucket: bucket as string }
}
