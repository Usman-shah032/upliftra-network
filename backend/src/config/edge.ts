import { EnvValidationError, type EnvIssue, type EnvSource, type NodeEnv } from './env.js'

/**
 * Edge authentication configuration (Phase 8B.1).
 *
 * In production the API is reached through the Vercel edge, which rewrites
 * `/api/*` to the Render service and, with a `routes` transform in
 * `frontend/vercel.json`, sets the request header `x-upliftra-edge-key` to
 * a secret that only Vercel and Render know (`set` replaces any value a
 * visitor supplied). The backend refuses every `/api` request that does
 * not carry the secret, which closes the direct path to the Render host,
 * and takes the client address from the forwarded header only after that
 * check has passed (`src/middleware/edgeAuthentication.ts`).
 *
 * Three modes, chosen explicitly:
 *
 * - `off`: no check, no header read; the client address is the socket peer
 *   or what `TRUST_PROXY` derives. The only mode that needs no secret.
 * - `observe`: the check runs and its outcome is logged, but a failing
 *   request is still served and keeps the `off` identity. For the staged
 *   activation: the owner confirms that every request through the site
 *   validates before enforcing.
 * - `enforce`: a failing request is refused with `403`.
 *
 * Production must state the mode; outside production it defaults to `off`.
 * A mode other than `off` requires `EDGE_SHARED_SECRET`, so protection can
 * never be "on" without a secret (fail-closed by construction), and
 * rollback is an explicit mode change, never an unset variable.
 * `EDGE_SHARED_SECRET_PREVIOUS` is accepted alongside the current secret
 * during rotation only.
 *
 * The secret is validated by shape (length, printable ASCII without
 * separators, enough distinct characters to rule out a placeholder or a
 * trivially repeated value); it is never echoed in an error or a log.
 */

export const EDGE_ENV_VARIABLES = ['EDGE_PROTECTION', 'EDGE_SHARED_SECRET', 'EDGE_SHARED_SECRET_PREVIOUS'] as const
export type EdgeEnvVariable = (typeof EDGE_ENV_VARIABLES)[number]

export const EDGE_PROTECTION_MODES = ['off', 'observe', 'enforce'] as const
export type EdgeProtectionMode = (typeof EDGE_PROTECTION_MODES)[number]

/** The request header the Vercel transform sets; lower-case because Node lower-cases incoming header names. */
export const EDGE_KEY_HEADER = 'x-upliftra-edge-key'

export const EDGE_SECRET_MIN_LENGTH = 32
export const EDGE_SECRET_MAX_LENGTH = 256
/** A 64-character hex secret (`openssl rand -hex 32`) has at most 16 distinct characters; a placeholder far fewer. */
export const EDGE_SECRET_MIN_DISTINCT = 10

export interface EdgeConfig {
  readonly mode: EdgeProtectionMode
  /** Accepted secrets, current first; empty only when `mode` is `off`. */
  readonly secrets: readonly string[]
}

export const EDGE_OFF: EdgeConfig = Object.freeze({ mode: 'off', secrets: Object.freeze([]) as readonly string[] })

const MODE_RULE = `must be one of ${EDGE_PROTECTION_MODES.join(', ')}`
const MODE_PRODUCTION_RULE = `must be set explicitly in production (${EDGE_PROTECTION_MODES.join(', ')}); the server never assumes a mode`
const SECRET_RULE = `must be ${EDGE_SECRET_MIN_LENGTH}-${EDGE_SECRET_MAX_LENGTH} printable ASCII characters without spaces, commas or a leading "$", with at least ${EDGE_SECRET_MIN_DISTINCT} distinct characters (for example openssl rand -hex 32)`
const SECRET_REQUIRED_RULE = `is required when EDGE_PROTECTION is observe or enforce; ${SECRET_RULE}`
const PREVIOUS_RULE = 'must differ from EDGE_SHARED_SECRET'

/** Printable ASCII, no space (0x20), no comma (0x2c: duplicate header values are joined with commas). */
const SECRET_PATTERN = /^[\x21-\x2b\x2d-\x7e]+$/

export function isWellFormedEdgeSecret(value: string): boolean {
  if (value.length < EDGE_SECRET_MIN_LENGTH || value.length > EDGE_SECRET_MAX_LENGTH) return false
  if (!SECRET_PATTERN.test(value)) return false
  // `$NAME` is what Vercel leaves in place when the environment variable
  // is not set for that deployment; it must never be accepted as a secret.
  if (value.startsWith('$')) return false
  return new Set(value).size >= EDGE_SECRET_MIN_DISTINCT
}

function pick(source: EnvSource, name: EdgeEnvVariable): string | undefined {
  const raw = source[name]
  return typeof raw === 'string' && raw.trim() !== '' ? raw.trim() : undefined
}

/**
 * @throws {EnvValidationError} naming the variable and rule, never the value.
 */
export function parseEdgeEnv(source: EnvSource, nodeEnv: NodeEnv): EdgeConfig {
  const issues: EnvIssue[] = []

  const rawMode = pick(source, 'EDGE_PROTECTION')
  let mode: EdgeProtectionMode | undefined
  if (rawMode === undefined) {
    if (nodeEnv === 'production') issues.push({ variable: 'EDGE_PROTECTION', message: MODE_PRODUCTION_RULE })
    else mode = 'off'
  } else if ((EDGE_PROTECTION_MODES as readonly string[]).includes(rawMode)) {
    mode = rawMode as EdgeProtectionMode
  } else {
    issues.push({ variable: 'EDGE_PROTECTION', message: MODE_RULE })
  }

  const current = pick(source, 'EDGE_SHARED_SECRET')
  const previous = pick(source, 'EDGE_SHARED_SECRET_PREVIOUS')
  const required = mode !== undefined && mode !== 'off'

  if (current === undefined) {
    if (required) issues.push({ variable: 'EDGE_SHARED_SECRET', message: SECRET_REQUIRED_RULE })
  } else if (!isWellFormedEdgeSecret(current)) {
    issues.push({ variable: 'EDGE_SHARED_SECRET', message: SECRET_RULE })
  }

  if (previous !== undefined) {
    if (!isWellFormedEdgeSecret(previous)) issues.push({ variable: 'EDGE_SHARED_SECRET_PREVIOUS', message: SECRET_RULE })
    else if (current !== undefined && previous === current) issues.push({ variable: 'EDGE_SHARED_SECRET_PREVIOUS', message: PREVIOUS_RULE })
  }

  if (issues.length > 0 || mode === undefined) throw new EnvValidationError(issues)
  if (mode === 'off') return EDGE_OFF

  const secrets = [current as string]
  if (previous !== undefined) secrets.push(previous)
  return { mode, secrets }
}
