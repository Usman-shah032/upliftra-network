import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import request from 'supertest'
import { createTestApp } from './helpers.js'

const DUMMY = {
  queryToken: 'dummy-query-token-111',
  authorization: 'Bearer dummy-auth-token-222',
  cookie: 'session=dummy-cookie-333',
  apiKey: 'dummy-api-key-444',
  password: 'dummy-password-555',
  bodyToken: 'dummy-body-token-666',
  brokenBody: 'dummy-broken-body-777',
} as const

function completion(lines: Record<string, unknown>[]) {
  return lines.find((entry) => entry['msg'] === 'request completed' || entry['msg'] === 'request failed')
}

describe('structured request logging', () => {
  it('writes one completion line per request, correlated by request id', async () => {
    const { app, logs } = createTestApp()
    const res = await request(app).get('/health?x=1')
    const lines = logs.lines()
    const completions = lines.filter((l) => l['msg'] === 'request completed')
    assert.equal(completions.length, 1)
    const line = completions[0]!
    assert.equal(line['requestId'], res.headers['x-request-id'])
    assert.equal(line['method'], 'GET')
    assert.equal(line['path'], '/health')
    assert.equal(line['matched'], true)
    assert.equal(line['req'], undefined, 'raw request object must not be logged')
    assert.deepEqual(line['res'], { statusCode: 200 })
    assert.equal(typeof line['responseTime'], 'number')
    assert.equal(line['level'], 30)
    assert.equal(typeof line['time'], 'string')
  })

  it('uses warn for client errors and error for server errors', async () => {
    const { app, logs } = createTestApp()
    await request(app).get('/nowhere')
    await request(app).get('/__test/error-sync')
    const levels = logs
      .lines()
      .filter((l) => l['msg'] === 'request completed' || l['msg'] === 'request failed')
      .map((l) => l['level'])
    assert.deepEqual(levels, [40, 50])
  })

  it('never logs query values, credentials headers or request bodies', async () => {
    const { app, logs } = createTestApp()
    await request(app)
      .get(`/health?token=${DUMMY.queryToken}`)
      .set('Authorization', DUMMY.authorization)
      .set('Cookie', DUMMY.cookie)
      .set('X-Api-Key', DUMMY.apiKey)
    await request(app)
      .post('/__test/echo')
      .set('Authorization', DUMMY.authorization)
      .send({ password: DUMMY.password, token: DUMMY.bodyToken })

    const raw = logs.raw()
    for (const value of Object.values(DUMMY)) {
      assert.ok(!raw.includes(value), `sensitive value reached the log: ${value}`)
    }
    assert.ok(!raw.includes('token='), 'query string reached the log')
    assert.ok(!raw.includes('"headers"'), 'headers object reached the log')
    assert.ok(completion(logs.lines()), 'completion line missing')
  })

  it('does not leak the body when JSON parsing fails', async () => {
    const { app, logs } = createTestApp()
    const res = await request(app)
      .post('/__test/echo')
      .set('Content-Type', 'application/json')
      .send(`{"secret": "${DUMMY.brokenBody}"`)
    assert.equal(res.status, 400)
    const raw = logs.raw()
    assert.ok(!raw.includes(DUMMY.brokenBody), 'parser error message leaked the body')
    const rejected = logs.lines().find((l) => l['msg'] === 'request body rejected')
    assert.ok(rejected)
    assert.deepEqual(rejected['err'], { kind: 'parser', code: 'entity.parse.failed', status: 400 })
    assert.equal(rejected['requestId'], res.headers['x-request-id'])
  })

  it('logs route templates for matched requests, never parameter values', async () => {
    const { app, logs } = createTestApp()
    await request(app).get('/__test/items/dummy-path-secret-888')
    const line = completion(logs.lines())
    assert.ok(line)
    assert.equal(line['path'], '/__test/items/:id')
    assert.equal(line['matched'], true)
    assert.ok(!logs.raw().includes('dummy-path-secret-888'), 'route parameter reached the log')
  })

  it('logs a fixed label for unmatched paths, including sensitive and encoded segments', async () => {
    const { app, logs } = createTestApp()
    const paths = [
      '/dummy-unmatched-session-token-999',
      '/reset-password/dummy-path-token-888/extra',
      '/%64ummy-encoded-token-777/%2e%2e/x',
      '/api/v1/auth/login?token=dummy-unmatched-query-666',
    ]
    for (const path of paths) await request(app).get(path)
    const requests = logs
      .lines()
      .filter((l) => l['msg'] === 'request completed')
      .map((l) => ({ method: l['method'], path: l['path'], matched: l['matched'] }))
    assert.deepEqual(
      requests,
      paths.map(() => ({ method: 'GET', path: '[unmatched]', matched: false })),
    )
    const raw = logs.raw()
    for (const value of ['dummy-unmatched', 'dummy-path-token-888', 'ummy-encoded', '%64', 'reset-password', 'auth/login', 'token=']) {
      assert.ok(!raw.includes(value), `unmatched path content reached the log: ${value}`)
    }
  })

  it('logs only allowlisted diagnostics for unexpected errors with sensitive messages and causes', async () => {
    const { app, logs } = createTestApp()
    const res = await request(app).get('/__test/error-nested')
    assert.equal(res.status, 500)
    const sensitive = [
      'dummy-password-123',
      'dummy-session-token-456',
      'dummy-verification-token-321',
      'postgres://',
      'dummy-db-user',
      'dummy-db-pass',
      'db.example.test',
    ]
    for (const value of sensitive) {
      assert.ok(!res.text.includes(value), `response leaked ${value}`)
      assert.ok(!logs.raw().includes(value), `server log leaked ${value}`)
    }

    const line = logs.lines().find((l) => l['msg'] === 'unhandled error')
    assert.ok(line, 'server-side error line missing')
    assert.equal(line['requestId'], res.headers['x-request-id'])
    assert.equal(line['status'], 500)
    const err = line['err'] as Record<string, unknown>
    assert.equal(err['kind'], 'unexpected')
    assert.equal(err['errorClass'], 'Error')
    assert.equal(err['causeDepth'], 2)
    assert.match(String(err['location']), /^tests\/helpers\.ts:\d+:\d+$/)
    assert.deepEqual(Object.keys(err).sort(), ['causeDepth', 'errorClass', 'kind', 'location'])
    const done = completion(logs.lines())
    assert.ok(done)
    assert.deepEqual(done['res'], { statusCode: 500 })
    assert.equal(done['requestId'], res.headers['x-request-id'])
  })

  it('ignores uncontrolled name, code and stack properties on thrown errors', async () => {
    const { app, logs } = createTestApp()
    const res = await request(app).get('/__test/error-uncontrolled')
    assert.equal(res.status, 500)
    const raw = logs.raw()
    for (const value of [
      'dummy-message-secret-aaa',
      'DummyNameSecret-bbb',
      'DUMMY_CODE_SECRET_CCC',
      'dummy-stack-secret-ddd',
      'dummy-frame-secret-eee',
      'Forged',
    ]) {
      assert.ok(!res.text.includes(value), `response leaked ${value}`)
      assert.ok(!raw.includes(value), `server log leaked ${value}`)
    }
    const err = logs.lines().find((l) => l['msg'] === 'unhandled error')?.['err'] as Record<string, unknown>
    assert.deepEqual(err, { kind: 'unexpected', errorClass: 'Error' })
  })

  it('logs only the value type for non-Error thrown values', async () => {
    const { app, logs } = createTestApp()
    const text = await request(app).get('/__test/throw-string')
    const object = await request(app).get('/__test/throw-object')
    assert.equal(text.status, 500)
    assert.equal(object.status, 500)
    const raw = logs.raw()
    for (const value of ['dummy-thrown-string-secret-fff', 'dummy-thrown-object-secret-ggg', 'dummy-object-message-hhh']) {
      assert.ok(!text.text.includes(value) && !object.text.includes(value), `response leaked ${value}`)
      assert.ok(!raw.includes(value), `server log leaked ${value}`)
    }
    const errs = logs
      .lines()
      .filter((l) => l['msg'] === 'unhandled error')
      .map((l) => l['err'])
    assert.deepEqual(errs, [
      { kind: 'nonError', valueType: 'string' },
      { kind: 'nonError', valueType: 'object' },
    ])
  })

  it('logs client and parser rejections by category only', async () => {
    const { app, logs } = createTestApp()
    await request(app).get('/__test/items/%E0%A4%A')
    await request(app).get('/definitely-missing')
    const errs = logs
      .lines()
      .filter((l) => l['msg'] === 'request rejected')
      .map((l) => l['err'] as Record<string, unknown>)
    assert.equal(errs.length, 2)
    assert.equal(errs[0]!['kind'], 'client')
    assert.equal(errs[0]!['status'], 400)
    assert.ok(!('message' in errs[0]!) && !('stack' in errs[0]!))
    assert.deepEqual(errs[1], { kind: 'app', code: 'NOT_FOUND', status: 404, ...(errs[1]!['location'] ? { location: errs[1]!['location'] } : {}) })
    assert.ok(!logs.raw().includes('%E0'), 'undecodable parameter reached the log')
  })

  it('redacts credential headers even if a request object is logged directly', () => {
    const { app, logs } = createTestApp()
    void app
    logs.logger.info(
      { req: { headers: { authorization: DUMMY.authorization, cookie: DUMMY.cookie, 'x-api-key': DUMMY.apiKey } } },
      'manual',
    )
    const raw = logs.raw()
    assert.ok(!raw.includes(DUMMY.authorization))
    assert.ok(!raw.includes(DUMMY.cookie))
    assert.ok(!raw.includes(DUMMY.apiKey))
    assert.ok(raw.includes('[Redacted]'))
  })
})
