import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import express from 'express'
import request from 'supertest'
import { ORIGIN_NOT_TRUSTED_CODE, originIsTrusted, trustedOrigin } from '../src/auth/trustedOrigin.js'
import { errorHandler } from '../src/middleware/errorHandler.js'
import { captureLogs, TEST_ORIGIN } from './helpers.js'

describe('trusted origin check', () => {
  it('accepts only the exact application origin in Origin', () => {
    assert.equal(originIsTrusted(TEST_ORIGIN, undefined, TEST_ORIGIN), true)
    assert.equal(originIsTrusted('http://localhost:5174', undefined, TEST_ORIGIN), false)
    assert.equal(originIsTrusted('https://localhost:5173', undefined, TEST_ORIGIN), false)
    assert.equal(originIsTrusted('http://LOCALHOST:5173', undefined, TEST_ORIGIN), false)
    assert.equal(originIsTrusted('http://localhost:5173/', undefined, TEST_ORIGIN), false)
    assert.equal(originIsTrusted('http://localhost:5173.evil.test', undefined, TEST_ORIGIN), false)
    assert.equal(originIsTrusted('null', undefined, TEST_ORIGIN), false)
    assert.equal(originIsTrusted('', undefined, TEST_ORIGIN), false)
    assert.equal(originIsTrusted(`${TEST_ORIGIN}, ${TEST_ORIGIN}`, undefined, TEST_ORIGIN), false, 'duplicated header')
    assert.equal(originIsTrusted(['a'], undefined, TEST_ORIGIN), false)
  })

  it('falls back to Referer only when Origin is absent', () => {
    assert.equal(originIsTrusted(undefined, `${TEST_ORIGIN}/login?next=/portal`, TEST_ORIGIN), true)
    assert.equal(originIsTrusted(undefined, 'http://localhost:5174/login', TEST_ORIGIN), false)
    assert.equal(originIsTrusted(undefined, 'not a url', TEST_ORIGIN), false)
    assert.equal(originIsTrusted(undefined, 'about:blank', TEST_ORIGIN), false)
    assert.equal(originIsTrusted(undefined, '', TEST_ORIGIN), false)
    assert.equal(originIsTrusted(undefined, undefined, TEST_ORIGIN), false)
    assert.equal(originIsTrusted('null', `${TEST_ORIGIN}/login`, TEST_ORIGIN), false, 'a bad Origin is not rescued by Referer')
    assert.equal(originIsTrusted(undefined, `${TEST_ORIGIN}/${'x'.repeat(3000)}`, TEST_ORIGIN), false)
  })

  it('answers 403 with a fixed code without reading a body', async () => {
    const app = express()
    app.post('/act', trustedOrigin({ appOrigin: TEST_ORIGIN }), (_req, res) => res.status(204).end())
    app.use(errorHandler({ logger: captureLogs().logger }))
    assert.equal((await request(app).post('/act').set('Origin', TEST_ORIGIN)).status, 204)
    assert.equal((await request(app).post('/act').set('Referer', `${TEST_ORIGIN}/page`)).status, 204)
    const denied = await request(app).post('/act').set('Origin', 'https://attacker.test')
    assert.equal(denied.status, 403)
    assert.equal((denied.body as { error: { code: string } }).error.code, ORIGIN_NOT_TRUSTED_CODE)
    assert.equal((await request(app).post('/act')).status, 403)
  })
})
