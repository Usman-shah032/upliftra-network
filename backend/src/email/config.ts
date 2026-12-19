import { isAbsolute, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { EnvValidationError, type EnvIssue, type EnvSource, type NodeEnv } from '../config/env.js'
import { EMAIL_OUTBOUND_BUDGET, type EmailOutboundBudget } from './dispatcher.js'

/**
 * E-mail delivery configuration. Explicit `EMAIL_*` and `RESEND_*`
 * variables only; nothing is read from any other name.
 *
 * - `resend` (any environment, and the only provider accepted in
 *   production): the Resend HTTPS API. Needs `EMAIL_FROM`, a bare address
 *   on the verified sending domain, and the server-only `RESEND_API_KEY`.
 * - `file` (development and test only, and only when named explicitly):
 *   the file-outbox provider. Needs `EMAIL_FROM` and an absolute
 *   `EMAIL_OUTBOX_DIR` that is not inside anything served or built
 *   (`frontend/`, `backend/dist`, `backend/src`, `backend/db`,
 *   `backend/node_modules`).
 * - An unknown or missing provider is an error in every environment; the
 *   application never silently drops mail, and never falls back from one
 *   provider to another.
 *
 * Validation messages name the variable and the rule, never the value, so a
 * mistyped API key cannot reach a log line.
 */

export const EMAIL_ENV_VARIABLES = ['EMAIL_PROVIDER', 'EMAIL_FROM', 'EMAIL_OUTBOX_DIR', 'RESEND_API_KEY'] as const

/** Process-wide outbound budget (Phase 8B.1); both optional, defaults in `EMAIL_OUTBOUND_BUDGET`. */
export const EMAIL_BUDGET_ENV_VARIABLES = ['EMAIL_BUDGET_PER_HOUR', 'EMAIL_BUDGET_PER_DAY'] as const
export const EMAIL_BUDGET_MAX = 100_000

export const EMAIL_PROVIDERS = ['file', 'resend'] as const
export type EmailProvider = (typeof EMAIL_PROVIDERS)[number]

export interface FileOutboxConfig {
  readonly provider: 'file'
  readonly from: string
  readonly directory: string
}

export interface ResendConfig {
  readonly provider: 'resend'
  readonly from: string
  readonly apiKey: string
}

export type EmailConfig = FileOutboxConfig | ResendConfig

const FROM_RULE = 'must be a single bare e-mail address (ASCII, one @, a dot in the domain)'
const DIRECTORY_RULE = 'must be an absolute path outside frontend/, backend/dist, backend/src, backend/db and backend/node_modules'
const PROVIDER_RULE = `must be one of ${EMAIL_PROVIDERS.join(', ')} (file is for development and test only)`
const PRODUCTION_PROVIDER_RULE = 'must be resend in production (the file outbox is for development and test only)'
const API_KEY_RULE = 'must be a Resend API key: re_ followed by 16 to 250 letters, digits or underscores'

const FROM_PATTERN = /^[\x21-\x3f\x41-\x7e]+@[\x21-\x3f\x41-\x7e]+\.[\x21-\x3f\x41-\x7e]+$/
/** Shape only (Resend keys look like `re_` + segments of letters and digits); the value is never echoed. */
const API_KEY_PATTERN = /^re_[A-Za-z0-9_]{16,250}$/

/** Backend root (parent of `src/` and `dist/`), resolved from this module's location. */
export const BACKEND_ROOT = fileURLToPath(new URL('../../', import.meta.url))
export const REPOSITORY_ROOT = resolve(BACKEND_ROOT, '..')

/** Directories a message file must never land in. */
export function forbiddenOutboxRoots(backendRoot = BACKEND_ROOT, repositoryRoot = REPOSITORY_ROOT): readonly string[] {
  return [
    resolve(repositoryRoot, 'frontend'),
    resolve(backendRoot, 'dist'),
    resolve(backendRoot, 'src'),
    resolve(backendRoot, 'db'),
    resolve(backendRoot, 'node_modules'),
  ]
}

/**
 * `child` is `parent` itself or lies below it. The relative path escapes
 * only when it is exactly `..` or starts with `..` followed by a separator;
 * a directory whose own name begins with two dots (`..outbox`) is inside.
 * A relative path that is absolute means another drive, which is outside.
 */
function isInside(child: string, parent: string): boolean {
  const rel = relative(parent, child)
  if (rel === '') return true
  if (isAbsolute(rel)) return false
  return !(rel === '..' || rel.startsWith(`..${sep}`))
}

export function isAllowedOutboxDirectory(directory: string, forbidden: readonly string[] = forbiddenOutboxRoots()): boolean {
  if (!isAbsolute(directory)) return false
  const target = resolve(directory)
  return !forbidden.some((root) => isInside(target, root))
}

function pick(source: EnvSource, name: (typeof EMAIL_ENV_VARIABLES)[number] | (typeof EMAIL_BUDGET_ENV_VARIABLES)[number]): string | undefined {
  const raw = source[name]
  return typeof raw === 'string' && raw.trim() !== '' ? raw.trim() : undefined
}

const BUDGET_RULE = `must be an integer between 1 and ${EMAIL_BUDGET_MAX}`
const BUDGET_DAY_RULE = `${BUDGET_RULE} and at least EMAIL_BUDGET_PER_HOUR`

function budgetValue(source: EnvSource, name: (typeof EMAIL_BUDGET_ENV_VARIABLES)[number], fallback: number, issues: EnvIssue[]): number {
  const raw = pick(source, name)
  if (raw === undefined) return fallback
  if (!/^\d{1,6}$/.test(raw)) {
    issues.push({ variable: name, message: BUDGET_RULE })
    return fallback
  }
  const value = Number(raw)
  if (value < 1 || value > EMAIL_BUDGET_MAX) {
    issues.push({ variable: name, message: BUDGET_RULE })
    return fallback
  }
  return value
}

/**
 * The process-wide outbound budget. Independent of the provider so the
 * same bound applies to the file outbox in development.
 * @throws {EnvValidationError} naming the variable and rule, never the value.
 */
export function parseEmailBudgetEnv(source: EnvSource): EmailOutboundBudget {
  const issues: EnvIssue[] = []
  const perHour = budgetValue(source, 'EMAIL_BUDGET_PER_HOUR', EMAIL_OUTBOUND_BUDGET.perHour, issues)
  const perDay = budgetValue(source, 'EMAIL_BUDGET_PER_DAY', EMAIL_OUTBOUND_BUDGET.perDay, issues)
  if (issues.length === 0 && perDay < perHour) issues.push({ variable: 'EMAIL_BUDGET_PER_DAY', message: BUDGET_DAY_RULE })
  if (issues.length > 0) throw new EnvValidationError(issues)
  return { perHour, perDay }
}

/**
 * @throws {EnvValidationError} naming the variable and rule, never the value.
 */
export function parseEmailEnv(source: EnvSource, nodeEnv: NodeEnv): EmailConfig {
  const issues: EnvIssue[] = []
  const provider = pick(source, 'EMAIL_PROVIDER')

  if (provider !== 'file' && provider !== 'resend') {
    const rule = nodeEnv === 'production' ? PRODUCTION_PROVIDER_RULE : PROVIDER_RULE
    issues.push({ variable: 'EMAIL_PROVIDER', message: provider === undefined ? `is required; ${rule}` : rule })
    throw new EnvValidationError(issues)
  }
  if (provider === 'file' && nodeEnv === 'production') {
    issues.push({ variable: 'EMAIL_PROVIDER', message: PRODUCTION_PROVIDER_RULE })
    throw new EnvValidationError(issues)
  }

  const from = pick(source, 'EMAIL_FROM')
  if (from === undefined || from.length > 254 || !FROM_PATTERN.test(from)) {
    issues.push({ variable: 'EMAIL_FROM', message: from === undefined ? `is required; ${FROM_RULE}` : FROM_RULE })
  }

  if (provider === 'resend') {
    const apiKey = pick(source, 'RESEND_API_KEY')
    if (apiKey === undefined || !API_KEY_PATTERN.test(apiKey)) {
      issues.push({ variable: 'RESEND_API_KEY', message: apiKey === undefined ? `is required; ${API_KEY_RULE}` : API_KEY_RULE })
    }
    if (issues.length > 0) throw new EnvValidationError(issues)
    return { provider: 'resend', from: from as string, apiKey: apiKey as string }
  }

  const directory = pick(source, 'EMAIL_OUTBOX_DIR')
  if (directory === undefined || !isAllowedOutboxDirectory(directory)) {
    issues.push({ variable: 'EMAIL_OUTBOX_DIR', message: directory === undefined ? `is required; ${DIRECTORY_RULE}` : DIRECTORY_RULE })
  }

  if (issues.length > 0) throw new EnvValidationError(issues)
  return { provider: 'file', from: from as string, directory: resolve(directory as string) }
}
