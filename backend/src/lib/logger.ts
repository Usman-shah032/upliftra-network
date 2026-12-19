import { pino, stdTimeFunctions, type DestinationStream, type Logger } from 'pino'
import type { LogLevel } from '../config/env.js'
import { describeError } from './errors.js'

export type { Logger }

/**
 * Header values that must never reach a log line, even if a future log call
 * passes a request or response object through the standard serializers. The
 * HTTP logger in `middleware/httpLogger.ts` never logs headers at all, so
 * this list is a second line of defence, not the only one.
 */
export const REDACTED_LOG_PATHS: readonly string[] = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-api-key"]',
  'req.headers["proxy-authorization"]',
  'req.headers.apikey',
  'req.headers["x-upliftra-edge-key"]',
  'res.headers["set-cookie"]',
]

export interface CreateLoggerOptions {
  readonly level: LogLevel
  /**
   * Where log lines are written. Defaults to stdout. Tests pass an in-memory
   * stream so they can assert on what was (and was not) logged.
   */
  readonly destination?: DestinationStream
}

/**
 * The `err` serializer is the safe-error policy's enforcement point: any
 * `{ err }` logged anywhere (error handler, pino-http, startup, fatal
 * handlers) is reduced to `SafeErrorDiagnostic`. Raw messages, stacks and
 * causes never reach a log line.
 */
export function createLogger({ level, destination }: CreateLoggerOptions): Logger {
  const options = {
    name: 'upliftra-api',
    level,
    timestamp: stdTimeFunctions.isoTime,
    redact: { paths: [...REDACTED_LOG_PATHS], censor: '[Redacted]' },
    serializers: { err: describeError },
  }
  return destination ? pino(options, destination) : pino(options)
}
