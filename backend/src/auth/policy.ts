/**
 * Authentication policy values approved for Phase 7C (10 December 2026).
 * Schema-level lifetimes live in `src/db/constants.ts`; everything here is
 * application behaviour layered on top of them.
 */

const MINUTE_MS = 60 * 1000

/** New-password rules. Counts are Unicode code points after NFC normalisation. */
export const PASSWORD_POLICY = {
  minCodePoints: 15,
  maxCodePoints: 128,
  /** Hard byte bound checked explicitly; 128 code points can never exceed it, so nothing is ever truncated. */
  maxUtf8Bytes: 512,
  /** Raw JSON string length accepted before any normalisation, so a pathological body is rejected cheaply. */
  maxRawLength: 1024,
} as const

/**
 * scrypt parameters (approved): N = 2^17, r = 8, p = 1, 16-byte salt,
 * 32-byte key. `maxmem` must exceed 128 * N * r bytes (128 MiB); 160 MiB
 * leaves explicit headroom for OpenSSL's bookkeeping and is checked by a
 * test so it cannot drift below the requirement.
 */
export const SCRYPT_PARAMS = {
  ln: 17,
  r: 8,
  p: 1,
  saltBytes: 16,
  keyBytes: 32,
  maxmem: 160 * 1024 * 1024,
} as const

/**
 * Parameter sets a stored hash may carry. Verification refuses any other
 * combination before touching scrypt, so a tampered or legacy row cannot
 * make the server allocate more memory or burn more CPU than planned.
 */
export const ALLOWED_SCRYPT_PARAMS: ReadonlyArray<{ readonly ln: number; readonly r: number; readonly p: number }> = [
  { ln: SCRYPT_PARAMS.ln, r: SCRYPT_PARAMS.r, p: SCRYPT_PARAMS.p },
]

/**
 * Bound on simultaneous password hashing. Each scrypt call holds about
 * 128 MiB for roughly 100 ms, so two in flight cap the extra memory at
 * about 256 MiB; requests beyond the queue depth are answered 503 with
 * `Retry-After` instead of being queued without limit.
 */
export const HASHING_LIMITS = {
  maxConcurrent: 2,
  maxQueued: 16,
  retryAfterSeconds: 2,
} as const

export interface RateLimitRule {
  readonly limit: number
  readonly windowMs: number
}

/**
 * Initial development defaults (approved). Keys are the client IP as seen by
 * Express (`req.ip`, which honours `TRUST_PROXY` and nothing else) or the
 * canonical email address. The limiter is per process and in memory: a
 * restart forgets every counter, and several instances do not share one.
 * The database cooldown and issue budget remain the backstop for
 * registration e-mail.
 */
export const AUTH_RATE_LIMITS = {
  /** Every credential-bearing or e-mail-sending attempt, per IP. */
  attemptsPerIp: { limit: 20, windowMs: 15 * MINUTE_MS },
  /** Login attempts per canonical address, whether or not it exists. */
  loginPerEmail: { limit: 10, windowMs: 15 * MINUTE_MS },
  /** Registration start/resend and password-reset requests per address. */
  deliveryPerEmail: { limit: 5, windowMs: 15 * MINUTE_MS },
  /** Authenticated reads and logouts (`GET /me`, `POST /logout`), per IP; kept apart from attempt budgets. */
  readsPerIp: { limit: 120, windowMs: MINUTE_MS },
  /** Legal re-acceptance (`POST /legal/accept`), per IP: one locked transaction each, rarely more than once per member and version. */
  legalWritesPerIp: { limit: 30, windowMs: 15 * MINUTE_MS },
} as const satisfies Record<string, RateLimitRule>

/** Upper bound on distinct keys one limiter remembers; see `rateLimit.ts` for eviction. */
export const RATE_LIMIT_MAX_KEYS = 10_000

/** Host-only session cookie (no `Domain` attribute), `HttpOnly`, `SameSite=Lax`, `Path=/`. */
export const SESSION_COOKIE_NAME = 'upliftra_session'

/**
 * Paths on the application origin that receive e-mailed tokens in the URL
 * fragment (`#t=<token>`), so no server, mail scanner or link preview ever
 * sees the token. The approved registration design names the completion
 * page `/register/complete`; the existing React route for that step is
 * `/verify-email`, so the link uses that route until the frontend phase
 * decides otherwise. Both values are constants so a change is one edit.
 */
export const AUTH_LINK_PATHS = {
  registrationComplete: '/verify-email',
  passwordReset: '/reset-password',
} as const

export const TOKEN_FRAGMENT_PARAMETER = 't'

/** Default legal version identifiers for development and test only. */
export const DEFAULT_DRAFT_LEGAL_VERSION = '2026-12-draft'
