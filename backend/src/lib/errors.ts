import { existsSync } from 'node:fs'
import { isAbsolute, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isKnownConstraintName, KNOWN_CONSTRAINTS, type AccountTableName, type KnownConstraintName } from '../db/constants.js'

/**
 * Expected, safe-to-expose application errors, plus the safe diagnostic view
 * of any thrown value used by every log line.
 *
 * Anything thrown that is not an `AppError` (or a body-parser / router HTTP
 * error) is treated as unexpected by the error handler: the client receives a
 * generic 500 and the server log receives only the allowlisted diagnostic
 * fields described by `SafeErrorDiagnostic`.
 */

export interface ErrorDetail {
  readonly path: string
  readonly message: string
}

export interface AppErrorOptions {
  readonly details?: readonly ErrorDetail[]
  readonly cause?: unknown
  /** Response headers to set with the error (for example `Retry-After` on 429 and 503). */
  readonly headers?: Readonly<Record<string, string>>
}

export class AppError extends Error {
  readonly code: string
  readonly statusCode: number
  readonly details: readonly ErrorDetail[] | undefined
  readonly headers: Readonly<Record<string, string>> | undefined

  constructor(code: string, statusCode: number, message: string, options: AppErrorOptions = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause })
    this.name = 'AppError'
    this.code = code
    this.statusCode = statusCode
    this.details = options.details
    this.headers = options.headers
  }
}

export function isAppError(value: unknown): value is AppError {
  return value instanceof AppError
}

/** Shape of every JSON error response produced by this API. */
export interface ErrorResponseBody {
  readonly error: {
    readonly code: string
    readonly message: string
    readonly requestId: string
    readonly details?: readonly ErrorDetail[]
  }
}

/**
 * Safe diagnostic view of any thrown value, for logging.
 *
 * Every field comes from trusted application logic or from a closed
 * allowlist; nothing is copied from an arbitrary exception's `name`,
 * `message`, `code`, `stack` or `cause`, because third-party and future code
 * may embed credentials, tokens or connection strings in them.
 */
export interface SafeErrorDiagnostic {
  /** Classification decided by this module, never by the thrown value. */
  readonly kind: 'app' | 'parser' | 'client' | 'database' | 'unexpected' | 'nonError'
  /** Built-in error class name from `KNOWN_ERROR_CLASSES`, else `Error`. */
  readonly errorClass?: string
  /** `AppError.code`, a body-parser type, a PostgreSQL SQLSTATE from `KNOWN_DATABASE_CODES`, or a Node system code from `KNOWN_SYSTEM_CODES`. */
  readonly code?: string
  /** Name of the violated constraint, only when it is one of `KNOWN_CONSTRAINTS`. */
  readonly constraint?: KnownConstraintName
  readonly status?: number
  /** Number of chained `cause` values (bounded); their contents are never logged. */
  readonly causeDepth?: number
  /** `relative/file:line:column` of the first frame inside this backend, when it can be verified on disk. */
  readonly location?: string
  /** `typeof` of a non-Error thrown value. Its content is never logged. */
  readonly valueType?: string
}

export const KNOWN_ERROR_CLASSES: ReadonlySet<string> = new Set([
  'Error',
  'TypeError',
  'RangeError',
  'SyntaxError',
  'ReferenceError',
  'EvalError',
  'URIError',
  'AggregateError',
])

/** Node system error codes worth seeing in a server log; anything else is dropped. */
export const KNOWN_SYSTEM_CODES: ReadonlySet<string> = new Set([
  'EADDRINUSE',
  'EADDRNOTAVAIL',
  'EACCES',
  'EPERM',
  'ECONNREFUSED',
  'ECONNRESET',
  'EPIPE',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EMFILE',
  'ENFILE',
  'ENOENT',
])

/**
 * PostgreSQL SQLSTATE codes worth distinguishing in a log line. Any other
 * code, and every `message`, `detail`, `hint`, `where`, `query` or parameter
 * value carried by a database error, is dropped.
 */
export const KNOWN_DATABASE_CODES: ReadonlySet<string> = new Set([
  '08001', // sqlclient_unable_to_establish_sqlconnection
  '08003', // connection_does_not_exist
  '08006', // connection_failure
  '23503', // foreign_key_violation
  '23505', // unique_violation
  '23514', // check_violation
  '25006', // read_only_sql_transaction
  '28000', // invalid_authorization_specification
  '28P01', // invalid_password
  '3D000', // invalid_catalog_name (database does not exist)
  '40001', // serialization_failure
  '40P01', // deadlock_detected
  '42501', // insufficient_privilege
  '42703', // undefined_column
  '42P01', // undefined_table
  '53100', // disk_full
  '53300', // too_many_connections
  '57014', // query_canceled (statement_timeout)
  '57P01', // admin_shutdown
  '57P03', // cannot_connect_now
])

export type DatabaseErrorCategory =
  | 'unique_violation'
  | 'foreign_key_violation'
  | 'check_violation'
  | 'serialization_failure'
  | 'deadlock_detected'

/** Integrity and concurrency SQLSTATEs that application code may classify precisely. */
export const DATABASE_ERROR_CATEGORIES: ReadonlyMap<string, DatabaseErrorCategory> = new Map([
  ['23505', 'unique_violation'],
  ['23503', 'foreign_key_violation'],
  ['23514', 'check_violation'],
  ['40001', 'serialization_failure'],
  ['40P01', 'deadlock_detected'],
])

export interface DatabaseErrorClassification {
  readonly code: string
  readonly category: DatabaseErrorCategory
  /** Present only when the driver reported a constraint name that the migrations created. */
  readonly constraint?: KnownConstraintName
  /** Table owning `constraint`, from the same registry. */
  readonly table?: AccountTableName
  /** Serialization failures and deadlocks may be retried by the caller; integrity violations never. */
  readonly retryable: boolean
}

/**
 * Precise internal classification of an integrity or concurrency failure
 * raised by PostgreSQL. Returns `undefined` for anything else, including
 * errors that merely carry a `code` property of another kind.
 *
 * A unique violation is classified by its constraint name, never assumed to
 * be an email conflict: `sessions_token_hash_key`, `account_tokens_token_hash_key`,
 * `account_tokens_one_live_per_purpose`, `account_roles_pkey` and
 * `accounts_email_key` are all 23505. Public responses never carry any of
 * this; callers map the classification to generic application behaviour.
 */
export function classifyDatabaseError(value: unknown): DatabaseErrorClassification | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const err = value as ErrorLike
  if (typeof err.code !== 'string') return undefined
  const category = DATABASE_ERROR_CATEGORIES.get(err.code)
  if (!category) return undefined
  const base = { code: err.code, category, retryable: category === 'serialization_failure' || category === 'deadlock_detected' }
  if (isKnownConstraintName(err.constraint)) {
    return { ...base, constraint: err.constraint, table: KNOWN_CONSTRAINTS[err.constraint].table }
  }
  return base
}

/** body-parser error types this API maps; used both for responses and for logging. */
export const PARSER_ERROR_TYPES: ReadonlySet<string> = new Set([
  'entity.parse.failed',
  'entity.too.large',
  'encoding.unsupported',
  'charset.unsupported',
  'request.aborted',
  'request.size.invalid',
  'stream.encoding.set',
  'stream.not.readable',
  'parameters.too.many',
  'entity.verify.failed',
])

const MAX_CAUSE_DEPTH = 5
const MAX_STACK_LINES_SCANNED = 20
const FRAME_PATTERN = /^\s+at (?:.+? \()?(.+?):(\d+):(\d+)\)?$/

/** Backend root (parent of `src/` and `dist/`), used to confine reported locations. */
const BACKEND_ROOT = fileURLToPath(new URL('../../', import.meta.url))

interface ErrorLike {
  readonly type?: unknown
  readonly status?: unknown
  readonly statusCode?: unknown
  readonly code?: unknown
  readonly constraint?: unknown
  readonly cause?: unknown
  readonly stack?: unknown
  readonly constructor?: unknown
}

/**
 * Builds the loggable diagnostic for a thrown value. See `SafeErrorDiagnostic`
 * for what is and is not included. Registered as the logger's `err`
 * serializer so every `{ err }` log call, including pino-http's and the fatal
 * handlers', goes through it.
 */
export function describeError(value: unknown): SafeErrorDiagnostic {
  if (isAppError(value)) {
    return {
      kind: 'app',
      code: value.code,
      status: value.statusCode,
      ...withCauseDepth(value),
      ...withLocation(value.stack),
    }
  }

  if (!(value instanceof Error)) {
    return { kind: 'nonError', valueType: value === null ? 'null' : typeof value }
  }

  const tagged = value as ErrorLike
  if (typeof tagged.type === 'string' && PARSER_ERROR_TYPES.has(tagged.type)) {
    return { kind: 'parser', code: tagged.type, ...withStatus(tagged) }
  }

  const status = clientStatus(value)
  if (status !== undefined) {
    return { kind: 'client', status, ...withLocation(value.stack) }
  }

  const database = findDatabaseError(value)
  if (database) {
    return {
      kind: 'database',
      code: database.code,
      ...withKnownConstraint(database.error),
      ...withCauseDepth(value),
      ...withLocation(value.stack),
    }
  }

  return {
    kind: 'unexpected',
    errorClass: knownErrorClass(value),
    ...withSystemCode(tagged),
    ...withCauseDepth(value),
    ...withLocation(value.stack),
  }
}

/** 4xx status carried by an http-errors style object (body-parser, router), else undefined. */
export function clientStatus(value: unknown): number | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const err = value as ErrorLike
  const status = typeof err.status === 'number' ? err.status : err.statusCode
  return typeof status === 'number' && Number.isInteger(status) && status >= 400 && status <= 499 ? status : undefined
}

function withStatus(err: ErrorLike): { status?: number } {
  const status = typeof err.status === 'number' ? err.status : err.statusCode
  return typeof status === 'number' && Number.isInteger(status) && status >= 400 && status <= 599 ? { status } : {}
}

/**
 * The first error in the (bounded) `cause` chain, the thrown value included,
 * whose `code` is an allowlisted SQLSTATE. Drizzle wraps every driver failure
 * in a `DrizzleQueryError` that carries no `code` of its own; the pg error
 * with the SQLSTATE and constraint name is its `cause`. Only the code and a
 * migration-created constraint name are ever read from it.
 */
function findDatabaseError(value: Error): { error: ErrorLike; code: string } | undefined {
  let current: unknown = value
  for (let depth = 0; depth <= MAX_CAUSE_DEPTH && current instanceof Error; depth += 1) {
    const candidate = current as ErrorLike
    if (typeof candidate.code === 'string' && KNOWN_DATABASE_CODES.has(candidate.code)) {
      return { error: candidate, code: candidate.code }
    }
    current = candidate.cause
  }
  return undefined
}

function knownErrorClass(error: Error): string {
  const name = (error.constructor as { name?: unknown } | undefined)?.name
  return typeof name === 'string' && KNOWN_ERROR_CLASSES.has(name) ? name : 'Error'
}

/** The constraint name is logged only when the migrations created it; any other value is dropped unseen. */
function withKnownConstraint(err: ErrorLike): { constraint?: KnownConstraintName } {
  return isKnownConstraintName(err.constraint) ? { constraint: err.constraint } : {}
}

function withSystemCode(err: ErrorLike): { code?: string } {
  return typeof err.code === 'string' && KNOWN_SYSTEM_CODES.has(err.code) ? { code: err.code } : {}
}

function withCauseDepth(error: Error): { causeDepth?: number } {
  let depth = 0
  let current: unknown = (error as ErrorLike).cause
  while (current !== undefined && current !== null && depth < MAX_CAUSE_DEPTH) {
    depth += 1
    current = current instanceof Error ? (current as ErrorLike).cause : undefined
  }
  return depth > 0 ? { causeDepth: depth } : {}
}

function withLocation(stack: unknown): { location?: string } {
  const location = safeLocation(stack)
  return location ? { location } : {}
}

/**
 * First stack frame that points at a file inside this backend, reported as a
 * root-relative path with line and column. The output alphabet is limited to
 * a path that exists on disk under `BACKEND_ROOT` plus two integers, so an
 * exception message that imitates a frame cannot smuggle arbitrary text
 * through; at worst it names a real file. Header lines (which contain the
 * message) never match the frame pattern unless they contain a newline, and
 * the on-disk check covers that case.
 */
export function safeLocation(stack: unknown): string | undefined {
  if (typeof stack !== 'string') return undefined
  const lines = stack.split('\n').slice(0, MAX_STACK_LINES_SCANNED)
  for (const line of lines) {
    const match = FRAME_PATTERN.exec(line)
    if (!match) continue
    const [, rawFile, lineNumber, column] = match
    let file = rawFile ?? ''
    if (file.startsWith('file://')) {
      try {
        file = fileURLToPath(file)
      } catch {
        continue
      }
    }
    if (!isAbsolute(file)) continue
    const relativePath = relative(BACKEND_ROOT, file)
    if (relativePath === '' || relativePath.startsWith('..') || isAbsolute(relativePath)) continue
    if (!existsSync(file)) continue
    return `${relativePath.split(sep).join('/')}:${lineNumber}:${column}`
  }
  return undefined
}
