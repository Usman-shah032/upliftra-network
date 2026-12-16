/**
 * Provider-independent private object storage, used for profile pictures.
 *
 * The interface is deliberately tiny: one bounded `put` that never
 * overwrites, one `get` of a whole object and one `delete`. Objects are
 * addressed by canonical keys that the application generates
 * (`<account uuid>/<32 hex>.jpg`); nothing above this interface knows a
 * bucket name, a URL or a credential, and nothing returns one. The Supabase
 * implementation lives in `supabase.ts`; `none.ts` is the explicit
 * "unconfigured" provider; an in-memory double lives in `tests/support/`.
 */

export type StorageFailureReason =
  /** No provider is configured (development and test may run without one); nothing was attempted. */
  | 'unconfigured'
  /** The key did not have the canonical shape; nothing was sent. */
  | 'invalid_key'
  /** No answer within the timeout; a `put` may or may not have created the object. */
  | 'timeout'
  /** The connection failed or was reset before an answer arrived. */
  | 'network'
  /** The endpoint answered with a redirect, which is never followed. */
  | 'redirect'
  /** 401 or 403: the credential was refused. */
  | 'unauthorized'
  /** 404 where an object or bucket was expected to exist. */
  | 'not_found'
  /** 409: the object already exists (uploads never overwrite). */
  | 'conflict'
  /** 413: the object is larger than the bucket allows. */
  | 'too_large'
  /** 429: the provider's rate limit. */
  | 'rate_limited'
  /** Any other 4xx: the provider refused the request. */
  | 'rejected'
  /** 5xx: the provider could not process the request. */
  | 'unavailable'
  /** A 2xx answer whose body was not what the operation expects (or was too large to read). */
  | 'malformed_response'

export interface StorageErrorOptions {
  readonly status?: number
  readonly retryAfterSeconds?: number
  readonly cause?: unknown
}

/**
 * Closed vocabulary for a failed storage operation. The message is fixed;
 * the key, the bucket, the URL, the credential and the provider's response
 * body never appear in it. `accepted` says whether a `put` may still have
 * created the object (a timeout or an unreadable success answer), which is
 * what the picture service needs to decide between cleaning up and
 * preserving the object for reconciliation.
 */
export class StorageError extends Error {
  readonly reason: StorageFailureReason
  readonly status: number | undefined
  readonly retryAfterSeconds: number | undefined
  readonly accepted: 'no' | 'unknown'

  constructor(reason: StorageFailureReason, options: StorageErrorOptions = {}) {
    super(`storage operation failed (${reason})`, options.cause === undefined ? undefined : { cause: options.cause })
    this.name = 'StorageError'
    this.reason = reason
    this.status = options.status
    this.retryAfterSeconds = options.retryAfterSeconds
    this.accepted = reason === 'timeout' || reason === 'malformed_response' ? 'unknown' : 'no'
  }
}

export function isStorageError(value: unknown): value is StorageError {
  return value instanceof StorageError
}

/** Safe log fields for a storage failure; `undefined` for any other error. */
export function describeStorageFailure(error: unknown): { storage: StorageDiagnostic } | undefined {
  if (!isStorageError(error)) return undefined
  return {
    storage: {
      reason: error.reason,
      accepted: error.accepted,
      ...(error.status === undefined ? {} : { status: error.status }),
      ...(error.retryAfterSeconds === undefined ? {} : { retryAfterSeconds: error.retryAfterSeconds }),
    },
  }
}

export interface StorageDiagnostic {
  readonly reason: StorageFailureReason
  readonly accepted: 'no' | 'unknown'
  readonly status?: number
  readonly retryAfterSeconds?: number
}

export type StorageProviderName = 'none' | 'supabase' | 'memory'

export interface ObjectStorage {
  /** Short label for the startup log; never a configuration value. */
  readonly provider: StorageProviderName
  /** `false` for the explicit "none" provider: every operation throws `StorageError('unconfigured')`. */
  readonly configured: boolean
  /** Creates the object. Never overwrites: an existing key is a `conflict`. */
  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>
  /** The whole object, or `undefined` when no such object exists. */
  get(key: string): Promise<Buffer | undefined>
  /** `deleted` when the object existed, `missing` when it did not (already gone counts as success). */
  delete(key: string): Promise<'deleted' | 'missing'>
}
