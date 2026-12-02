import type { RequestHandler } from 'express'
import { AppError } from '../lib/errors.js'

/** Final route: turns every unmatched path into the standard JSON 404. */
export function notFound(): RequestHandler {
  return (_req, _res, next) => {
    next(new AppError('NOT_FOUND', 404, 'The requested resource was not found.'))
  }
}
