import type { RequestHandler } from 'express'
import { AppError } from '../lib/errors.js'

const METHODS_WITH_BODY = new Set(['POST', 'PUT', 'PATCH'])

/**
 * Rejects body-carrying requests whose `Content-Type` is not JSON with a 415,
 * before any handler runs. `express.json()` silently skips non-JSON bodies, so
 * without this guard a handler would see an empty `req.body` instead of a
 * clear error. Mount it on routers whose endpoints require JSON input.
 */
export function requireJson(): RequestHandler {
  return (req, _res, next) => {
    if (METHODS_WITH_BODY.has(req.method) && !req.is('application/json')) {
      next(new AppError('UNSUPPORTED_MEDIA_TYPE', 415, 'Request body must be sent as application/json.'))
      return
    }
    next()
  }
}
