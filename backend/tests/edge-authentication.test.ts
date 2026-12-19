import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import request from 'supertest'
import { EDGE_KEY_HEADER, type EdgeConfig } from '../src/config/edge.js'
import {
  EDGE_AUTHENTICATION_REQUIRED_CODE,
  EDGE_CLIENT_UNRESOLVED_CODE,
  EDGE_PROTECTED_PREFIX,
  edgeAuthentication,
  normalizeIp,
  readEdgeKey,
  resolveForwardedClientIp,
} from '../src/middleware/edgeAuthentication.js'
import { clientKey } from '../src/auth/rateLimit.js'
import { clientIp } from '../src/auth/request.js'
import { HEALTH_RESPONSE } from '../src/modules/health/router.js'
import { TEST_EDGE_SECRET, TEST_EDGE_SECRET_PREVIOUS } from './edge-config.test.js'
import { createTestApp } from './helpers.js'

const ENFORCE: EdgeConfig = { mode: 'enforce', secrets: [TEST_EDGE_SECRET] }
const ROTATING: EdgeConfig = { mode: 'enforce', secrets: [TEST_EDGE_SECRET, TEST_EDGE_SECRET_PREVIOUS] }
const OBSERVE: EdgeConfig = { mode: 'observe', secrets: [TEST_EDGE_SECRET] }
const IDENTITY = '/api/v1/__test/identity'
const WRONG = TEST_EDGE_SECRET.slice(0, -1) + (TEST_EDGE_SECRET.endsWith('3') ? '4' : '3')

describe('edge authentication: construction', () => {
  it('protects /api and refuses to be built without a secret or in off mode', () => {
    assert.equal(EDGE_PROTECTED_PREFIX, '/api')
    assert.throws(() => edgeAuthentication({ mode: 'off', secrets: [] }), RangeError)
    assert.throws(() => edgeAuthentication({ mode: 'enforce', secrets: [] }), RangeError)
  })
})

describe('edge authentication: enforce', () => {
  it('refuses a missing, duplicate, malformed or wrong key with 403, no-store and the standard envelope', async () => {
    const { app, logs } = createTestApp({}, { edge: ENFORCE })
    const cases: Array<[string, (r: request.Test) => request.Test, string]> = [
      ['missing', (r) => r, 'missing'],
      ['empty', (r) => r.set(EDGE_KEY_HEADER, ''), 'missing'],
      ['duplicate', (r) => r.set({ [EDGE_KEY_HEADER]: [TEST_EDGE_SECRET, TEST_EDGE_SECRET] }), 'duplicate'],
      ['comma-joined', (r) => r.set(EDGE_KEY_HEADER, `${TEST_EDGE_SECRET}, ${TEST_EDGE_SECRET}`), 'duplicate'],
      ['too long', (r) => r.set(EDGE_KEY_HEADER, 'a'.repeat(257)), 'malformed'],
      ['with space', (r) => r.set(EDGE_KEY_HEADER, `${TEST_EDGE_SECRET.slice(0, 10)} ${TEST_EDGE_SECRET.slice(10)}`), 'malformed'],
      ['placeholder', (r) => r.set(EDGE_KEY_HEADER, '$EDGE_SHARED_SECRET'), 'mismatch'],
      ['wrong', (r) => r.set(EDGE_KEY_HEADER, WRONG), 'mismatch'],
      ['prefix only', (r) => r.set(EDGE_KEY_HEADER, TEST_EDGE_SECRET.slice(0, 40)), 'mismatch'],
      ['upper-cased', (r) => r.set(EDGE_KEY_HEADER, TEST_EDGE_SECRET.toUpperCase()), 'mismatch'],
    ]
    for (const [label, prepare, outcome] of cases) {
      const res = await prepare(request(app).get(IDENTITY))
      assert.equal(res.status, 403, label)
      assert.equal(res.headers['cache-control'], 'no-store', label)
      assert.equal(res.body.error.code, EDGE_AUTHENTICATION_REQUIRED_CODE, label)
      assert.equal(res.body.error.message, 'This request must come from the application edge.', label)
      assert.ok(typeof res.body.error.requestId === 'string', label)
      const line = logs.lines().filter((l) => l['operation'] === 'edge.auth').at(-1)!
      assert.equal(line['outcome'], outcome, label)
      assert.equal(line['mode'], 'enforce', label)
    }
    const raw = logs.raw()
    assert.ok(!raw.includes(TEST_EDGE_SECRET) && !raw.includes(WRONG) && !raw.includes(TEST_EDGE_SECRET.slice(0, 40)), 'no key value in any log line')
  })

  it('admits the current and the previous secret, and sets the trusted identity from the forwarded address', async () => {
    const { app } = createTestApp({}, { edge: ROTATING })
    for (const secret of [TEST_EDGE_SECRET, TEST_EDGE_SECRET_PREVIOUS]) {
      const res = await request(app).get(IDENTITY).set(EDGE_KEY_HEADER, secret).set('X-Forwarded-For', '203.0.113.9, 10.0.0.1')
      assert.equal(res.status, 200)
      assert.deepEqual(res.body, { key: '203.0.113.9', ip: '203.0.113.9', edge: { authenticated: true, outcome: 'authenticated', clientIp: '203.0.113.9' } })
    }
  })

  it('ignores TRUST_PROXY for the identity once authenticated and never reads the socket address instead', async () => {
    // trust proxy 1 would make req.ip the last forwarded entry; the edge identity is the first entry.
    const { app } = createTestApp({ trustProxy: 1 }, { edge: ENFORCE })
    const res = await request(app).get(IDENTITY).set(EDGE_KEY_HEADER, TEST_EDGE_SECRET).set('X-Forwarded-For', '198.51.100.7, 192.0.2.1')
    assert.equal(res.status, 200)
    assert.equal(res.body.key, '198.51.100.7')
    assert.equal(res.body.ip, '198.51.100.7')
  })

  it('refuses a validated request without a resolvable address in enforce, never pooling it under a shared key', async () => {
    const { app, logs } = createTestApp({}, { edge: ENFORCE })
    const cases = [undefined, 'not-an-ip', 'unknown, 203.0.113.9', '', '203.0.113.9:443']
    for (const forwarded of cases) {
      let req = request(app).get(IDENTITY).set(EDGE_KEY_HEADER, TEST_EDGE_SECRET)
      if (forwarded !== undefined) req = req.set('X-Forwarded-For', forwarded)
      const res = await req
      assert.equal(res.status, 403, String(forwarded))
      assert.equal(res.body.error.code, EDGE_CLIENT_UNRESOLVED_CODE, String(forwarded))
      assert.equal(res.body.error.message, 'The application edge did not identify this request.', String(forwarded))
      assert.equal(res.headers['cache-control'], 'no-store', String(forwarded))
      assert.ok(typeof res.body.error.requestId === 'string', String(forwarded))
    }
    const warnings = logs.lines().filter((l) => l['operation'] === 'edge.auth')
    assert.equal(warnings.length, cases.length, 'one line per refused request')
    for (const line of warnings) {
      assert.equal(line['outcome'], 'unresolved')
      assert.equal(line['forwardedResolved'], false)
      assert.equal(line['mode'], 'enforce')
    }
    assert.ok(!logs.raw().includes('203.0.113.9') && !logs.raw().includes(TEST_EDGE_SECRET), 'neither the header value nor the key is logged')
    // A resolvable address is served and produces no edge.auth line at all.
    const ok = await request(app).get(IDENTITY).set(EDGE_KEY_HEADER, TEST_EDGE_SECRET).set('X-Forwarded-For', '203.0.113.9')
    assert.equal(ok.status, 200)
    assert.equal(ok.body.key, '203.0.113.9')
    assert.equal(logs.lines().filter((l) => l['operation'] === 'edge.auth').length, cases.length)
  })

  it('refuses an unresolved request before the body is parsed and before any limiter', async () => {
    const { app } = createTestApp({}, { edge: ENFORCE })
    const res = await request(app).post(IDENTITY).set('Content-Type', 'application/json').set(EDGE_KEY_HEADER, TEST_EDGE_SECRET).send('{not json')
    assert.equal(res.status, 403)
    assert.equal(res.body.error.code, EDGE_CLIENT_UNRESOLVED_CODE)
  })

  it('refuses before the body is parsed: an invalid JSON body with a wrong key is 403, not 400', async () => {
    const { app } = createTestApp({}, { edge: ENFORCE })
    const refused = await request(app).post(IDENTITY).set('Content-Type', 'application/json').set(EDGE_KEY_HEADER, WRONG).send('{not json')
    assert.equal(refused.status, 403)
    const parsed = await request(app)
      .post(IDENTITY)
      .set('Content-Type', 'application/json')
      .set(EDGE_KEY_HEADER, TEST_EDGE_SECRET)
      .set('X-Forwarded-For', '203.0.113.9')
      .send('{not json')
    assert.equal(parsed.status, 400, 'with the key and an identity the parser runs as before')
    assert.equal(parsed.body.error.code, 'INVALID_JSON')
  })

  it('leaves /health and /ready outside the boundary', async () => {
    const { app } = createTestApp({}, { edge: ENFORCE })
    const health = await request(app).get('/health')
    assert.equal(health.status, 200)
    assert.deepEqual(health.body, HEALTH_RESPONSE)
    const ready = await request(app).get('/ready')
    assert.equal(ready.status, 503, 'no database attached in this test; the probe itself answered, not the edge check')
    assert.equal(ready.body.error.code, 'NOT_READY')
  })

  it('answers an unknown /api path with 403 before 404, so the direct path reveals nothing about routes', async () => {
    const { app } = createTestApp({}, { edge: ENFORCE })
    const res = await request(app).get('/api/v1/does-not-exist')
    assert.equal(res.status, 403)
    const withKey = await request(app).get('/api/v1/does-not-exist').set(EDGE_KEY_HEADER, TEST_EDGE_SECRET).set('X-Forwarded-For', '203.0.113.9')
    assert.equal(withKey.status, 404)
  })

  it('keeps CORS and the X-Request-Id on refusals and preserves the allowed-origin preflight', async () => {
    const { app } = createTestApp({}, { edge: ENFORCE })
    const refused = await request(app).get(IDENTITY).set('Origin', 'http://localhost:5173')
    assert.equal(refused.status, 403)
    assert.equal(refused.headers['access-control-allow-origin'], 'http://localhost:5173')
    assert.ok(refused.headers['x-request-id'])
    const preflight = await request(app)
      .options(IDENTITY)
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'POST')
      .set(EDGE_KEY_HEADER, TEST_EDGE_SECRET)
    assert.equal(preflight.status, 204, 'the edge sets the header on every method, preflights included')
  })
})

describe('edge authentication: observe', () => {
  it('logs the outcome, serves the request and keeps the un-authenticated identity', async () => {
    const { app, logs } = createTestApp({}, { edge: OBSERVE })
    const res = await request(app).get(IDENTITY).set(EDGE_KEY_HEADER, WRONG).set('X-Forwarded-For', '203.0.113.9')
    assert.equal(res.status, 200)
    assert.equal(res.body.edge.authenticated, false)
    assert.equal(res.body.edge.outcome, 'mismatch')
    assert.notEqual(res.body.key, '203.0.113.9', 'the forwarded address is not trusted without the key')
    assert.equal(res.body.ip, res.body.key, 'audit address and limiter key agree')
    const line = logs.lines().find((l) => l['operation'] === 'edge.auth')!
    assert.equal(line['mode'], 'observe')
    assert.equal(line['outcome'], 'mismatch')
    assert.match(String(line['msg']), /would be refused/)
  })

  it('serves a validated request without a resolvable address with the un-authenticated identity and logs it', async () => {
    const { app, logs } = createTestApp({}, { edge: OBSERVE })
    const res = await request(app).get(IDENTITY).set(EDGE_KEY_HEADER, TEST_EDGE_SECRET).set('X-Forwarded-For', 'unknown')
    assert.equal(res.status, 200)
    assert.deepEqual(res.body.edge, { authenticated: false, outcome: 'unresolved', clientIp: null })
    assert.equal(res.body.ip, res.body.key, 'audit address and limiter key agree')
    assert.notEqual(res.body.key, 'edge-unresolved')
    assert.notEqual(res.body.key, 'unknown', 'the socket address is used, never a pooled key')
    const line = logs.lines().find((l) => l['operation'] === 'edge.auth')!
    assert.equal(line['outcome'], 'unresolved')
    assert.equal(line['forwardedResolved'], false)
    assert.equal(line['mode'], 'observe')
    assert.match(String(line['msg']), /would be refused when enforced/)
  })

  it('uses the forwarded address once the key validates', async () => {
    const { app, logs } = createTestApp({}, { edge: OBSERVE })
    const res = await request(app).get(IDENTITY).set(EDGE_KEY_HEADER, TEST_EDGE_SECRET).set('X-Forwarded-For', '2001:DB8:0:0:0:0:0:1')
    assert.equal(res.status, 200)
    assert.equal(res.body.key, '2001:db8::1')
    assert.equal(res.body.ip, '2001:db8::1')
    assert.equal(logs.lines().filter((l) => l['operation'] === 'edge.auth').length, 0, 'success is not logged as a warning')
  })
})

describe('edge authentication: off', () => {
  it('mounts nothing: the identity is req.ip and no edge state exists', async () => {
    const { app } = createTestApp()
    const res = await request(app).get(IDENTITY).set('X-Forwarded-For', '203.0.113.9')
    assert.equal(res.status, 200)
    assert.equal(res.body.edge, null)
    assert.notEqual(res.body.key, '203.0.113.9')
  })
})

describe('forwarded address parsing', () => {
  it('reads the first entry and normalises it', () => {
    assert.equal(resolveForwardedClientIp('203.0.113.9'), '203.0.113.9')
    assert.equal(resolveForwardedClientIp(' 203.0.113.9 , 10.0.0.1'), '203.0.113.9')
    assert.equal(resolveForwardedClientIp(['198.51.100.7', '10.0.0.1']), '198.51.100.7')
    assert.equal(resolveForwardedClientIp('2001:DB8::0001, 10.0.0.1'), '2001:db8::1')
    assert.equal(resolveForwardedClientIp('::FFFF:203.0.113.9'), '203.0.113.9')
    assert.equal(resolveForwardedClientIp('fe80::1%eth0'), 'fe80::1')
    for (const bad of [undefined, '', 'unknown', '203.0.113', '203.0.113.9:443', '[2001:db8::1]', 'x'.repeat(1025), 'a, 203.0.113.9']) {
      assert.equal(resolveForwardedClientIp(bad), null, String(bad))
    }
  })

  it('normalises IPv6 to its compressed lower-case form and IPv4 unchanged', () => {
    assert.equal(normalizeIp('203.0.113.9'), '203.0.113.9')
    assert.equal(normalizeIp('2001:0db8:0000:0000:0000:0000:0000:0001'), '2001:db8::1')
    assert.equal(normalizeIp('2001:DB8::1'), '2001:db8::1')
    assert.equal(normalizeIp('::1'), '::1')
    assert.equal(normalizeIp('::ffff:10.0.0.1'), '10.0.0.1')
    assert.equal(normalizeIp('example.test'), null)
  })

  it('classifies the header without comparing it', () => {
    assert.deepEqual(readEdgeKey({}), { outcome: 'missing' })
    assert.deepEqual(readEdgeKey({ [EDGE_KEY_HEADER]: '' }), { outcome: 'missing' })
    assert.deepEqual(readEdgeKey({ [EDGE_KEY_HEADER]: ['a', 'b'] }), { outcome: 'duplicate' })
    assert.deepEqual(readEdgeKey({ [EDGE_KEY_HEADER]: 'a,b' }), { outcome: 'duplicate' })
    assert.deepEqual(readEdgeKey({ [EDGE_KEY_HEADER]: 'a b' }), { outcome: 'malformed' })
    assert.deepEqual(readEdgeKey({ [EDGE_KEY_HEADER]: 'x'.repeat(257) }), { outcome: 'malformed' })
    assert.deepEqual(readEdgeKey({ [EDGE_KEY_HEADER]: TEST_EDGE_SECRET }), { value: TEST_EDGE_SECRET })
  })
})

describe('shared identity helpers', () => {
  it('agree with each other for every edge state', () => {
    const authenticated = { ip: '10.0.0.1', res: { locals: { edge: { authenticated: true as const, outcome: 'authenticated' as const, clientIp: '203.0.113.9' } } } }
    assert.equal(clientIp(authenticated), '203.0.113.9')
    assert.equal(clientKey(authenticated), '203.0.113.9')
    const unresolved = { ip: '10.0.0.1', res: { locals: { edge: { authenticated: false as const, outcome: 'unresolved' as const, clientIp: null } } } }
    assert.equal(clientIp(unresolved), '10.0.0.1')
    assert.equal(clientKey(unresolved), '10.0.0.1')
    const observed = { ip: '10.0.0.1', res: { locals: { edge: { authenticated: false as const, outcome: 'mismatch' as const, clientIp: null } } } }
    assert.equal(clientIp(observed), '10.0.0.1')
    assert.equal(clientKey(observed), '10.0.0.1')
    assert.equal(clientIp({ ip: '10.0.0.1' }), '10.0.0.1')
    assert.equal(clientKey({ ip: '10.0.0.1' }), '10.0.0.1')
    assert.equal(clientIp({ ip: undefined }), null)
    assert.equal(clientKey({ ip: undefined }), 'unknown')
  })
})
