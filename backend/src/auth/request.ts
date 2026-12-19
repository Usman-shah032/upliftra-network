import { isIP } from 'node:net'
import type { Request } from 'express'
import { USER_AGENT_MAX_LENGTH } from '../db/constants.js'
import type { EdgeAuthenticationState } from '../middleware/edgeAuthentication.js'

/** The slice of a request the identity helpers read: `req.ip` and the edge outcome on its response locals. */
export type ClientIdentitySource = Pick<Request, 'ip'> & {
  readonly res?: { readonly locals?: { readonly edge?: EdgeAuthenticationState } } | undefined
}

/**
 * The one trusted client identity for the audit trail and every per-client
 * limiter. When the request was authenticated at the edge boundary
 * (`src/middleware/edgeAuthentication.ts`) it is the visitor address the
 * edge forwarded (always present on an authenticated state); otherwise it
 * is `req.ip` (the socket address, or the `TRUST_PROXY`-derived address)
 * only when that is a literal IP, else `null`. Nothing else about the
 * request is ever stored.
 */
export function clientIp(req: ClientIdentitySource): string | null {
  const edge = req.res?.locals?.edge
  if (edge?.authenticated) return edge.clientIp
  return typeof req.ip === 'string' && isIP(req.ip) !== 0 ? req.ip : null
}

/** Bounded, control-character-free `User-Agent` for the session row, or `null`. */
export function clientUserAgent(req: Pick<Request, 'headers'>): string | null {
  const raw = req.headers['user-agent']
  if (typeof raw !== 'string' || raw.length === 0) return null
  const cleaned = raw.replace(/[\u0000-\u001f\u007f]/g, ' ').trim()
  if (cleaned.length === 0) return null
  return Array.from(cleaned).slice(0, USER_AGENT_MAX_LENGTH).join('')
}
