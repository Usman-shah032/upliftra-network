import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import request from 'supertest'
import { createDatabaseProbe } from '../src/db/pool.js'
import { AppError, type ErrorResponseBody } from '../src/lib/errors.js'
import { captureLogs, createFakePool, createTestApp, healthyReadinessRows, readinessRowsWithoutTable } from './helpers.js'

const NOT_READY = (requestId: string) => ({ error: { code: 'NOT_READY', message: 'The service is not ready.', requestId } })

describe('GET /ready', () => {
  it('returns the documented ready contract when the database check succeeds', async () => {
    const { app } = createTestApp({}, { database: { ping: async () => undefined } })
    const res = await request(app).get('/ready')
    assert.equal(res.status, 200)
    assert.deepEqual(res.body, { status: 'ready', checks: { database: 'ok' } })
    assert.equal(res.headers['cache-control'], 'no-store')
    assert.match(res.headers['content-type'] ?? '', /^application\/json/)
    assert.ok(res.headers['x-request-id'])
  })

  it('returns the documented 503 contract without database details when the check fails', async () => {
    const dbError = Object.assign(new Error('password authentication failed for user "dummy-ready-user" at dummy-ready-host'), {
      code: '28P01',
      detail: 'dummy-ready-detail',
      hint: 'dummy-ready-hint',
      query: 'SELECT dummy_ready_secret',
      parameters: ['dummy-ready-param'],
    })
    const database = {
      ping: async () => {
        throw new AppError('DATABASE_UNAVAILABLE', 503, 'The database is not available (query).', { cause: dbError })
      },
    }
    const { app, logs } = createTestApp({}, { database })
    const res = await request(app).get('/ready')
    assert.equal(res.status, 503)
    assert.deepEqual(res.body, NOT_READY(res.headers['x-request-id']!))
    assert.equal(res.headers['cache-control'], 'no-store')
    for (const value of ['dummy-ready', 'dummy_ready', '28P01', 'authentication failed']) {
      assert.ok(!res.text.includes(value), `response leaked ${value}`)
    }
    const raw = logs.raw()
    for (const value of ['dummy-ready', 'dummy_ready', 'authentication failed', 'SELECT']) {
      assert.ok(!raw.includes(value), `log leaked ${value}`)
    }
    const line = logs.lines().find((l) => l['msg'] === 'readiness check failed')
    assert.ok(line)
    assert.equal(line['operation'], 'readiness')
    assert.equal(line['requestId'], res.headers['x-request-id'])
    const err = line['err'] as Record<string, unknown>
    assert.equal(err['kind'], 'database')
    assert.equal(err['code'], '28P01')
    assert.ok(!('message' in err) && !('stack' in err) && !('detail' in err))
  })

  it('returns 503 when no database dependency is attached', async () => {
    const { app, logs } = createTestApp()
    const res = await request(app).get('/ready')
    assert.equal(res.status, 503)
    assert.deepEqual(res.body, NOT_READY(res.headers['x-request-id']!))
    assert.ok(logs.lines().some((l) => l['msg'] === 'readiness requested without a database dependency'))
  })

  it('returns 503 within the readiness deadline when the database hangs', async () => {
    const fake = createFakePool({ queryDelayMs: 2_000 })
    const probe = createDatabaseProbe(fake.pool, captureLogs().logger, { readinessMs: 80, closeMs: 80 })
    const { app, logs } = createTestApp({}, { database: probe })
    const started = Date.now()
    const res = await request(app).get('/ready')
    assert.equal(res.status, 503)
    assert.ok(Date.now() - started < 1_000, 'response must not wait for the hanging query')
    assert.deepEqual(res.body, NOT_READY(res.headers['x-request-id']!))
    const err = logs.lines().find((l) => l['msg'] === 'readiness check failed')?.['err'] as Record<string, unknown>
    assert.equal(err['kind'], 'app')
    assert.equal(err['code'], 'DATABASE_UNAVAILABLE')
  })

  it('returns 503 when the database answers but a required table is missing, naming only the table', async () => {
    const fake = createFakePool({ readinessRows: readinessRowsWithoutTable('profile_pictures') })
    const probe = createDatabaseProbe(fake.pool, captureLogs().logger, { readinessMs: 500, closeMs: 80 })
    const { app, logs } = createTestApp({}, { database: probe })
    const res = await request(app).get('/ready')
    assert.equal(res.status, 503)
    assert.deepEqual(res.body, NOT_READY(res.headers['x-request-id']!))
    assert.ok(!res.text.includes('profile_pictures'), 'the response never says what is missing')
    const err = logs.lines().find((l) => l['msg'] === 'readiness check failed')?.['err'] as Record<string, unknown>
    assert.equal(err['kind'], 'unexpected')
    assert.ok(!('message' in err))
    assert.deepEqual(fake.clients[0]!.releases, [undefined])
  })

  it('returns 503 when a privilege is missing, with the same generic body', async () => {
    const fake = createFakePool({ readinessRows: healthyReadinessRows().map((r) => (r.name === 'accounts' && r.column_name === 'status' ? { ...r, granted: false } : r)) })
    const probe = createDatabaseProbe(fake.pool, captureLogs().logger, { readinessMs: 500, closeMs: 80 })
    const { app } = createTestApp({}, { database: probe })
    const res = await request(app).get('/ready')
    assert.equal(res.status, 503)
    assert.deepEqual(res.body, NOT_READY(res.headers['x-request-id']!))
    assert.ok(!res.text.includes('accounts') && !res.text.includes('UPDATE'))
  })

  it('returns 200 only when every required table is present and granted', async () => {
    const fake = createFakePool({ readinessRows: healthyReadinessRows() })
    const probe = createDatabaseProbe(fake.pool, captureLogs().logger, { readinessMs: 500, closeMs: 80 })
    const { app } = createTestApp({}, { database: probe })
    const res = await request(app).get('/ready')
    assert.equal(res.status, 200)
    assert.deepEqual(res.body, { status: 'ready', checks: { database: 'ok' } })
  })

  it('returns 503 once shutdown has begun', async () => {
    const fake = createFakePool()
    const probe = createDatabaseProbe(fake.pool, captureLogs().logger, { readinessMs: 80, closeMs: 80 })
    const { app } = createTestApp({}, { database: probe })
    await probe.close()
    const res = await request(app).get('/ready')
    assert.equal(res.status, 503)
    assert.equal(fake.connects(), 0)
  })

  it('coalesces concurrent readiness requests into one database check', async () => {
    const fake = createFakePool({ queryDelayMs: 40 })
    const probe = createDatabaseProbe(fake.pool, captureLogs().logger, { readinessMs: 500, closeMs: 80 })
    const { app } = createTestApp({}, { database: probe })
    const responses = await Promise.all(Array.from({ length: 5 }, () => request(app).get('/ready')))
    for (const res of responses) assert.equal(res.status, 200)
    assert.equal(fake.connects(), 1)
  })

  it('leaves liveness unaffected by database failure', async () => {
    const { app } = createTestApp({}, { database: { ping: async () => { throw new Error('dummy-liveness-db-down') } } })
    const health = await request(app).get('/health')
    assert.equal(health.status, 200)
    assert.deepEqual(health.body, { success: true, message: 'Upliftra Network API is running.' })
    assert.equal(health.headers['cache-control'], undefined)
    const ready = await request(app).get('/ready')
    assert.equal(ready.status, 503)
    assert.ok(!ready.text.includes('dummy-liveness'))
  })

  it('keeps the error body shape identical to other API errors', async () => {
    const { app } = createTestApp()
    const res = await request(app).get('/ready')
    const body = res.body as ErrorResponseBody
    assert.deepEqual(Object.keys(body), ['error'])
    assert.deepEqual(Object.keys(body.error).sort(), ['code', 'message', 'requestId'])
  })
})
