import { COMMON_PASSWORDS } from './commonPasswords.js'

export type BlockReason = 'common' | 'repetition' | 'sequence' | 'contains_email' | 'contains_name' | 'contains_product'

export interface PasswordContext {
  /** Canonical (lower-case) address of the account the password is for. */
  readonly email?: string
  readonly displayName?: string
}

export interface PasswordBlocklist {
  /** `password` must already be NFC-normalised; the check lower-cases it itself. */
  check(password: string, context?: PasswordContext): BlockReason | undefined
}

const PRODUCT_TERMS = ['upliftra']
/** Shortest substring of the user's own data that counts as "contained". */
const MIN_CONTEXT_FRAGMENT = 4

/** The whole string is one character, or one short unit (1-4 code points) repeated. */
function isRepetition(value: string): boolean {
  const units = Array.from(value)
  for (let period = 1; period <= 4; period += 1) {
    if (units.length % period !== 0 || units.length / period < 2) continue
    let repeated = true
    for (let i = period; i < units.length; i += 1) {
      if (units[i] !== units[i - period]) {
        repeated = false
        break
      }
    }
    if (repeated) return true
  }
  return false
}

/** Every adjacent pair of code points differs by exactly +1 or exactly -1 (abcdef..., 987654...). */
function isSequence(value: string): boolean {
  const points = Array.from(value, (c) => c.codePointAt(0) ?? 0)
  if (points.length < 2) return false
  const step = points[1]! - points[0]!
  if (step !== 1 && step !== -1) return false
  for (let i = 1; i < points.length; i += 1) {
    if (points[i]! - points[i - 1]! !== step) return false
  }
  return true
}

function containsFragment(haystack: string, fragments: readonly string[]): boolean {
  return fragments.some((fragment) => fragment.length >= MIN_CONTEXT_FRAGMENT && haystack.includes(fragment))
}

function emailFragments(email: string): string[] {
  const at = email.indexOf('@')
  const local = at === -1 ? email : email.slice(0, at)
  const fragments = [email, local]
  for (const piece of local.split(/[._+-]+/)) fragments.push(piece)
  return fragments
}

function nameFragments(displayName: string): string[] {
  const whole = displayName.normalize('NFC').toLowerCase()
  return [whole, whole.replace(/\s+/g, ''), ...whole.split(/\s+/)]
}

/**
 * Builds the offline blocklist. Order of checks: exact common entry,
 * product terms, the user's own e-mail or name, repetition, sequence. The
 * first match wins; the reason is returned so the API can say *why* in a
 * generic way ("too common", "contains your e-mail") without echoing input.
 */
export function createPasswordBlocklist(entries: readonly string[] = COMMON_PASSWORDS): PasswordBlocklist {
  const common = new Set(entries.map((entry) => entry.normalize('NFC').toLowerCase()))
  return {
    check(password, context = {}) {
      const value = password.toLowerCase()
      const compact = value.replace(/\s+/g, '')
      if (common.has(value) || common.has(compact)) return 'common'
      if (PRODUCT_TERMS.some((term) => value.includes(term))) return 'contains_product'
      if (context.email && containsFragment(value, emailFragments(context.email))) return 'contains_email'
      if (context.displayName && containsFragment(value, nameFragments(context.displayName))) return 'contains_name'
      if (isRepetition(value)) return 'repetition'
      if (isSequence(value)) return 'sequence'
      return undefined
    },
  }
}
