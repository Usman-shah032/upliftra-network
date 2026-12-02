import type { Request, RequestHandler } from 'express'
import type { IncomingMessage } from 'node:http'
import { pinoHttp } from 'pino-http'
import { describeError } from '../lib/errors.js'
import type { Logger } from '../lib/logger.js'

/** Fixed label logged for any request that did not match a route. */
export const UNMATCHED_PATH_LABEL = '[unmatched]'

/**
 * One structured log line per request, emitted when the response finishes.
 *
 * What is logged: request id, method, a path description (see
 * `describePath`), status code and response time. What is deliberately not
 * logged: headers, query values, raw URLs, request or response bodies,
 * remote addresses.
 *
 * pino-http would normally serialise the whole request (every header, the
 * full URL) when the request starts, before routing has run. Both quiet
 * flags suppress that; the method and path are added at completion time
 * through the success/error object hooks, when the matched route is known.
 *
 * `req.log` is a child logger bound to the request id so other middleware
 * can emit correlated lines without re-stating it.
 */
export function httpLogger(logger: Logger): RequestHandler {
  const withRequest = (req: IncomingMessage, fields: Record<string, unknown>): Record<string, unknown> => ({
    ...fields,
    method: req.method,
    ...describePath(req),
  })

  return pinoHttp({
    logger,
    genReqId: (req) => req.id,
    customAttributeKeys: { reqId: 'requestId' },
    quietReqLogger: true,
    quietResLogger: true,
    // pino-http would otherwise pre-serialise `err` with its standard
    // serializer (message, stack, cause) before handing it to ours; the
    // serializers below must receive the raw values.
    wrapSerializers: false,
    serializers: {
      res: (res) => ({ statusCode: res.statusCode }),
      err: describeError,
    },
    customSuccessObject: (req, _res, fields) => withRequest(req, fields as Record<string, unknown>),
    customErrorObject: (req, _res, _err, fields) => withRequest(req, fields as Record<string, unknown>),
    customLogLevel: (_req, res, err) => {
      if (err || res.statusCode >= 500) return 'error'
      if (res.statusCode >= 400) return 'warn'
      return 'info'
    },
    customSuccessMessage: () => 'request completed',
    customErrorMessage: () => 'request failed',
  }) as unknown as RequestHandler
}

export interface PathDescription {
  /** Route template for matched requests, `UNMATCHED_PATH_LABEL` otherwise. */
  readonly path: string
  readonly matched: boolean
}

/**
 * A path representation that never records client input.
 *
 * - Matched request: the Express route template (for example
 *   `/api/v1/items/:id`), which comes from trusted route definitions, so
 *   parameter values such as ids or tokens are never written to the log.
 * - Anything else (404, denied preflight, parser failure before routing): the
 *   fixed label. No prefix, segment or encoded form of the URL is kept,
 *   because any part of it may be sensitive.
 */
export function describePath(raw: IncomingMessage): PathDescription {
  const req = raw as Partial<Pick<Request, 'route' | 'baseUrl'>> & IncomingMessage
  const template: unknown = req.route?.path
  if (typeof template === 'string') {
    return { path: `${req.baseUrl ?? ''}${template}`, matched: true }
  }
  return { path: UNMATCHED_PATH_LABEL, matched: false }
}
