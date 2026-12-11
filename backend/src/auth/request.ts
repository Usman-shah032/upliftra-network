import { isIP } from 'node:net'
import type { Request } from 'express'
import { USER_AGENT_MAX_LENGTH } from '../db/constants.js'

/**
 * The client address for the audit trail: `req.ip` (socket address, or the
 * `TRUST_PROXY`-derived address) only when it is a literal IP, else `null`.
 * Nothing else about the request is ever stored.
 */
export function clientIp(req: Pick<Request, 'ip'>): string | null {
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
