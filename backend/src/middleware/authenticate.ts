import type { RequestHandler } from 'express'
import { clearSessionCookie, readSessionCookie, type CookiePolicy } from '../auth/cookies.js'
import { authenticationRequired } from '../auth/errors.js'
import type { SessionService } from '../auth/services.js'
import type { SessionLookup } from '../auth/store.js'

declare global {
  namespace Express {
    interface Locals {
      /** Present only when the request carried a valid, live session cookie. */
      auth?: SessionLookup
    }
  }
}

/**
 * Resolves the session cookie, if any, to `res.locals.auth`. A cookie that
 * is present but no longer valid (revoked, expired, idle, account not
 * active, unknown) is cleared in the response so the browser stops sending
 * it. Requests without a cookie pass through anonymously; use
 * `requireAuthenticated()` after this to demand a session.
 */
export function authenticate(sessions: SessionService, cookies: CookiePolicy): RequestHandler {
  return async (req, res, next) => {
    const token = readSessionCookie(req)
    if (token === undefined) {
      next()
      return
    }
    try {
      const current = await sessions.authenticate(token)
      if (current) res.locals.auth = current
      else clearSessionCookie(res, cookies)
      next()
    } catch (error) {
      next(error)
    }
  }
}

export function requireAuthenticated(): RequestHandler {
  return (_req, res, next) => {
    if (res.locals.auth) {
      next()
      return
    }
    next(authenticationRequired())
  }
}
