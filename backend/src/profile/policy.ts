import type { RateLimitRule } from '../auth/policy.js'

const MINUTE_MS = 60 * 1000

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
} as const satisfies Record<string, RateLimitRule>
