import cors from 'cors'
import type { RequestHandler } from 'express'
import { AppError } from '../lib/errors.js'

export const CORS_ALLOWED_METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'] as const
export const CORS_ALLOWED_HEADERS = ['Content-Type', 'Accept'] as const
export const CORS_EXPOSED_HEADERS = ['X-Request-Id'] as const
export const CORS_PREFLIGHT_MAX_AGE_SECONDS = 600

export interface CorsPolicyOptions {
  /** Exact origins (scheme://host[:port]) that may read responses from a browser. */
  readonly allowedOrigins: readonly string[]
}

/**
 * Deliberate cross-origin policy.
 *
 * - Allowed origin: the `cors` package emits `Access-Control-Allow-Origin`
 *   echoing that exact origin, the allowed methods and headers, and answers
 *   preflights with 204. Credentials are never allowed at this stage.
 * - No `Origin` header (same-origin, curl, health probes, server-to-server):
 *   the request proceeds with no CORS headers at all.
 * - Any other origin, including `null`, substrings, different schemes or
 *   ports: no CORS headers are emitted, so the browser blocks the response.
 *   The request itself still runs, because CORS is not authentication. A
 *   preflight from such an origin can never lead to a usable request, so it
 *   is answered with a 403 JSON error instead of a misleading 404.
 *
 * `Vary: Origin` is set on every response that passes through this
 * middleware so caches never serve one origin's headers to another.
 */
export function corsPolicy({ allowedOrigins }: CorsPolicyOptions): RequestHandler {
  const allowed = new Set(allowedOrigins)

  const delegate = cors({
    origin: (origin, callback) => {
      callback(null, origin !== undefined && allowed.has(origin))
    },
    methods: [...CORS_ALLOWED_METHODS],
    allowedHeaders: [...CORS_ALLOWED_HEADERS],
    exposedHeaders: [...CORS_EXPOSED_HEADERS],
    credentials: false,
    maxAge: CORS_PREFLIGHT_MAX_AGE_SECONDS,
    optionsSuccessStatus: 204,
  })

  return (req, res, next) => {
    res.vary('Origin')

    const origin = req.headers.origin
    if (origin === undefined) {
      next()
      return
    }

    if (!allowed.has(origin)) {
      const isPreflight = req.method === 'OPTIONS' && req.headers['access-control-request-method'] !== undefined
      if (isPreflight) {
        next(new AppError('CORS_ORIGIN_DENIED', 403, 'This origin is not allowed to call the API.'))
        return
      }
      next()
      return
    }

    delegate(req, res, next)
  }
}
