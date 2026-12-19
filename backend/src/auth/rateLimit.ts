import type { RequestHandler } from 'express'
import type { Clock } from '../lib/clock.js'
import { AppError } from '../lib/errors.js'
import { RATE_LIMIT_MAX_KEYS, type RateLimitRule } from './policy.js'
import { clientIp, type ClientIdentitySource } from './request.js'

export type RateLimitVerdict = { readonly allowed: true } | { readonly allowed: false; readonly retryAfterSeconds: number }

export interface RateLimiter {
  /** Records one hit for `key` if allowed; otherwise reports how long to wait. */
  hit(key: string): RateLimitVerdict
  /** Number of keys currently remembered (for tests and diagnostics). */
  readonly size: number
}

export interface CreateRateLimiterOptions {
  readonly rule: RateLimitRule
  readonly clock: Clock
  readonly maxKeys?: number
}

/**
 * In-memory sliding-window limiter, one instance per rule.
 *
 * Storage is bounded two ways: a key holds at most `limit` timestamps, and
 * the map holds at most `maxKeys` keys. Expired timestamps are pruned on
 * every hit to their key, and a full sweep runs when a window has elapsed
 * since the last one or when the map is full. If the map is still full
 * after a sweep, the oldest key is evicted (insertion order), which can
 * forgive one client under memory pressure but never blocks a new one.
 *
 * Limitation (documented): counters live in this process only. A restart
 * resets them and several instances do not share them; database-level
 * cooldowns and budgets remain the backstop for registration e-mail.
 */
export function createRateLimiter({ rule, clock, maxKeys = RATE_LIMIT_MAX_KEYS }: CreateRateLimiterOptions): RateLimiter {
  if (!Number.isInteger(rule.limit) || rule.limit < 1) throw new RangeError('limit must be a positive integer')
  if (!Number.isInteger(rule.windowMs) || rule.windowMs < 1) throw new RangeError('windowMs must be a positive integer')
  if (!Number.isInteger(maxKeys) || maxKeys < 1) throw new RangeError('maxKeys must be a positive integer')

  const hits = new Map<string, number[]>()
  let lastSweep = clock.now().getTime()

  function prune(timestamps: number[], now: number): number[] {
    const cutoff = now - rule.windowMs
    let first = 0
    while (first < timestamps.length && timestamps[first]! <= cutoff) first += 1
    return first === 0 ? timestamps : timestamps.slice(first)
  }

  function sweep(now: number): void {
    lastSweep = now
    for (const [key, timestamps] of hits) {
      const kept = prune(timestamps, now)
      if (kept.length === 0) hits.delete(key)
      else if (kept !== timestamps) hits.set(key, kept)
    }
  }

  return {
    hit(key) {
      const now = clock.now().getTime()
      if (now - lastSweep >= rule.windowMs) sweep(now)

      const existing = hits.get(key)
      const timestamps = existing ? prune(existing, now) : []

      if (timestamps.length >= rule.limit) {
        hits.set(key, timestamps)
        const oldest = timestamps[0]!
        return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((oldest + rule.windowMs - now) / 1000)) }
      }

      if (!existing && hits.size >= maxKeys) {
        sweep(now)
        if (hits.size >= maxKeys) {
          const oldestKey = hits.keys().next().value
          if (oldestKey !== undefined) hits.delete(oldestKey)
        }
      }

      timestamps.push(now)
      if (existing) hits.delete(key) // re-insert so insertion order tracks recency
      hits.set(key, timestamps)
      return { allowed: true }
    },
    get size() {
      return hits.size
    },
  }
}

export function rateLimitError(retryAfterSeconds: number): AppError {
  return new AppError('RATE_LIMITED', 429, 'Too many requests. Try again later.', {
    headers: { 'Retry-After': String(retryAfterSeconds) },
  })
}

/** Key for a request without any literal client address (never the case on a TCP socket). */
export const UNKNOWN_CLIENT_KEY = 'unknown'

/**
 * The client key for per-IP limits: the same trusted identity the audit
 * trail stores (`clientIp` in `request.ts`). After edge authentication it
 * is the visitor address the edge forwarded (an authenticated state always
 * carries one; a validated request without a resolvable address is never
 * authenticated and is refused when enforced); otherwise `req.ip`, which
 * is the socket address unless `TRUST_PROXY` names the number of trusted
 * hops, in which case Express derives it from `X-Forwarded-For` for those
 * hops only. No other header is ever consulted, so a client cannot choose
 * its own key, and no two visitors are ever pooled under a shared key.
 */
export function clientKey(req: ClientIdentitySource): string {
  return clientIp(req) ?? (typeof req.ip === 'string' && req.ip.length > 0 ? req.ip : UNKNOWN_CLIENT_KEY)
}

/** Middleware form for per-IP limits; rejects with 429 before the body is read. */
export function rateLimitByClient(limiter: RateLimiter): RequestHandler {
  return (req, _res, next) => {
    const verdict = limiter.hit(clientKey(req))
    if (!verdict.allowed) {
      next(rateLimitError(verdict.retryAfterSeconds))
      return
    }
    next()
  }
}

/** In-handler form for keys only known after validation (the canonical e-mail). Throws the 429. */
export function enforceLimit(limiter: RateLimiter, key: string): void {
  const verdict = limiter.hit(key)
  if (!verdict.allowed) throw rateLimitError(verdict.retryAfterSeconds)
}
