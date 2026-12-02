import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import request from 'supertest'
import type { ErrorResponseBody } from '../src/lib/errors.js'
import { createTestApp, TEST_ORIGIN } from './helpers.js'

const DISALLOWED_ORIGINS = [
  'http://evil.test',
  'null',
  'http://localhost:5173/',
  'http://localhost:51730',
  'https://localhost:5173',
  'http://localhost:5174',
  'http://evil.localhost:5173',
  'http://localhost:5173.evil.test',
  'HTTP://LOCALHOST:5173',
  'not an origin',
]

describe('CORS policy', () => {
  it('allows the configured development origin exactly', async () => {
    const { app } = createTestApp()
    const res = await request(app).get('/health').set('Origin', TEST_ORIGIN)
    assert.equal(res.status, 200)
    assert.equal(res.headers['access-control-allow-origin'], TEST_ORIGIN)
    assert.equal(res.headers['access-control-allow-credentials'], undefined)
    assert.equal(res.headers['access-control-expose-headers'], 'X-Request-Id')
    assert.match(res.headers['vary'] ?? '', /\bOrigin\b/)
  })

  it('serves requests without an Origin header and emits no CORS headers', async () => {
    const { app } = createTestApp()
    const res = await request(app).get('/health')
    assert.equal(res.status, 200)
    assert.equal(res.headers['access-control-allow-origin'], undefined)
    assert.match(res.headers['vary'] ?? '', /\bOrigin\b/)
  })

  for (const origin of DISALLOWED_ORIGINS) {
    it(`emits no CORS headers for origin ${JSON.stringify(origin)}`, async () => {
      const { app } = createTestApp()
      const res = await request(app).get('/health').set('Origin', origin)
      assert.equal(res.status, 200)
      assert.equal(res.headers['access-control-allow-origin'], undefined)
      assert.equal(res.headers['access-control-expose-headers'], undefined)
    })
  }

  it('never responds with a wildcard origin', async () => {
    const { app } = createTestApp()
    for (const origin of [TEST_ORIGIN, '*', 'http://evil.test']) {
      const res = await request(app).get('/health').set('Origin', origin)
      assert.notEqual(res.headers['access-control-allow-origin'], '*', origin)
    }
  })

  it('answers preflights from the allowed origin', async () => {
    const { app } = createTestApp()
    const res = await request(app)
      .options('/api/v1/anything')
      .set('Origin', TEST_ORIGIN)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'Content-Type')
    assert.equal(res.status, 204)
    assert.equal(res.headers['access-control-allow-origin'], TEST_ORIGIN)
    assert.match(res.headers['access-control-allow-methods'] ?? '', /\bPOST\b/)
    assert.match(res.headers['access-control-allow-headers'] ?? '', /Content-Type/)
    assert.equal(res.headers['access-control-max-age'], '600')
    assert.equal(res.headers['access-control-allow-credentials'], undefined)
  })

  it('rejects preflights from other origins with a JSON 403', async () => {
    const { app } = createTestApp()
    const res = await request(app)
      .options('/api/v1/anything')
      .set('Origin', 'http://evil.test')
      .set('Access-Control-Request-Method', 'POST')
    assert.equal(res.status, 403)
    assert.equal(res.headers['access-control-allow-origin'], undefined)
    const { error } = res.body as ErrorResponseBody
    assert.equal(error.code, 'CORS_ORIGIN_DENIED')
    assert.equal(error.requestId, res.headers['x-request-id'])
  })

  it('treats a plain OPTIONS request from another origin as an ordinary request', async () => {
    const { app } = createTestApp()
    const res = await request(app).options('/health').set('Origin', 'http://evil.test')
    assert.notEqual(res.status, 403)
    assert.equal(res.headers['access-control-allow-origin'], undefined)
  })
})
