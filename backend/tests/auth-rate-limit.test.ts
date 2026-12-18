import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import express from 'express'
import request from 'supertest'
import { AUTH_RATE_LIMITS, RATE_LIMIT_MAX_KEYS } from '../src/auth/policy.js'
import { clientKey, createRateLimiter, enforceLimit, rateLimitByClient } from '../src/auth/rateLimit.js'
import { createManualClock } from '../src/lib/clock.js'
import { isAppError } from '../src/lib/errors.js'
import { errorHandler } from '../src/middleware/errorHandler.js'
import { captureLogs, TEST_EPOCH } from './helpers.js'

describe('rate limiter', () => {
  it('allows `limit` hits per sliding window and reports Retry-After in whole seconds', () => {
    const clock = createManualClock(TEST_EPOCH)
    const limiter = createRateLimiter({ rule: { limit: 3, windowMs: 10_000 }, clock })
    assert.deepEqual(limiter.hit('k'), { allowed: true })
    clock.advance(1_000)
    assert.deepEqual(limiter.hit('k'), { allowed: true })
    clock.advance(1_000)
    assert.deepEqual(limiter.hit('k'), { allowed: true })
    assert.deepEqual(limiter.hit('k'), { allowed: false, retryAfterSeconds: 8 })
    assert.deepEqual(limiter.hit('other'), { allowed: true }, 'keys are independent')
    clock.advance(7_999)
    assert.equal(limiter.hit('k').allowed, false)
    clock.advance(1)
    assert.deepEqual(limiter.hit('k'), { allowed: true }, 'oldest hit left the window')
    assert.equal(limiter.hit('k').allowed, false, 'the window slides; only one slot freed')
  })

  it('never reports less than one second', () => {
    const clock = createManualClock(TEST_EPOCH)
    const limiter = createRateLimiter({ rule: { limit: 1, windowMs: 100 }, clock })
    limiter.hit('k')
    assert.deepEqual(limiter.hit('k'), { allowed: false, retryAfterSeconds: 1 })
  })

  it('sweeps expired keys and bounds the number of keys', () => {
    const clock = createManualClock(TEST_EPOCH)
    const limiter = createRateLimiter({ rule: { limit: 2, windowMs: 1_000 }, clock, maxKeys: 3 })
    limiter.hit('a')
    limiter.hit('b')
    limiter.hit('c')
    assert.equal(limiter.size, 3)
    // Full and nothing expired: the oldest key is evicted to admit the new one.
    assert.deepEqual(limiter.hit('d'), { allowed: true })
    assert.equal(limiter.size, 3)
    assert.deepEqual(limiter.hit('a'), { allowed: true }, 'evicted key starts fresh')
    clock.advance(1_000)
    // A window has elapsed: the next hit sweeps everything expired.
    limiter.hit('e')
    assert.equal(limiter.size, 1)
    assert.equal(RATE_LIMIT_MAX_KEYS, 10_000)
  })

  it('rejects invalid rules', () => {
    const clock = createManualClock(TEST_EPOCH)
    assert.throws(() => createRateLimiter({ rule: { limit: 0, windowMs: 1 }, clock }), RangeError)
    assert.throws(() => createRateLimiter({ rule: { limit: 1, windowMs: 0 }, clock }), RangeError)
    assert.throws(() => createRateLimiter({ rule: { limit: 1, windowMs: 1 }, clock, maxKeys: 0 }), RangeError)
  })

  it('keeps the approved initial values', () => {
    assert.deepEqual(AUTH_RATE_LIMITS, {
      attemptsPerIp: { limit: 20, windowMs: 900_000 },
      loginPerEmail: { limit: 10, windowMs: 900_000 },
      deliveryPerEmail: { limit: 5, windowMs: 900_000 },
      readsPerIp: { limit: 120, windowMs: 60_000 },
      legalWritesPerIp: { limit: 30, windowMs: 900_000 },
    })
  })

  it('enforceLimit throws the 429 with Retry-After', () => {
    const clock = createManualClock(TEST_EPOCH)
    const limiter = createRateLimiter({ rule: { limit: 1, windowMs: 5_000 }, clock })
    enforceLimit(limiter, 'x')
    assert.throws(
      () => enforceLimit(limiter, 'x'),
      (error: unknown) => isAppError(error) && error.statusCode === 429 && error.code === 'RATE_LIMITED' && error.headers?.['Retry-After'] === '5',
    )
  })
})

describe('client key', () => {
  it('uses req.ip only and never a forwarded header', async () => {
    assert.equal(clientKey({ ip: '203.0.113.9' }), '203.0.113.9')
    assert.equal(clientKey({ ip: undefined as unknown as string }), 'unknown')
    assert.equal(clientKey({ ip: '' }), 'unknown')

    const clock = createManualClock(TEST_EPOCH)
    const limiter = createRateLimiter({ rule: { limit: 1, windowMs: 60_000 }, clock })
    const app = express()
    app.set('trust proxy', false)
    app.get('/x', rateLimitByClient(limiter), (_req, res) => res.status(200).json({ ok: true }))
    app.use(errorHandler({ logger: captureLogs().logger }))

    const first = await request(app).get('/x').set('X-Forwarded-For', '198.51.100.1')
    assert.equal(first.status, 200)
    // A different forwarded value must not count as a different client.
    const second = await request(app).get('/x').set('X-Forwarded-For', '198.51.100.2')
    assert.equal(second.status, 429)
    assert.equal(second.headers['retry-after'], '60')
    assert.equal((second.body as { error: { code: string } }).error.code, 'RATE_LIMITED')
  })
})
