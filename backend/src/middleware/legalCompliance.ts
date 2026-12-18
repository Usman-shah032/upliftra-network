import type { RequestHandler } from 'express'
import { authenticationRequired } from '../auth/errors.js'
import { legalAcceptanceRequired } from '../legal/errors.js'
import type { LegalComplianceStatus } from '../legal/requirements.js'
import type { LegalService } from '../legal/services.js'

declare global {
  namespace Express {
    interface Locals {
      /** Present after `requireLegalCompliance` admitted the request: the standing it was admitted on. */
      legal?: LegalComplianceStatus
    }
  }
}

/**
 * Demands that the signed-in account has explicitly accepted the current
 * version of every legal document. Place it after `authenticate` and
 * `requireAuthenticated`, before any member functionality or capability
 * check: without a session the answer is `401 AUTHENTICATION_REQUIRED`;
 * with a session whose history lacks a current explicit acceptance it is
 * `403 LEGAL_ACCEPTANCE_REQUIRED`, naming the outstanding documents. The
 * standing is read from the history on every request, so acceptance takes
 * effect at once and a version change restricts at once; a lookup failure
 * is passed to the error handler and never admits the request. Routes that
 * a restricted member must keep (session inspection, the legal routes,
 * logout, recovery) simply do not use this handler.
 */
export function requireLegalCompliance(legal: LegalService): RequestHandler {
  return async (_req, res, next) => {
    const current = res.locals.auth
    if (!current) {
      next(authenticationRequired())
      return
    }
    try {
      const status = await legal.status(current.account.id)
      if (!status.compliant) {
        next(legalAcceptanceRequired(status.outstanding))
        return
      }
      res.locals.legal = status
      next()
    } catch (error) {
      next(error)
    }
  }
}
