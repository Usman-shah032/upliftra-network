/**
 * Tokens from e-mailed links arrive in the URL fragment (`#t=<token>`),
 * which browsers never send to a server, so a link preview or mail scanner
 * that fetches the page cannot consume it. The page reads the fragment
 * once, keeps the token in component state only, and replaces the history
 * entry so the token leaves the address bar and the session history.
 *
 * The token format mirrors `backend/src/auth/tokens.ts`: 43 base64url
 * characters encoding 32 bytes, so the last character can only be one of
 * the sixteen values whose trailing two bits are zero.
 */

export const TOKEN_FRAGMENT_PARAMETER = 't'
export const TOKEN_LENGTH = 43

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/
const CANONICAL_LAST_CHARACTERS = 'AEIMQUYcgkosw048'

export type FragmentToken = { kind: 'ok'; token: string } | { kind: 'missing' } | { kind: 'malformed' }

/** Strict check of the token shape; the backend applies the same rule. */
export function isCanonicalToken(value: string): boolean {
  return TOKEN_PATTERN.test(value) && CANONICAL_LAST_CHARACTERS.includes(value.charAt(TOKEN_LENGTH - 1))
}

/**
 * Reads `t` from a `location.hash` value. The fragment is parsed as a query
 * string (`#t=...&other=...`) so a mail client that appends tracking
 * parameters to the fragment does not break the link. Anything that is not
 * exactly one canonical token is `malformed`; an empty or absent `t` is
 * `missing`.
 */
export function readFragmentToken(hash: string): FragmentToken {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash
  if (raw.length === 0) return { kind: 'missing' }
  if (raw.length > 2048) return { kind: 'malformed' }
  const params = new URLSearchParams(raw)
  const values = params.getAll(TOKEN_FRAGMENT_PARAMETER)
  if (values.length === 0 || (values.length === 1 && values[0] === '')) return { kind: 'missing' }
  if (values.length !== 1) return { kind: 'malformed' }
  const token = values[0] ?? ''
  return isCanonicalToken(token) ? { kind: 'ok', token } : { kind: 'malformed' }
}

export type HistoryLike = {
  readonly state: unknown
  replaceState(data: unknown, unused: string, url?: string | null): void
}

export type LocationLike = {
  readonly pathname: string
  readonly search: string
  readonly hash: string
}

/**
 * Removes the fragment from the current history entry without a
 * navigation, keeping the path and query. Returns `true` when there was a
 * fragment to remove.
 */
export function clearFragment(history: HistoryLike, location: LocationLike): boolean {
  if (location.hash.length === 0) return false
  history.replaceState(history.state, '', `${location.pathname}${location.search}`)
  return true
}
