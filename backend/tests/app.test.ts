import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import request from 'supertest'
import { createApp, JSON_BODY_LIMIT } from '../src/app.js'
import type { ErrorResponseBody } from '../src/lib/errors.js'
import { HEALTH_RESPONSE } from '../src/modules/health/router.js'
import { captureLogs, createTestApp, testConfig, UUID_PATTERN } from './helpers.js'

function errorBody(body: unknown): ErrorResponseBody['error'] {
  return (body as ErrorResponseBody).error
}

describe('GET /health', () => {
  it('keeps the pre-existing status and JSON shape', async () => {
    const { app } = createTestApp()
    const res = await request(app).get('/health')
    assert.equal(res.status, 200)
    assert.match(res.headers['content-type'] ?? '', /^application\/json/)
    assert.deepEqual(res.body, { success: true, message: 'Upliftra Network API is running.' })
    assert.deepEqual(res.body, HEALTH_RESPONSE)
  })
})

describe('request identifiers', () => {
  it('sets a UUID X-Request-Id header on every response', async () => {
    const { app } = createTestApp()
    const first = await request(app).get('/health')
    const second = await request(app).get('/health')
    assert.match(first.headers['x-request-id'] ?? '', UUID_PATTERN)
    assert.match(second.headers['x-request-id'] ?? '', UUID_PATTERN)
    assert.notEqual(first.headers['x-request-id'], second.headers['x-request-id'])
  })

  it('includes the same identifier in JSON error bodies', async () => {
    const { app } = createTestApp()
    const res = await request(app).get('/nowhere')
    assert.equal(res.status, 404)
    assert.equal(errorBody(res.body).requestId, res.headers['x-request-id'])
  })

  it('ignores client-supplied identifiers', async () => {
    const { app, logs } = createTestApp()
    const malicious = 'evil\r\nX-Injected: yes' + 'a'.repeat(500)
    const res = await request(app).get('/nowhere').set('X-Request-Id', malicious.replace(/[\r\n]/g, ' '))
    assert.match(res.headers['x-request-id'] ?? '', UUID_PATTERN)
    assert.equal(res.headers['x-injected'], undefined)
    assert.ok(!errorBody(res.body).requestId.includes('evil'))
    assert.ok(!logs.raw().includes('evil'), 'client identifier reached the logs')
  })
})

describe('security headers', () => {
  it('sends the reviewed Helmet headers and no Express identification', async () => {
    const { app } = createTestApp()
    const res = await request(app).get('/health')
    assert.equal(res.headers['x-powered-by'], undefined)
    assert.equal(res.headers['x-content-type-options'], 'nosniff')
    assert.equal(res.headers['x-frame-options'], 'SAMEORIGIN')
    assert.equal(res.headers['referrer-policy'], 'no-referrer')
    assert.equal(res.headers['content-security-policy'], "default-src 'none';frame-ancestors 'none'")
    assert.match(res.headers['strict-transport-security'] ?? '', /max-age=\d+/)
    assert.equal(res.headers['cross-origin-resource-policy'], 'same-origin')
    assert.equal(res.headers['x-dns-prefetch-control'], 'off')
  })

  it('applies the headers to error responses too', async () => {
    const { app } = createTestApp()
    const res = await request(app).get('/nowhere')
    assert.equal(res.headers['x-content-type-options'], 'nosniff')
    assert.equal(res.headers['x-powered-by'], undefined)
  })
})

describe('JSON body handling', () => {
  it('parses valid JSON bodies', async () => {
    const { app } = createTestApp()
    const res = await request(app).post('/__test/echo').send({ hello: 'world', n: 1 })
    assert.equal(res.status, 200)
    assert.deepEqual(res.body, { received: { hello: 'world', n: 1 } })
  })

  it('returns a safe 400 for malformed JSON without echoing the body', async () => {
    const { app } = createTestApp()
    const res = await request(app)
      .post('/__test/echo')
      .set('Content-Type', 'application/json')
      .send('{"broken": "dummy-leaked-value",')
    assert.equal(res.status, 400)
    assert.equal(errorBody(res.body).code, 'INVALID_JSON')
    assert.equal(errorBody(res.body).message, 'Request body is not valid JSON.')
    assert.ok(!res.text.includes('dummy-leaked-value'))
    assert.ok(!res.text.includes('<html'))
  })

  it('parses JSON array bodies', async () => {
    const { app } = createTestApp()
    const res = await request(app).post('/__test/echo').set('Content-Type', 'application/json').send('[1, "two"]')
    assert.equal(res.status, 200)
    assert.deepEqual(res.body, { received: [1, 'two'] })
  })

  it('returns 415 for an unsupported JSON charset', async () => {
    const { app } = createTestApp()
    const res = await request(app)
      .post('/__test/echo')
      .set('Content-Type', 'application/json; charset=iso-8859-1')
      .send('{"a":1}')
    assert.equal(res.status, 415)
    assert.equal(errorBody(res.body).code, 'UNSUPPORTED_MEDIA_TYPE')
    assert.equal(errorBody(res.body).message, 'Request body charset is not supported.')
  })

  it('returns 415 for an unsupported content encoding', async () => {
    const { app } = createTestApp()
    const res = await request(app)
      .post('/__test/echo')
      .set('Content-Type', 'application/json')
      .set('Content-Encoding', 'xyz')
      .send('{"a":1}')
    assert.equal(res.status, 415)
    assert.equal(errorBody(res.body).code, 'UNSUPPORTED_MEDIA_TYPE')
    assert.equal(errorBody(res.body).message, 'Request body encoding is not supported.')
  })

  it('rejects non-object JSON primitives in strict mode', async () => {
    const { app } = createTestApp()
    const res = await request(app).post('/__test/echo').set('Content-Type', 'application/json').send('"just a string"')
    assert.equal(res.status, 400)
    assert.equal(errorBody(res.body).code, 'INVALID_JSON')
  })

  it(`returns 413 for bodies over ${JSON_BODY_LIMIT}`, async () => {
    const { app } = createTestApp()
    const oversized = JSON.stringify({ padding: 'x'.repeat(33 * 1024) })
    const res = await request(app).post('/__test/echo').set('Content-Type', 'application/json').send(oversized)
    assert.equal(res.status, 413)
    assert.equal(errorBody(res.body).code, 'PAYLOAD_TOO_LARGE')
    assert.match(errorBody(res.body).requestId, UUID_PATTERN)
  })

  it('returns 415 when a JSON endpoint receives another content type', async () => {
    const { app } = createTestApp()
    const res = await request(app).post('/__test/echo').set('Content-Type', 'text/plain').send('hello=world')
    assert.equal(res.status, 415)
    assert.equal(errorBody(res.body).code, 'UNSUPPORTED_MEDIA_TYPE')
  })

  it('does not parse URL-encoded bodies', async () => {
    const { app } = createTestApp()
    const res = await request(app)
      .post('/__test/echo')
      .set('Content-Type', 'application/x-www-form-urlencoded')
      .send('a=1&b=2')
    assert.equal(res.status, 415)
  })
})

describe('response precedence on unknown API paths', () => {
  it('applies 413, then 400, then 415, then 404', async () => {
    const { app } = createTestApp()
    const oversized = await request(app)
      .post('/api/v1/unknown')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ padding: 'x'.repeat(33 * 1024) }))
    assert.equal(oversized.status, 413)

    const malformed = await request(app).post('/api/v1/unknown').set('Content-Type', 'application/json').send('{')
    assert.equal(malformed.status, 400)

    const wrongType = await request(app).post('/api/v1/unknown').set('Content-Type', 'text/plain').send('x')
    assert.equal(wrongType.status, 415)

    const valid = await request(app).post('/api/v1/unknown').send({ ok: true })
    assert.equal(valid.status, 404)
  })
})

describe('test-route isolation', () => {
  it('does not mount test-only routes when the factory is used normally', async () => {
    const { app } = createTestApp()
    const plain = createApp({ config: testConfig(), logger: captureLogs().logger })
    assert.equal((await request(app).post('/__test/echo').send({})).status, 200)
    for (const [method, path] of [
      ['post', '/__test/echo'],
      ['get', '/__test/items/1'],
      ['get', '/__test/error-sync'],
      ['get', '/__test/slow'],
    ] as const) {
      const res = await request(plain)[method](path).send(method === 'post' ? {} : undefined)
      assert.equal(res.status, 404, `${method.toUpperCase()} ${path}`)
      assert.equal(errorBody(res.body).code, 'NOT_FOUND')
    }
  })
})

describe('error responses', () => {
  it('returns JSON 404 for unknown routes', async () => {
    const { app } = createTestApp()
    const res = await request(app).get('/definitely/not/here')
    assert.equal(res.status, 404)
    assert.match(res.headers['content-type'] ?? '', /^application\/json/)
    assert.deepEqual(Object.keys(res.body), ['error'])
    assert.equal(errorBody(res.body).code, 'NOT_FOUND')
    assert.equal(errorBody(res.body).message, 'The requested resource was not found.')
  })

  it('returns JSON 404 for unknown versioned API routes', async () => {
    const { app } = createTestApp()
    for (const path of ['/api/v1', '/api/v1/', '/api/v1/auth/login', '/api/v2/anything']) {
      const res = await request(app).get(path)
      assert.equal(res.status, 404, path)
      assert.equal(errorBody(res.body).code, 'NOT_FOUND', path)
    }
  })

  it('exposes expected application errors with their code and details', async () => {
    const { app } = createTestApp()
    const res = await request(app).get('/__test/error-app')
    assert.equal(res.status, 422)
    assert.deepEqual(res.body, {
      error: {
        code: 'EXPECTED_FAILURE',
        message: 'Expected failure for tests.',
        requestId: res.headers['x-request-id'],
        details: [{ path: 'field', message: 'is required' }],
      },
    })
  })

  for (const [name, path, secret] of [
    ['synchronous exceptions', '/__test/error-sync', 'secret-sync-message'],
    ['asynchronous rejections', '/__test/error-async', 'secret-async-message'],
  ] as const) {
    it(`hides internal details for ${name}`, async () => {
      const { app, logs } = createTestApp()
      const res = await request(app).get(path)
      assert.equal(res.status, 500)
      assert.deepEqual(res.body, {
        error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.', requestId: res.headers['x-request-id'] },
      })
      assert.ok(!res.text.includes(secret), 'raw error message leaked')
      assert.ok(!/\bat\s.+\.(ts|js)/.test(res.text), 'stack trace leaked')
      assert.ok(!res.text.includes('\\') && !res.text.includes('/src/'), 'file path leaked')

      const line = logs.lines().find((entry) => entry['msg'] === 'unhandled error')
      assert.ok(line, 'server log entry missing')
      assert.ok(!logs.raw().includes(secret), 'raw error message reached the server log')
      const err = line['err'] as Record<string, unknown>
      assert.equal(err['kind'], 'unexpected')
      assert.equal(err['errorClass'], 'Error')
      assert.match(String(err['location']), /^tests\/helpers\.ts:\d+:\d+$/)
      assert.equal(line['status'], 500)
      assert.equal(line['requestId'], res.headers['x-request-id'])
    })
  }

  it('hands errors after headers were sent back to Express without a JSON body', async () => {
    const { app, logs } = createTestApp()
    await assert.rejects(request(app).get('/__test/headers-sent'))
    const line = logs.lines().find((entry) => entry['msg'] === 'error after response headers were sent')
    assert.ok(line, 'headersSent path was not logged')
    assert.ok(!logs.raw().includes('secret-after-headers'), 'raw error message reached the server log')
    assert.equal((line['err'] as Record<string, unknown>)['kind'], 'unexpected')
  })

  it('rejects undecodable route parameters with a generic 400 instead of HTML', async () => {
    const { app } = createTestApp()
    const ok = await request(app).get('/__test/items/abc')
    assert.deepEqual(ok.body, { id: 'abc' })
    const res = await request(app).get('/__test/items/%E0%A4%A')
    assert.equal(res.status, 400)
    assert.equal(errorBody(res.body).code, 'BAD_REQUEST')
    assert.equal(errorBody(res.body).message, 'The request could not be processed.')
    assert.ok(!res.text.includes('%E0'), 'raw parameter echoed')
    assert.ok(!res.text.includes('<html'))
  })
})
