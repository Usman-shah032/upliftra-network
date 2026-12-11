import { EnvValidationError, type EnvIssue, type EnvSource, type NodeEnv } from '../config/env.js'
import { DEFAULT_DRAFT_LEGAL_VERSION } from './policy.js'
import type { LegalVersions } from './services.js'

/**
 * Authentication configuration derived from the environment.
 *
 * - `LEGAL_TERMS_VERSION` / `LEGAL_PRIVACY_VERSION`: identifiers recorded on
 *   every new account (`accounts.terms_version`, `privacy_version`). In
 *   development and test they default to `2026-12-draft`. In production
 *   both are required and must not be draft identifiers, so registration
 *   can never record an unapproved document version.
 * - Cookie `Secure`: always on for an `https://` application origin. An
 *   `http://` origin is accepted only outside production and only for a
 *   loopback host (`localhost`, `127.0.0.1`, `[::1]`), which is the one
 *   case where a browser treats the cookie as secure-enough without TLS.
 */

export const AUTH_ENV_VARIABLES = ['LEGAL_TERMS_VERSION', 'LEGAL_PRIVACY_VERSION'] as const

export interface AuthConfig {
  readonly legal: LegalVersions
  readonly cookieSecure: boolean
}

/** Same shape as the storage CHECK on the version columns. */
const LEGAL_VERSION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/
const DRAFT_MARKER = /draft/i
const LEGAL_RULE = 'must be 1-64 characters of letters, digits, dot, underscore or hyphen, starting with a letter or digit'
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

function pick(source: EnvSource, name: (typeof AUTH_ENV_VARIABLES)[number]): string | undefined {
  const raw = source[name]
  return typeof raw === 'string' && raw.trim() !== '' ? raw.trim() : undefined
}

function legalVersion(source: EnvSource, name: (typeof AUTH_ENV_VARIABLES)[number], nodeEnv: NodeEnv, issues: EnvIssue[]): string {
  const value = pick(source, name)
  if (value === undefined) {
    if (nodeEnv === 'production') {
      issues.push({ variable: name, message: 'is required in production and must name a finalised document version' })
      return ''
    }
    return DEFAULT_DRAFT_LEGAL_VERSION
  }
  if (!LEGAL_VERSION_PATTERN.test(value)) {
    issues.push({ variable: name, message: LEGAL_RULE })
    return ''
  }
  if (nodeEnv === 'production' && DRAFT_MARKER.test(value)) {
    issues.push({ variable: name, message: 'must not be a draft identifier in production' })
    return ''
  }
  return value
}

export function cookieSecureFor(appOrigin: string, nodeEnv: NodeEnv): boolean | undefined {
  if (appOrigin.startsWith('https://')) return true
  if (nodeEnv === 'production') return undefined
  let host: string
  try {
    host = new URL(appOrigin).host.replace(/:\d+$/, '')
  } catch {
    return undefined
  }
  return LOOPBACK_HOSTS.has(host) ? false : undefined
}

/**
 * @throws {EnvValidationError} naming variables and rules, never values.
 */
export function parseAuthEnv(source: EnvSource, nodeEnv: NodeEnv, appOrigin: string): AuthConfig {
  const issues: EnvIssue[] = []
  const termsVersion = legalVersion(source, 'LEGAL_TERMS_VERSION', nodeEnv, issues)
  const privacyVersion = legalVersion(source, 'LEGAL_PRIVACY_VERSION', nodeEnv, issues)
  const cookieSecure = cookieSecureFor(appOrigin, nodeEnv)
  if (cookieSecure === undefined) {
    issues.push({ variable: 'APP_ORIGIN', message: 'must be https:// unless it is a loopback http:// development origin (session cookies need Secure)' })
  }
  if (issues.length > 0) throw new EnvValidationError(issues)
  return { legal: { termsVersion, privacyVersion }, cookieSecure: cookieSecure as boolean }
}
