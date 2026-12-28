import { EnvValidationError, type EnvIssue, type EnvSource, type NodeEnv } from '../config/env.js'
import { ACCOUNT_CATEGORIES, LEGAL_VERSION_PATTERN, type AccountCategory } from '../db/constants.js'
import { DEFAULT_DRAFT_LEGAL_VERSION } from './policy.js'
import type { LegalVersions } from '../legal/requirements.js'

/**
 * Authentication configuration derived from the environment.
 *
 * - `LEGAL_TERMS_VERSION`, `LEGAL_PRIVACY_VERSION` and
 *   `LEGAL_ADULT_ELIGIBILITY_VERSION`: the current version identifier of
 *   each document or declaration. They define what every account must have
 *   explicitly accepted (the `legal_acceptances` history), what registration
 *   records, and what `accounts.terms_version` / `privacy_version` are kept
 *   at. In development and test they default to `2026-12-draft`. In
 *   production all three are required and must not be draft identifiers, so
 *   no unapproved document version can ever be recorded or demanded. The
 *   owner approved `1.0` as the initial identifier of each published
 *   document (17 December 2026); the values are configured, never assumed.
 * - `REGISTRATION_OPEN`: whether public registration accepts new accounts.
 *   `true` or `false`. Outside production it defaults to `true`; in
 *   production it defaults to `false`, so a deployment cannot open
 *   registration before the owner has approved and published the legal
 *   documents and set the matching version identifiers. While closed, the
 *   three registration routes answer `403 REGISTRATION_CLOSED` and
 *   `GET /legal/requirements` reports `registrationOpen: false`; signing in,
 *   re-acceptance and recovery stay available to existing members.
 * - `REGISTRATION_CATEGORIES`: which registration categories a new account
 *   may be completed with while registration is open, as a comma-separated
 *   subset of `student`, `professional`, `mentor`, `recruiter`. Unset means
 *   all four. The student-first launch sets `student`: `POST
 *   /register/complete` then refuses any other category with
 *   `403 REGISTRATION_CATEGORY_CLOSED` before the token is consumed, and
 *   `GET /legal/requirements` reports the list as `registrationCategories`
 *   so the completion form offers only those. Existing accounts, their
 *   categories, roles and capabilities are untouched: the list is read by
 *   the registration routes only.
 * - Cookie `Secure`: always on for an `https://` application origin. An
 *   `http://` origin is accepted only outside production and only for a
 *   loopback host (`localhost`, `127.0.0.1`, `[::1]`), which is the one
 *   case where a browser treats the cookie as secure-enough without TLS.
 */

export const AUTH_ENV_VARIABLES = ['LEGAL_TERMS_VERSION', 'LEGAL_PRIVACY_VERSION', 'LEGAL_ADULT_ELIGIBILITY_VERSION', 'REGISTRATION_OPEN', 'REGISTRATION_CATEGORIES'] as const

export interface AuthConfig {
  readonly legal: LegalVersions
  readonly cookieSecure: boolean
  readonly registrationOpen: boolean
  /** The categories `POST /register/complete` accepts, in the fixed order of `ACCOUNT_CATEGORIES`; never empty. */
  readonly registrationCategories: readonly AccountCategory[]
}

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

function registrationOpen(source: EnvSource, nodeEnv: NodeEnv, issues: EnvIssue[]): boolean {
  const value = pick(source, 'REGISTRATION_OPEN')
  if (value === undefined) return nodeEnv !== 'production'
  if (value === 'true') return true
  if (value === 'false') return false
  issues.push({ variable: 'REGISTRATION_OPEN', message: 'must be true or false' })
  return false
}

/**
 * The configured subset of the account categories, in the canonical order
 * whatever order was written; unset means every category. An unknown or
 * repeated word, or an empty list, is a configuration error, so a typo can
 * never silently open or close a category.
 */
function registrationCategories(source: EnvSource, issues: EnvIssue[]): readonly AccountCategory[] {
  const value = pick(source, 'REGISTRATION_CATEGORIES')
  if (value === undefined) return ACCOUNT_CATEGORIES
  const words = value.split(',').map((word) => word.trim())
  const known = new Set<string>(ACCOUNT_CATEGORIES)
  const valid = words.every((word) => known.has(word)) && new Set(words).size === words.length && words.length > 0
  if (!valid) {
    issues.push({ variable: 'REGISTRATION_CATEGORIES', message: `must be a comma-separated list of distinct words among ${ACCOUNT_CATEGORIES.join(', ')}` })
    return ACCOUNT_CATEGORIES
  }
  return ACCOUNT_CATEGORIES.filter((category) => words.includes(category))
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
  const adultEligibilityVersion = legalVersion(source, 'LEGAL_ADULT_ELIGIBILITY_VERSION', nodeEnv, issues)
  const open = registrationOpen(source, nodeEnv, issues)
  const categories = registrationCategories(source, issues)
  const cookieSecure = cookieSecureFor(appOrigin, nodeEnv)
  if (cookieSecure === undefined) {
    issues.push({ variable: 'APP_ORIGIN', message: 'must be https:// unless it is a loopback http:// development origin (session cookies need Secure)' })
  }
  if (issues.length > 0) throw new EnvValidationError(issues)
  return { legal: { termsVersion, privacyVersion, adultEligibilityVersion }, cookieSecure: cookieSecure as boolean, registrationOpen: open, registrationCategories: categories }
}
