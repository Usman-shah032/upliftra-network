import { isAbsolute, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { EnvValidationError, type EnvIssue, type EnvSource, type NodeEnv } from '../config/env.js'

/**
 * E-mail delivery configuration. Explicit `EMAIL_*` variables only.
 *
 * - `file` (development and test only, and only when named explicitly):
 *   the file-outbox provider. Needs `EMAIL_FROM` and an absolute
 *   `EMAIL_OUTBOX_DIR` that is not inside anything served or built
 *   (`frontend/`, `backend/dist`, `backend/src`, `backend/db`,
 *   `backend/node_modules`).
 * - Production fails closed: no real provider exists in this build, so
 *   `NODE_ENV=production` cannot start until one is approved and added.
 *   An unknown or missing provider is an error in every environment; the
 *   application never silently drops mail.
 */

export const EMAIL_ENV_VARIABLES = ['EMAIL_PROVIDER', 'EMAIL_FROM', 'EMAIL_OUTBOX_DIR'] as const

export const EMAIL_PROVIDERS = ['file'] as const
export type EmailProvider = (typeof EMAIL_PROVIDERS)[number]

export interface FileOutboxConfig {
  readonly provider: 'file'
  readonly from: string
  readonly directory: string
}

export type EmailConfig = FileOutboxConfig

const FROM_RULE = 'must be a single bare e-mail address (ASCII, one @, a dot in the domain)'
const DIRECTORY_RULE = 'must be an absolute path outside frontend/, backend/dist, backend/src, backend/db and backend/node_modules'
const PROVIDER_RULE = `must be one of ${EMAIL_PROVIDERS.join(', ')} (file is for development and test only)`

const FROM_PATTERN = /^[\x21-\x3f\x41-\x7e]+@[\x21-\x3f\x41-\x7e]+\.[\x21-\x3f\x41-\x7e]+$/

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

function pick(source: EnvSource, name: (typeof EMAIL_ENV_VARIABLES)[number]): string | undefined {
  const raw = source[name]
  return typeof raw === 'string' && raw.trim() !== '' ? raw.trim() : undefined
}

/**
 * @throws {EnvValidationError} naming the variable and rule, never the value.
 */
export function parseEmailEnv(source: EnvSource, nodeEnv: NodeEnv): EmailConfig {
  const issues: EnvIssue[] = []
  const provider = pick(source, 'EMAIL_PROVIDER')

  if (nodeEnv === 'production') {
    issues.push({
      variable: 'EMAIL_PROVIDER',
      message: 'no real e-mail provider is available in this build; production cannot start until one is approved and configured',
    })
    throw new EnvValidationError(issues)
  }

  if (provider !== 'file') {
    issues.push({ variable: 'EMAIL_PROVIDER', message: provider === undefined ? `is required; ${PROVIDER_RULE}` : PROVIDER_RULE })
    throw new EnvValidationError(issues)
  }

  const from = pick(source, 'EMAIL_FROM')
  if (from === undefined || from.length > 254 || !FROM_PATTERN.test(from)) {
    issues.push({ variable: 'EMAIL_FROM', message: from === undefined ? `is required; ${FROM_RULE}` : FROM_RULE })
  }

  const directory = pick(source, 'EMAIL_OUTBOX_DIR')
  if (directory === undefined || !isAllowedOutboxDirectory(directory)) {
    issues.push({ variable: 'EMAIL_OUTBOX_DIR', message: directory === undefined ? `is required; ${DIRECTORY_RULE}` : DIRECTORY_RULE })
  }

  if (issues.length > 0) throw new EnvValidationError(issues)
  return { provider: 'file', from: from as string, directory: resolve(directory as string) }
}
