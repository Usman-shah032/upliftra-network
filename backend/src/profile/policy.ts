import type { RateLimitRule } from '../auth/policy.js'
import type { WorkLimiterOptions } from '../auth/workLimiter.js'

const MINUTE_MS = 60 * 1000
const HOUR_MS = 60 * MINUTE_MS

/**
 * Per-IP budgets for the profile endpoints, separate from the
 * authentication limiters so that profile editing can never consume the
 * credential-attempt budget and vice versa. Same limiter implementation,
 * same key (`req.ip`), same in-process limitation as `AUTH_RATE_LIMITS`.
 */
export const PROFILE_RATE_LIMITS = {
  /** `GET /profile/me`. */
  readsPerIp: { limit: 120, windowMs: MINUTE_MS },
  /** Every state-changing profile request. */
  writesPerIp: { limit: 60, windowMs: MINUTE_MS },
  /** `PUT` and `DELETE /profile/me/picture` additionally: picture writes are the most expensive requests the API accepts. */
  picturesPerIp: { limit: 12, windowMs: HOUR_MS },
} as const satisfies Record<string, RateLimitRule>

/**
 * Admission for receiving upload bodies, separate from decoding. At most
 * `maxConcurrent` bodies are being buffered at once, so the process never
 * holds more than `maxConcurrent` x 5 MiB of upload bytes; `maxQueued`
 * further requests wait (nothing of theirs is read while they wait) and
 * anything beyond that is answered 503 with `Retry-After` at once. Each
 * read has an absolute deadline (`bodyDeadlineMs`) from its first moment
 * that incoming bytes never extend, after which the buffer is released,
 * 408 is answered and the connection closed.
 */
export const PROFILE_PICTURE_UPLOAD = {
  maxConcurrent: 8,
  maxQueued: 8,
  retryAfterSeconds: 5,
  bodyDeadlineMs: 30_000,
} as const satisfies WorkLimiterOptions & { readonly bodyDeadlineMs: number }

/**
 * Bound on simultaneous picture decoding, taken only once a body is
 * complete: at most `maxConcurrent` images are decoded at once, `maxQueued`
 * further complete uploads wait, and anything beyond that is answered 503
 * with `Retry-After` without decoding.
 */
export const PROFILE_PICTURE_PROCESSING = {
  maxConcurrent: 2,
  maxQueued: 4,
  retryAfterSeconds: 5,
} as const satisfies WorkLimiterOptions
