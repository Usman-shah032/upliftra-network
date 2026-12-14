import type { RequestHandler } from 'express'
import { isCapability, type Capability } from '../auth/authorization.js'
import { authenticationRequired, forbidden } from '../auth/errors.js'
import type { AuthorizationService, CurrentAuthorization } from '../auth/services.js'

declare global {
  namespace Express {
    interface Locals {
      /** Present after `requireCapability` admitted the request: the fresh grant it was admitted on. */
      authorization?: CurrentAuthorization
    }
  }
}

/**
 * Demands one capability of the signed-in account. Place it after
 * `authenticate` (which resolves the cookie): without a session the answer
 * is `401 AUTHENTICATION_REQUIRED`, with a session that lacks the
 * capability `403 FORBIDDEN`. The grant is computed from the role rows on
 * every request, so a revocation takes effect at once; a lookup failure is
 * passed to the error handler and never admits the request. The
 * capability is validated when the handler is built, so a route can never
 * demand a value the policy does not define.
 */
export function requireCapability(capability: Capability, authorization: AuthorizationService): RequestHandler {
  if (!isCapability(capability)) throw new RangeError('requireCapability: unknown capability')
  return async (_req, res, next) => {
    const current = res.locals.auth
    if (!current) {
      next(authenticationRequired())
      return
    }
    try {
      const granted = await authorization.current(current)
      if (!granted.capabilities.includes(capability)) {
        next(forbidden())
        return
      }
      res.locals.authorization = granted
      next()
    } catch (error) {
      next(error)
    }
  }
}
