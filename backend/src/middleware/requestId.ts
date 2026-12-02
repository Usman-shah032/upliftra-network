import { randomUUID } from 'node:crypto'
import type { RequestHandler, Response } from 'express'

export const REQUEST_ID_HEADER = 'X-Request-Id'

declare global {
  namespace Express {
    interface Locals {
      requestId?: string
    }
  }
}

/**
 * Assigns a server-generated UUID to every request.
 *
 * Trust policy: an incoming `X-Request-Id` header is ignored entirely. Client
 * supplied values are untrusted input and would otherwise reach log lines and
 * error bodies verbatim. Propagating identifiers from a trusted reverse proxy
 * can be added later with explicit validation.
 *
 * The identifier is stored on `res.locals` (typed above) for handlers and on
 * `req.id` for the HTTP logger, which uses it as the log correlation key.
 */
export function requestId(): RequestHandler {
  return (req, res, next) => {
    const id = randomUUID()
    res.locals.requestId = id
    req.id = id
    res.setHeader(REQUEST_ID_HEADER, id)
    next()
  }
}

export function getRequestId(res: Response): string {
  return res.locals.requestId ?? 'unknown'
}
