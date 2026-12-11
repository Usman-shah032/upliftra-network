import type { ErrorRequestHandler } from 'express'
import { clientStatus, isAppError, PARSER_ERROR_TYPES, type ErrorResponseBody } from '../lib/errors.js'
import type { Logger } from '../lib/logger.js'
import { getRequestId } from './requestId.js'

interface ParserErrorMapping {
  readonly status: number
  readonly code: string
  readonly message: string
}

/**
 * body-parser (used by `express.json()`) tags its errors with a `type`. Their
 * `message` can quote the offending input, so only the type is ever mapped;
 * the keys here are the same closed set as `PARSER_ERROR_TYPES`.
 */
const PARSER_ERRORS: Readonly<Record<string, ParserErrorMapping>> = {
  'entity.parse.failed': { status: 400, code: 'INVALID_JSON', message: 'Request body is not valid JSON.' },
  'entity.too.large': { status: 413, code: 'PAYLOAD_TOO_LARGE', message: 'Request body exceeds the allowed size.' },
  'encoding.unsupported': {
    status: 415,
    code: 'UNSUPPORTED_MEDIA_TYPE',
    message: 'Request body encoding is not supported.',
  },
  'charset.unsupported': {
    status: 415,
    code: 'UNSUPPORTED_MEDIA_TYPE',
    message: 'Request body charset is not supported.',
  },
  'request.aborted': { status: 400, code: 'REQUEST_ABORTED', message: 'The request ended before the body was received.' },
  'request.size.invalid': { status: 400, code: 'BAD_REQUEST', message: 'The request body length is invalid.' },
  'stream.encoding.set': { status: 500, code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.' },
  'stream.not.readable': { status: 500, code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.' },
  'parameters.too.many': { status: 413, code: 'PAYLOAD_TOO_LARGE', message: 'Request body has too many parameters.' },
  'entity.verify.failed': { status: 403, code: 'FORBIDDEN', message: 'Request body failed verification.' },
}

const GENERIC_MESSAGE = 'An unexpected error occurred.'
const BAD_REQUEST_MESSAGE = 'The request could not be processed.'

function parserType(err: unknown): string | undefined {
  const type = typeof err === 'object' && err !== null ? (err as { type?: unknown }).type : undefined
  return typeof type === 'string' && PARSER_ERROR_TYPES.has(type) ? type : undefined
}

export interface ErrorHandlerOptions {
  readonly logger: Logger
}

/**
 * Single JSON error contract for the whole API.
 *
 * Express 5 forwards both thrown errors and rejected promises from handlers
 * to this function, so no async wrapper is needed. Three categories are
 * distinguished:
 *
 * 1. `AppError`: expected, its code, status and message are exposed.
 * 2. Tagged client errors from body-parser or the router (bad JSON, oversized
 *    body, undecodable path): mapped to a stable code with a generic message.
 * 3. Everything else: a generic 500.
 *
 * Every branch logs `{ err }`, which the logger reduces to the allowlisted
 * `SafeErrorDiagnostic`; raw messages, stacks and causes never reach the log
 * or the response.
 *
 * If headers were already sent the error is handed back to Express, which
 * closes the connection, since the response can no longer be rewritten.
 */
export function errorHandler({ logger }: ErrorHandlerOptions): ErrorRequestHandler {
  return (err: unknown, req, res, next) => {
    const requestId = getRequestId(res)
    const log = req.log ?? logger.child({ requestId })

    if (res.headersSent) {
      log.error({ err }, 'error after response headers were sent')
      next(err)
      return
    }

    let status: number
    let body: ErrorResponseBody

    if (isAppError(err)) {
      status = err.statusCode
      if (err.headers) res.set(err.headers)
      body = {
        error: {
          code: err.code,
          message: err.message,
          requestId,
          ...(err.details ? { details: err.details } : {}),
        },
      }
      log[status >= 500 ? 'error' : 'warn']({ err, status }, 'request rejected')
    } else {
      const type = parserType(err)
      const parser = type ? PARSER_ERRORS[type] : undefined
      const client = clientStatus(err)

      if (parser) {
        status = parser.status
        body = { error: { code: parser.code, message: parser.message, requestId } }
        log[status >= 500 ? 'error' : 'warn']({ err, status }, 'request body rejected')
      } else if (client !== undefined) {
        status = client
        body = { error: { code: 'BAD_REQUEST', message: BAD_REQUEST_MESSAGE, requestId } }
        log.warn({ err, status }, 'request rejected')
      } else {
        status = 500
        body = { error: { code: 'INTERNAL_ERROR', message: GENERIC_MESSAGE, requestId } }
        log.error({ err, status }, 'unhandled error')
      }
    }

    res.status(status).json(body)
  }
}
