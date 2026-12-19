import { createHash, timingSafeEqual } from 'node:crypto'
import { isIP } from 'node:net'
import type { Request, RequestHandler } from 'express'
import { EDGE_KEY_HEADER, EDGE_SECRET_MAX_LENGTH, type EdgeConfig } from '../config/edge.js'
import { AppError } from '../lib/errors.js'

/**
 * Edge authentication and trusted client identity (Phase 8B.1).
 *
 * Mounted on `/api` before the JSON parser, every router and every rate
 * limiter, so a request that does not carry the edge secret is refused
 * before any body is read and before any limiter budget is spent. The
 * liveness and readiness probes are mounted outside `/api` and are never
 * affected.
 *
 * The header is accepted only as a single string value of a bounded
 * length; a repeated header (Node joins repeats with a comma, or presents
 * an array) is refused as `duplicate`. The comparison hashes the received
 * value and each configured secret with SHA-256 and compares the digests
 * with `timingSafeEqual`, so the time taken never depends on how many
 * leading characters matched or on the length of the received value.
 *
 * On success the request's client address is taken from the first entry
 * of `X-Forwarded-For`: the Vercel edge overwrites that header with the
 * visitor's public address on every request it forwards (documented
 * anti-spoofing behaviour), and nothing a visitor sends can pass the
 * secret check without going through Vercel. The address is validated
 * and normalised (IPv4 as received; IPv6 lower-case and compressed;
 * IPv4-mapped IPv6 reduced to the IPv4). A validated request whose
 * address cannot be resolved is refused in `enforce` (`403
 * EDGE_CLIENT_UNRESOLVED`): the identity every limiter and audit record
 * relies on is missing, and pooling such requests under one shared key
 * would let one visitor exhaust the budget of all. In `observe` it is
 * logged and served with the un-authenticated identity, so the staged
 * activation shows the condition before it can refuse anything.
 *
 * `res.locals.edge` records the outcome; `clientIp` and `clientKey`
 * (`src/auth/request.ts`, `src/auth/rateLimit.ts`) read it, so every
 * IP-based limiter and every audit record uses the same identity.
 *
 * Modes: `enforce` refuses a failing request (`403
 * EDGE_AUTHENTICATION_REQUIRED`, `Cache-Control: no-store`); `observe`
 * logs the outcome and lets the request proceed with the un-authenticated
 * identity (socket peer or `TRUST_PROXY`), for the staged activation.
 * Nothing about the received value or the secret reaches a log line.
 */

export const EDGE_PROTECTED_PREFIX = '/api'
export const EDGE_AUTHENTICATION_REQUIRED_CODE = 'EDGE_AUTHENTICATION_REQUIRED'
export const EDGE_CLIENT_UNRESOLVED_CODE = 'EDGE_CLIENT_UNRESOLVED'

export type EdgeAuthenticationOutcome = 'authenticated' | 'unresolved' | 'missing' | 'duplicate' | 'malformed' | 'mismatch'

export type EdgeAuthenticationState =
  | {
      /** The key validated and the forwarded address resolved: the one trusted identity. */
      readonly authenticated: true
      readonly outcome: 'authenticated'
      readonly clientIp: string
    }
  | {
      /** Not trusted: the key failed, or (`unresolved`) it validated but no usable address was forwarded. */
      readonly authenticated: false
      readonly outcome: Exclude<EdgeAuthenticationOutcome, 'authenticated'>
      readonly clientIp: null
    }

declare global {
  namespace Express {
    interface Locals {
      /** Present on every `/api` request when edge protection is `observe` or `enforce`. */
      edge?: EdgeAuthenticationState
    }
  }
}

export function edgeAuthenticationRequired(): AppError {
  return new AppError(EDGE_AUTHENTICATION_REQUIRED_CODE, 403, 'This request must come from the application edge.', {
    headers: { 'Cache-Control': 'no-store' },
  })
}

export function edgeClientUnresolved(): AppError {
  return new AppError(EDGE_CLIENT_UNRESOLVED_CODE, 403, 'The application edge did not identify this request.', {
    headers: { 'Cache-Control': 'no-store' },
  })
}

function digest(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest()
}

/** Classifies the received header without comparing it; `value` is returned only when it is a single well-formed string. */
export function readEdgeKey(headers: Request['headers']): { readonly outcome: Exclude<EdgeAuthenticationOutcome, 'authenticated' | 'mismatch'> } | { readonly value: string } {
  const raw = headers[EDGE_KEY_HEADER]
  if (raw === undefined || raw === '') return { outcome: 'missing' }
  if (Array.isArray(raw) || raw.includes(',')) return { outcome: 'duplicate' }
  if (raw.length > EDGE_SECRET_MAX_LENGTH || !/^[\x21-\x7e]+$/.test(raw)) return { outcome: 'malformed' }
  return { value: raw }
}

/**
 * The visitor address from a forwarded header value as the edge delivers
 * it: the first comma-separated entry, validated and normalised, or `null`.
 */
export function resolveForwardedClientIp(header: string | string[] | undefined): string | null {
  const joined = Array.isArray(header) ? header.join(',') : header
  if (typeof joined !== 'string' || joined.length === 0 || joined.length > 1024) return null
  const first = joined.split(',')[0]!.trim()
  return normalizeIp(first)
}

/** `null` unless `value` is a literal IPv4 or IPv6 address; IPv6 is returned lower-case and compressed, IPv4-mapped IPv6 as the IPv4. */
export function normalizeIp(value: string): string | null {
  const family = isIP(value)
  if (family === 4) return value
  if (family !== 6) return null
  const lower = value.toLowerCase()
  const zone = lower.indexOf('%')
  const bare = zone === -1 ? lower : lower.slice(0, zone)
  if (bare.startsWith('::ffff:')) {
    const mapped = bare.slice('::ffff:'.length)
    if (isIP(mapped) === 4) return mapped
  }
  try {
    // The WHATWG URL parser canonicalises IPv6 hosts (compression, lower-case hex).
    const host = new URL(`http://[${bare}]/`).hostname
    return host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : null
  } catch {
    return null
  }
}

export function edgeAuthentication(config: EdgeConfig): RequestHandler {
  if (config.mode === 'off') throw new RangeError('edgeAuthentication: mode off needs no middleware')
  if (config.secrets.length === 0) throw new RangeError('edgeAuthentication: at least one secret is required')
  const accepted = config.secrets.map(digest)

  return (req, res, next) => {
    const read = readEdgeKey(req.headers)
    let outcome: EdgeAuthenticationOutcome
    if ('value' in read) {
      const received = digest(read.value)
      outcome = accepted.some((secret) => timingSafeEqual(secret, received)) ? 'authenticated' : 'mismatch'
    } else {
      outcome = read.outcome
    }

    if (outcome === 'authenticated') {
      const clientIp = resolveForwardedClientIp(req.headers['x-forwarded-for'])
      if (clientIp !== null) {
        res.locals.edge = { authenticated: true, outcome, clientIp }
        next()
        return
      }
      // The key validated but the edge did not deliver a usable visitor
      // address. Never pooled under a shared limiter key: refused in
      // enforce, served with the un-authenticated identity in observe, and
      // logged on every request either way so the staged activation shows
      // the condition before enforce.
      outcome = 'unresolved'
      res.locals.edge = { authenticated: false, outcome, clientIp: null }
      if (config.mode === 'enforce') {
        req.log.warn({ operation: 'edge.auth', outcome, mode: config.mode, forwardedResolved: false }, 'edge-validated request refused: no resolvable forwarded address')
        next(edgeClientUnresolved())
        return
      }
      req.log.warn({ operation: 'edge.auth', outcome, mode: config.mode, forwardedResolved: false }, 'edge-validated request without a resolvable forwarded address; would be refused when enforced')
      next()
      return
    }

    res.locals.edge = { authenticated: false, outcome, clientIp: null }
    if (config.mode === 'enforce') {
      req.log.warn({ operation: 'edge.auth', outcome, mode: config.mode }, 'request refused at the edge boundary')
      next(edgeAuthenticationRequired())
      return
    }
    req.log.warn({ operation: 'edge.auth', outcome, mode: config.mode }, 'request would be refused at the edge boundary')
    next()
  }
}
