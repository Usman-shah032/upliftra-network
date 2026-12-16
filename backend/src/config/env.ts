import { z } from 'zod'

/**
 * Validated runtime configuration.
 *
 * `parseEnv()` is a pure function over a plain string map so tests can feed it
 * synthetic input. Only the variables listed in `ENV_VARIABLES` are read; every
 * other key in the source is ignored. Empty strings are treated as "unset" so a
 * `.env` line such as `PORT=` falls back to the default instead of failing.
 *
 * `NODE_ENV` is the one variable without a default: every production guard
 * (https origin, finalised legal versions, real e-mail and storage providers,
 * the approved database identity, explicit proxy trust) is keyed on it, so a
 * deployment that forgets it must fail at startup rather than run as a
 * permissive development server.
 *
 * Validation errors name the offending variable and the rule it broke. They
 * never include the supplied value, so a mistyped secret cannot leak through a
 * startup log line.
 */

export const NODE_ENVS = ['development', 'test', 'production'] as const
export type NodeEnv = (typeof NODE_ENVS)[number]

export const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const
export type LogLevel = (typeof LOG_LEVELS)[number]

export const ENV_VARIABLES = [
  'NODE_ENV',
  'PORT',
  'HOST',
  'APP_ORIGIN',
  'LOG_LEVEL',
  'TRUST_PROXY',
  'SHUTDOWN_TIMEOUT_MS',
] as const
export type EnvVariable = (typeof ENV_VARIABLES)[number]

export const DEFAULT_PORT = 5000
export const DEFAULT_HOST = '127.0.0.1'
export const DEFAULT_DEV_APP_ORIGIN = 'http://localhost:5173'
export const DEFAULT_LOG_LEVEL: LogLevel = 'info'
export const DEFAULT_SHUTDOWN_TIMEOUT_MS = 10_000
export const MIN_SHUTDOWN_TIMEOUT_MS = 1_000
export const MAX_SHUTDOWN_TIMEOUT_MS = 120_000

export interface AppConfig {
  readonly nodeEnv: NodeEnv
  readonly host: string
  readonly port: number
  /** Exact browser origin allowed by the CORS policy (scheme://host[:port]). */
  readonly appOrigin: string
  readonly logLevel: LogLevel
  /**
   * Express `trust proxy` setting. `false` trusts no proxy; a positive integer
   * trusts that many reverse-proxy hops in front of the server. Trusting every
   * proxy (`true`) is never accepted because it lets any client spoof its IP.
   * Production must set it explicitly (see `parseEnv`).
   */
  readonly trustProxy: false | number
  /** Upper bound for in-flight requests to finish during graceful shutdown. */
  readonly shutdownTimeoutMs: number
}

export type EnvSource = Readonly<Record<string, string | undefined>>

export interface EnvIssue {
  readonly variable: string
  readonly message: string
}

export class EnvValidationError extends Error {
  readonly issues: readonly EnvIssue[]

  constructor(issues: readonly EnvIssue[]) {
    super(
      `Invalid environment configuration: ${issues
        .map((issue) => `${issue.variable} (${issue.message})`)
        .join('; ')}`,
    )
    this.name = 'EnvValidationError'
    this.issues = issues
  }
}

const PORT_RULE = 'must be an integer between 1 and 65535'
const HOST_RULE = 'must be a hostname or IP address without spaces'
const ORIGIN_RULE =
  'must be an exact http(s) origin such as http://localhost:5173 (no path, query, trailing slash or uppercase)'
const TRUST_PROXY_RULE = 'must be "false" or a non-negative integer hop count ("true" is not accepted)'
const TRUST_PROXY_PRODUCTION_RULE =
  'must be set explicitly in production: "false" when clients reach the API directly, or the exact number of trusted reverse-proxy hops'
const NODE_ENV_REQUIRED_RULE = `is required (${NODE_ENVS.join(', ')}); the server never assumes a mode`
const SHUTDOWN_RULE = `must be an integer between ${MIN_SHUTDOWN_TIMEOUT_MS} and ${MAX_SHUTDOWN_TIMEOUT_MS}`

export function isExactOrigin(value: string): boolean {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return false
  }
  return (url.protocol === 'http:' || url.protocol === 'https:') && url.origin === value
}

/** Digits only, converted explicitly: no `Number('')`, `Number(' 1 ')` or `1e3` surprises. */
const integerString = z
  .string()
  .regex(/^\d+$/)
  .transform((value) => Number(value))

const portSchema = integerString.pipe(z.number().int().min(1).max(65535))

const hostSchema = z.string().regex(/^[A-Za-z0-9.\-[\]:]+$/)

const originSchema = z.string().refine(isExactOrigin)

const trustProxySchema = z.union([
  z.literal('false').transform((): false => false),
  integerString.pipe(z.number().int().min(0)).transform((n): false | number => (n === 0 ? false : n)),
])

const shutdownSchema = integerString.pipe(z.number().int().min(MIN_SHUTDOWN_TIMEOUT_MS).max(MAX_SHUTDOWN_TIMEOUT_MS))

const envSchema = z.object({
  NODE_ENV: z.enum(NODE_ENVS),
  PORT: portSchema.optional(),
  HOST: hostSchema.optional(),
  APP_ORIGIN: originSchema.optional(),
  LOG_LEVEL: z.enum(LOG_LEVELS).optional(),
  TRUST_PROXY: trustProxySchema.optional(),
  SHUTDOWN_TIMEOUT_MS: shutdownSchema.optional(),
})

/** Human-readable rule per variable; used instead of zod's messages so no input value is echoed. */
const RULES: Record<EnvVariable, string> = {
  NODE_ENV: `must be one of ${NODE_ENVS.join(', ')}`,
  PORT: PORT_RULE,
  HOST: HOST_RULE,
  APP_ORIGIN: ORIGIN_RULE,
  LOG_LEVEL: `must be one of ${LOG_LEVELS.join(', ')}`,
  TRUST_PROXY: TRUST_PROXY_RULE,
  SHUTDOWN_TIMEOUT_MS: SHUTDOWN_RULE,
}

function pickKnown(source: EnvSource): Partial<Record<EnvVariable, string>> {
  const picked: Partial<Record<EnvVariable, string>> = {}
  for (const name of ENV_VARIABLES) {
    const raw = source[name]
    if (typeof raw === 'string' && raw.trim() !== '') {
      picked[name] = raw.trim()
    }
  }
  return picked
}

/**
 * Parse and validate configuration from a string map such as `process.env`.
 *
 * @throws {EnvValidationError} when any supplied value breaks its rule or when
 * production is missing a value that has no safe default.
 */
export function parseEnv(source: EnvSource): AppConfig {
  const picked = pickKnown(source)
  const result = envSchema.safeParse(picked)

  const issues: EnvIssue[] = []
  if (!result.success) {
    const seen = new Set<string>()
    for (const issue of result.error.issues) {
      const variable = String(issue.path[0] ?? 'unknown')
      if (seen.has(variable)) continue
      seen.add(variable)
      // NODE_ENV has no default: an absent mode is reported as missing, a
      // present but unknown one as invalid. Everything else is optional.
      const missingMode = variable === 'NODE_ENV' && picked.NODE_ENV === undefined
      issues.push({ variable, message: missingMode ? NODE_ENV_REQUIRED_RULE : (RULES[variable as EnvVariable] ?? 'is invalid') })
    }
    throw new EnvValidationError(issues)
  }

  const parsed = result.data
  const nodeEnv: NodeEnv = parsed.NODE_ENV

  let appOrigin = parsed.APP_ORIGIN
  if (appOrigin === undefined) {
    if (nodeEnv === 'production') {
      issues.push({ variable: 'APP_ORIGIN', message: 'is required in production' })
    } else {
      appOrigin = DEFAULT_DEV_APP_ORIGIN
    }
  } else if (nodeEnv === 'production' && !appOrigin.startsWith('https://')) {
    // Production traffic is TLS-only by deployment requirement; a plain-http
    // browser origin would mean the site itself is served without TLS.
    issues.push({ variable: 'APP_ORIGIN', message: 'must be an https origin in production' })
  }

  if (nodeEnv === 'production' && parsed.TRUST_PROXY === undefined) {
    // Per-client rate limiting and the audit trail key on `req.ip`. Behind
    // a reverse proxy with TRUST_PROXY unset every client would share the
    // proxy's address, so production must state the topology explicitly.
    issues.push({ variable: 'TRUST_PROXY', message: TRUST_PROXY_PRODUCTION_RULE })
  }

  if (issues.length > 0) {
    throw new EnvValidationError(issues)
  }

  return {
    nodeEnv,
    host: parsed.HOST ?? DEFAULT_HOST,
    port: parsed.PORT ?? DEFAULT_PORT,
    appOrigin: appOrigin as string,
    logLevel: parsed.LOG_LEVEL ?? DEFAULT_LOG_LEVEL,
    trustProxy: parsed.TRUST_PROXY ?? false,
    shutdownTimeoutMs: parsed.SHUTDOWN_TIMEOUT_MS ?? DEFAULT_SHUTDOWN_TIMEOUT_MS,
  }
}
