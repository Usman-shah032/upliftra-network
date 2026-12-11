import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import express from 'express'
import request from 'supertest'
import { clearSessionCookie, readSessionCookie, setSessionCookie } from '../src/auth/cookies.js'
import { SESSION_COOKIE_NAME } from '../src/auth/policy.js'
import { generateToken } from '../src/auth/tokens.js'

const token = generateToken().raw

function cookieApp(secure: boolean) {
  const app = express()
  app.get('/normal', (_req, res) => {
    setSessionCookie(res, token, { secure, remembered: false, maxAgeMs: 24 * 3600 * 1000 })
    res.status(204).end()
  })
  app.get('/remembered', (_req, res) => {
    setSessionCookie(res, token, { secure, remembered: true, maxAgeMs: 30 * 24 * 3600 * 1000 })
    res.status(204).end()
  })
  app.get('/clear', (_req, res) => {
    clearSessionCookie(res, { secure })
    res.status(204).end()
  })
  app.get('/read', (req, res) => {
    res.status(200).json({ token: readSessionCookie(req) ?? null })
  })
  return app
}

function setCookie(headers: Record<string, unknown>): string {
  const value = headers['set-cookie']
  assert.ok(Array.isArray(value) && value.length === 1, 'exactly one Set-Cookie')
  return value[0] as string
}

describe('session cookie', () => {
  it('is host-only, HttpOnly, SameSite=Lax, Path=/ and a session cookie when not remembered', async () => {
    const header = setCookie((await request(cookieApp(false)).get('/normal')).headers)
    assert.ok(header.startsWith(`${SESSION_COOKIE_NAME}=${token};`))
    assert.match(header, /; Path=\//)
    assert.match(header, /; HttpOnly/)
    assert.match(header, /; SameSite=Lax/)
    assert.doesNotMatch(header, /Domain=/)
    assert.doesNotMatch(header, /Max-Age=/)
    assert.doesNotMatch(header, /Expires=/)
    assert.doesNotMatch(header, /Secure/)
  })

  it('adds Secure under the https policy and Max-Age when remembered', async () => {
    const header = setCookie((await request(cookieApp(true)).get('/remembered')).headers)
    assert.match(header, /; Secure/)
    assert.match(header, /; Max-Age=2592000/)
    assert.match(header, /; HttpOnly/)
    assert.match(header, /; SameSite=Lax/)
  })

  it('clears with the same attributes', async () => {
    const header = setCookie((await request(cookieApp(true)).get('/clear')).headers)
    assert.ok(header.startsWith(`${SESSION_COOKIE_NAME}=;`))
    assert.match(header, /; Path=\//)
    assert.match(header, /; Expires=Thu, 01 Jan 1970/)
    assert.match(header, /; HttpOnly/)
    assert.match(header, /; Secure/)
    assert.match(header, /; SameSite=Lax/)
  })

  it('reads only a canonical token from the Cookie header', async () => {
    const app = cookieApp(false)
    const read = async (cookie?: string) => {
      const req = request(app).get('/read')
      const res = await (cookie === undefined ? req : req.set('Cookie', cookie))
      return (res.body as { token: string | null }).token
    }
    assert.equal(await read(), null)
    assert.equal(await read(`${SESSION_COOKIE_NAME}=${token}`), token)
    assert.equal(await read(`other=1; ${SESSION_COOKIE_NAME}=${token}; another=2`), token)
    assert.equal(await read(`${SESSION_COOKIE_NAME}="${token}"`), token)
    assert.equal(await read(`${SESSION_COOKIE_NAME}=${token}x`), null)
    assert.equal(await read(`${SESSION_COOKIE_NAME}=`), null)
    assert.equal(await read(`not_the_cookie=${token}`), null)
    assert.equal(await read(`${SESSION_COOKIE_NAME}=${token.slice(0, 20)}`), null)
  })

  it('ignores an oversized Cookie header', () => {
    const header = `${SESSION_COOKIE_NAME}=${token}; pad=${'x'.repeat(9000)}`
    assert.equal(readSessionCookie({ headers: { cookie: header } }), undefined)
  })
})
