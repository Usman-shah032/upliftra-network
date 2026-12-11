import type { Request, Response } from 'express'
import { SESSION_COOKIE_NAME } from './policy.js'
import { parseToken } from './tokens.js'

export interface CookiePolicy {
  /**
   * Whether the cookie carries `Secure`. True whenever the application
   * origin is `https://`; `false` is accepted only for a loopback `http://`
   * development origin (see `config.ts`).
   */
  readonly secure: boolean
}

export interface SetSessionCookieOptions extends CookiePolicy {
  readonly remembered: boolean
  /** Absolute lifetime; used as `Max-Age` only when `remembered`. */
  readonly maxAgeMs: number
}

/**
 * Fixed attributes shared by creation and clearing, so a browser treats the
 * clearing `Set-Cookie` as the same cookie: host-only (no `Domain`),
 * `Path=/`, `HttpOnly`, `SameSite=Lax`, `Secure` per policy. A remembered
 * session gets `Max-Age`; a normal one is a browser-session cookie whose
 * server-side row still expires on its own schedule.
 */
function baseAttributes(policy: CookiePolicy) {
  return { httpOnly: true, sameSite: 'lax' as const, secure: policy.secure, path: '/' }
}

export function setSessionCookie(res: Response, token: string, options: SetSessionCookieOptions): void {
  const attributes = baseAttributes(options)
  if (options.remembered) {
    res.cookie(SESSION_COOKIE_NAME, token, { ...attributes, maxAge: options.maxAgeMs })
  } else {
    res.cookie(SESSION_COOKIE_NAME, token, attributes)
  }
}

export function clearSessionCookie(res: Response, policy: CookiePolicy): void {
  res.clearCookie(SESSION_COOKIE_NAME, baseAttributes(policy))
}

/**
 * Reads the session token from the `Cookie` header without a cookie-parsing
 * dependency. Only the one cookie name is looked at; its value must be a
 * canonical token (`parseToken`), otherwise the request is anonymous. When
 * the header carries the name more than once the first occurrence wins,
 * which is the browser's own ordering for the most specific path.
 */
export function readSessionCookie(req: Pick<Request, 'headers'>): string | undefined {
  const header = req.headers.cookie
  if (typeof header !== 'string' || header.length === 0 || header.length > 8_192) return undefined
  for (const part of header.split(';')) {
    const separator = part.indexOf('=')
    if (separator === -1) continue
    const name = part.slice(0, separator).trim()
    if (name !== SESSION_COOKIE_NAME) continue
    let value = part.slice(separator + 1).trim()
    if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1)
    return parseToken(value)
  }
  return undefined
}
