/**
 * Where to send a person after signing in. The `next` value comes from the
 * URL, so it is untrusted: only a path on this site is accepted, never a
 * scheme, a protocol-relative URL, a backslash variant or anything with
 * control characters. Paths that would loop back into the sign-in flow
 * fall back to the portal.
 */

export const DEFAULT_AFTER_LOGIN = '/portal'
export const NEXT_PARAMETER = 'next'

const MAX_LENGTH = 2048
const AUTH_ENTRY_PATHS = ['/login', '/register', '/verify-email', '/forgot-password', '/reset-password', '/legal/accept']

function hasControlOrSpace(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code <= 0x20 || code === 0x7f) return true
  }
  return false
}

export function isSafeInternalPath(value: string): boolean {
  if (value.length === 0 || value.length > MAX_LENGTH) return false
  if (!value.startsWith('/')) return false
  // "//evil.test" and "/\evil.test" are treated as absolute URLs by browsers.
  const second = value.charAt(1)
  if (second === '/' || second === '\\') return false
  // Control characters and raw whitespace can hide an absolute URL.
  if (hasControlOrSpace(value)) return false
  // A colon in the first segment ("/javascript:...", "/http:...") is refused
  // outright rather than reasoning about which schemes a browser would honour.
  const pathOnly = value.split(/[?#]/, 1)[0] ?? ''
  const firstSegment = pathOnly.slice(1).split('/', 1)[0] ?? ''
  if (firstSegment.includes(':')) return false
  return true
}

/** The destination for a given `next` value, or the default when it is unsafe or an auth page. */
export function safeRedirectPath(value: string | null | undefined, fallback: string = DEFAULT_AFTER_LOGIN): string {
  if (typeof value !== 'string' || !isSafeInternalPath(value)) return fallback
  const pathname = value.split(/[?#]/, 1)[0] ?? ''
  if (AUTH_ENTRY_PATHS.some((entry) => pathname === entry || pathname.startsWith(`${entry}/`))) return fallback
  return value
}

/** Builds the sign-in URL that returns to `path` afterwards. */
export function loginPathFor(path: string): string {
  const safe = safeRedirectPath(path, '')
  return safe.length === 0 ? '/login' : `/login?${NEXT_PARAMETER}=${encodeURIComponent(safe)}`
}

/** The page where a signed-in member accepts the current legal documents. */
export const LEGAL_ACCEPT_PATH = '/legal/accept'

/**
 * Builds the acceptance URL that returns to `path` afterwards. The
 * acceptance page is never its own return target, so a loop cannot form.
 */
export function legalAcceptPathFor(path: string): string {
  const safe = safeRedirectPath(path, '')
  const pathname = safe.split(/[?#]/, 1)[0] ?? ''
  if (safe.length === 0 || pathname === LEGAL_ACCEPT_PATH) return LEGAL_ACCEPT_PATH
  return `${LEGAL_ACCEPT_PATH}?${NEXT_PARAMETER}=${encodeURIComponent(safe)}`
}
