import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import request, { type Response } from 'supertest'
import { AUTH_ERROR_CODES } from '../src/auth/errors.js'
import { SESSION_COOKIE_NAME } from '../src/auth/policy.js'
import { createRateLimiter } from '../src/auth/rateLimit.js'
import { ORIGIN_NOT_TRUSTED_CODE } from '../src/auth/trustedOrigin.js'
import { VALIDATION_FAILED_CODE } from '../src/auth/validation.js'
import { createManualClock } from '../src/lib/clock.js'
import type { ErrorResponseBody } from '../src/lib/errors.js'
import { createAuthHarness, createTestApp, legalDeclarations, TEST_EPOCH, TEST_LEGAL, TEST_ORIGIN, tokenFromEmail, type AuthHarness } from './helpers.js'
import { MemoryAuthStore } from './support/memory-auth-store.js'

const BASE = '/api/v1/auth'
const EMAIL = 'member@example.test'
const PASSWORD = 'a long and private passphrase'

const errorOf = (res: Response) => (res.body as ErrorResponseBody).error
const cookieOf = (res: Response): string | undefined => {
  const header = res.headers['set-cookie']
  return Array.isArray(header) ? header.find((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`)) : undefined
}
const cookieValue = (res: Response): string => {
  const header = cookieOf(res)
  assert.ok(header, 'session cookie expected')
  return header.split(';')[0]!
}

function api(h: AuthHarness) {
  const agent = request(h.app)
  return {
    post: (path: string, body?: unknown, extra: Record<string, string> = {}) => {
      let req = agent.post(`${BASE}${path}`).set('Origin', TEST_ORIGIN).set(extra)
      if (body !== undefined) req = req.set('Content-Type', 'application/json').send(JSON.stringify(body))
      return req
    },
    get: (path: string, extra: Record<string, string> = {}) => agent.get(`${BASE}${path}`).set(extra),
  }
}

async function register(h: AuthHarness, email = EMAIL): Promise<string> {
  const { post } = api(h)
  assert.equal((await post('/register/start', { email })).status, 202)
  const token = tokenFromEmail(h.email.sent.at(-1)!.text)
  const res = await post('/register/complete', { token, displayName: 'Member One', category: 'student', password: PASSWORD, legal: legalDeclarations() })
  assert.equal(res.status, 201)
  h.email.clear()
  return (res.body as { account: { id: string } }).account.id
}

async function login(h: AuthHarness, rememberMe = false): Promise<{ cookie: string; res: Response }> {
  const res = await api(h).post('/login', { email: EMAIL, password: PASSWORD, rememberMe })
  assert.equal(res.status, 200)
  return { cookie: cookieValue(res), res }
}

describe('auth router: registration', () => {
  it('always answers 202 with the same body and no-store, and sends a link only when one was issued', async () => {
    const h = createAuthHarness()
    const { post } = api(h)
    const first = await post('/register/start', { email: ' Member@Example.TEST ' })
    assert.equal(first.status, 202)
    assert.deepEqual(first.body, { accepted: true })
    assert.equal(first.headers['cache-control'], 'no-store')
    assert.equal(h.email.sent.length, 1)
    assert.equal(h.email.sent[0]!.to, EMAIL)
    const again = await post('/register/resend', { email: EMAIL })
    assert.equal(again.status, 202)
    assert.deepEqual(again.body, { accepted: true })
    assert.equal(h.email.sent.length, 1, 'cooldown: no second e-mail, same answer')
    const token = tokenFromEmail(h.email.sent[0]!.text)
    const raw = h.logs.raw()
    assert.ok(!raw.includes(token) && !raw.includes(EMAIL) && !raw.includes('Member@'), 'nothing from the body reaches the logs')
  })

  it('rejects a missing or foreign Origin, a non-JSON body, and an invalid body', async () => {
    const h = createAuthHarness()
    const noOrigin = await request(h.app).post(`${BASE}/register/start`).set('Content-Type', 'application/json').send({ email: EMAIL })
    assert.equal(noOrigin.status, 403)
    assert.equal(errorOf(noOrigin).code, ORIGIN_NOT_TRUSTED_CODE)
    const foreign = await request(h.app).post(`${BASE}/register/start`).set('Origin', 'https://evil.test').set('Content-Type', 'application/json').send({ email: EMAIL })
    assert.equal(foreign.status, 403)
    const text = await request(h.app).post(`${BASE}/register/start`).set('Origin', TEST_ORIGIN).set('Content-Type', 'text/plain').send('email=x')
    assert.equal(text.status, 415)
    const invalid = await api(h).post('/register/start', { email: 'not-an-address' })
    assert.equal(invalid.status, 400)
    assert.equal(errorOf(invalid).code, VALIDATION_FAILED_CODE)
    assert.deepEqual(errorOf(invalid).details, [{ path: 'email', message: 'must be a valid e-mail address' }])
    assert.equal(h.email.sent.length, 0)
  })

  it('completes registration without creating a session, then refuses the token again', async () => {
    const h = createAuthHarness()
    const { post } = api(h)
    await post('/register/start', { email: EMAIL })
    const token = tokenFromEmail(h.email.sent[0]!.text)
    const res = await post('/register/complete', { token, displayName: 'Member One', category: 'recruiter', password: PASSWORD, legal: legalDeclarations() })
    assert.equal(res.status, 201)
    const body = res.body as { account: Record<string, unknown> }
    assert.deepEqual(Object.keys(body.account).sort(), ['category', 'createdAt', 'displayName', 'email', 'id', 'picture', 'status'])
    assert.equal(body.account['email'], EMAIL)
    assert.equal(body.account['createdAt'], TEST_EPOCH.toISOString())
    assert.equal(cookieOf(res), undefined, 'no session cookie on completion')
    const replay = await post('/register/complete', { token, displayName: 'Member One', category: 'student', password: PASSWORD, legal: legalDeclarations() })
    assert.equal(replay.status, 400)
    assert.equal(errorOf(replay).code, AUTH_ERROR_CODES.registrationTokenInvalid)
    const unaccepted = await post('/register/complete', {
      token,
      displayName: 'Member One',
      category: 'student',
      password: PASSWORD,
      legal: { ...legalDeclarations(), terms: { version: TEST_LEGAL.termsVersion, accepted: false } },
    })
    assert.equal(unaccepted.status, 400)
    assert.equal(errorOf(unaccepted).code, VALIDATION_FAILED_CODE)
    assert.deepEqual(errorOf(unaccepted).details, [{ path: 'legal.terms.accepted', message: 'must be true to accept this document' }])
    const undeclared = await post('/register/complete', { token, displayName: 'Member One', category: 'student', password: PASSWORD })
    assert.equal(undeclared.status, 400)
    assert.equal(errorOf(undeclared).details?.[0]?.path, 'legal')
    const former = await post('/register/complete', { token, displayName: 'Member One', category: 'student', password: PASSWORD, acceptLegal: true })
    assert.equal(former.status, 400, 'the pre-step-B body is refused: a bare flag is not a versioned declaration')
    assert.deepEqual(errorOf(former).details?.map((d) => d.path).sort(), ['body', 'legal'])
  })
})

describe('auth router: sessions', () => {
  it('writes the session cookie only once everything in the answer was read: a failed legal lookup answers 500 without one', async () => {
    const clock = createManualClock(TEST_EPOCH)
    class FailingLegalStore extends MemoryAuthStore {
      failLegalLookups = false
      override async findLegalAcceptances(accountId: string) {
        if (this.failLegalLookups) throw new Error('legal history unavailable')
        return super.findLegalAcceptances(accountId)
      }
    }
    const store = new FailingLegalStore(clock)
    const h = createAuthHarness({ store, clock })
    await register(h)
    store.failLegalLookups = true

    const res = await api(h).post('/login', { email: EMAIL, password: PASSWORD, rememberMe: false })
    assert.equal(res.status, 500)
    assert.equal(cookieOf(res), undefined, 'the browser never holds a session the client was told did not start')

    store.failLegalLookups = false
    const ok = await api(h).post('/login', { email: EMAIL, password: PASSWORD, rememberMe: false })
    assert.equal(ok.status, 200)
    assert.ok(cookieOf(ok))
  })

  it('logs in, sets the cookie, serves /me, logs out without a body, and clears the cookie', async () => {
    const h = createAuthHarness()
    const accountId = await register(h)
    const { cookie, res } = await login(h)
    const header = cookieOf(res)!
    assert.match(header, /; Path=\//)
    assert.match(header, /; HttpOnly/)
    assert.match(header, /; SameSite=Lax/)
    assert.doesNotMatch(header, /Max-Age=/)
    assert.doesNotMatch(header, /Secure/)
    const loginBody = res.body as { account: { id: string }; session: { remembered: boolean; expiresAt: string } }
    assert.equal(loginBody.account.id, accountId)
    assert.equal(loginBody.session.remembered, false)

    const me = await api(h).get('/me', { Cookie: cookie })
    assert.equal(me.status, 200)
    assert.equal(me.headers['cache-control'], 'no-store')
    assert.equal((me.body as { account: { id: string } }).account.id, accountId)

    const anonymous = await api(h).get('/me')
    assert.equal(anonymous.status, 401)
    assert.equal(errorOf(anonymous).code, AUTH_ERROR_CODES.authenticationRequired)

    const logout = await request(h.app).post(`${BASE}/logout`).set('Origin', TEST_ORIGIN).set('Cookie', cookie)
    assert.equal(logout.status, 204, 'a body-less logout is accepted')
    assert.match(cookieOf(logout)!, new RegExp(`^${SESSION_COOKIE_NAME}=; Path=/; Expires=Thu, 01 Jan 1970`))

    const after = await api(h).get('/me', { Cookie: cookie })
    assert.equal(after.status, 401)
    assert.ok(cookieOf(after)?.startsWith(`${SESSION_COOKIE_NAME}=;`), 'a dead cookie is cleared')
    const raw = h.logs.raw()
    assert.ok(!raw.includes(cookie.split('=')[1]!) && !raw.includes(PASSWORD) && !raw.includes(EMAIL))
  })

  it('sets Max-Age and Secure for a remembered session under the https policy', async () => {
    const h = createAuthHarness({ cookieSecure: true, appOrigin: 'https://app.example.test' })
    const { post } = api(h)
    await post('/register/start', { email: EMAIL }, { Origin: 'https://app.example.test' })
    const token = tokenFromEmail(h.email.sent[0]!.text)
    await post('/register/complete', { token, displayName: 'M', category: 'student', password: PASSWORD, legal: legalDeclarations() }, { Origin: 'https://app.example.test' })
    const res = await post('/login', { email: EMAIL, password: PASSWORD, rememberMe: true }, { Origin: 'https://app.example.test' })
    assert.equal(res.status, 200)
    const header = cookieOf(res)!
    assert.match(header, /; Max-Age=2592000/)
    assert.match(header, /; Secure/)
  })

  it('refuses wrong credentials and foreign-origin logouts, and leaves the session intact', async () => {
    const h = createAuthHarness()
    await register(h)
    const wrong = await api(h).post('/login', { email: EMAIL, password: 'definitely not the password' })
    assert.equal(wrong.status, 401)
    assert.equal(errorOf(wrong).code, AUTH_ERROR_CODES.invalidCredentials)
    assert.equal(cookieOf(wrong), undefined)
    const unknown = await api(h).post('/login', { email: 'nobody@example.test', password: PASSWORD })
    assert.equal(unknown.status, 401)
    assert.deepEqual(errorOf(unknown).message, errorOf(wrong).message)

    const { cookie } = await login(h)
    const csrf = await request(h.app).post(`${BASE}/logout`).set('Origin', 'https://evil.test').set('Cookie', cookie)
    assert.equal(csrf.status, 403)
    const noOrigin = await request(h.app).post(`${BASE}/logout`).set('Cookie', cookie)
    assert.equal(noOrigin.status, 403)
    assert.equal((await api(h).get('/me', { Cookie: cookie })).status, 200, 'session untouched')
    const all = await request(h.app).post(`${BASE}/logout-all`).set('Origin', TEST_ORIGIN).set('Cookie', cookie)
    assert.equal(all.status, 204)
    assert.equal((await api(h).get('/me', { Cookie: cookie })).status, 401)
  })

  it('keeps authenticated reads on their own budget', async () => {
    const clock = createManualClock(TEST_EPOCH)
    const h = createAuthHarness({
      limiters: {
        attemptsPerIp: createRateLimiter({ rule: { limit: 3, windowMs: 60_000 }, clock }),
        readsPerIp: createRateLimiter({ rule: { limit: 4, windowMs: 60_000 }, clock }),
      },
    })
    await register(h) // start + complete: two attempts
    const { cookie } = await login(h) // third attempt
    const blocked = await api(h).post('/login', { email: EMAIL, password: PASSWORD })
    assert.equal(blocked.status, 429)
    assert.equal(errorOf(blocked).code, 'RATE_LIMITED')
    assert.equal(blocked.headers['retry-after'], '60')
    for (let i = 0; i < 4; i += 1) assert.equal((await api(h).get('/me', { Cookie: cookie })).status, 200)
    assert.equal((await api(h).get('/me', { Cookie: cookie })).status, 429)
  })

  it('limits per address independently of the IP budget', async () => {
    const clock = createManualClock(TEST_EPOCH)
    const h = createAuthHarness({ limiters: { loginPerEmail: createRateLimiter({ rule: { limit: 2, windowMs: 60_000 }, clock }) } })
    const { post } = api(h)
    assert.equal((await post('/login', { email: EMAIL, password: PASSWORD })).status, 401)
    assert.equal((await post('/login', { email: EMAIL, password: PASSWORD })).status, 401)
    assert.equal((await post('/login', { email: EMAIL, password: PASSWORD })).status, 429)
    assert.equal((await post('/login', { email: 'other@example.test', password: PASSWORD })).status, 401)
  })
})

describe('auth router: password recovery', () => {
  it('answers forgot uniformly, resets with the link, revokes the session and clears the cookie', async () => {
    const h = createAuthHarness()
    await register(h)
    const { cookie } = await login(h, true)
    const { post } = api(h)
    const unknown = await post('/password/forgot', { email: 'nobody@example.test' })
    assert.equal(unknown.status, 202)
    assert.deepEqual(unknown.body, { accepted: true })
    assert.equal(h.email.sent.length, 0)
    const known = await post('/password/forgot', { email: EMAIL })
    assert.deepEqual(known.body, unknown.body)
    assert.equal(h.email.sent.length, 1)
    const token = tokenFromEmail(h.email.sent[0]!.text)

    const weak = await post('/password/reset', { token, password: 'passwordpassword' })
    assert.equal(weak.status, 400)
    assert.equal(errorOf(weak).code, AUTH_ERROR_CODES.passwordRejected)

    const reset = await request(h.app).post(`${BASE}/password/reset`).set('Origin', TEST_ORIGIN).set('Cookie', cookie).set('Content-Type', 'application/json').send({ token, password: 'a completely new passphrase' })
    assert.equal(reset.status, 204)
    assert.ok(cookieOf(reset)?.startsWith(`${SESSION_COOKIE_NAME}=;`))
    assert.equal((await api(h).get('/me', { Cookie: cookie })).status, 401)
    assert.equal((await post('/login', { email: EMAIL, password: PASSWORD })).status, 401)
    assert.equal((await post('/login', { email: EMAIL, password: 'a completely new passphrase' })).status, 200)
    const reuse = await post('/password/reset', { token, password: 'yet another new passphrase' })
    assert.equal(reuse.status, 400)
    assert.equal(errorOf(reuse).code, AUTH_ERROR_CODES.resetTokenInvalid)
    assert.ok(!h.logs.raw().includes(token))
  })
})

describe('auth router: mounting and precedence', () => {
  it('does not exist when the app has no auth module', async () => {
    const { app } = createTestApp()
    const res = await request(app).post(`${BASE}/login`).set('Origin', TEST_ORIGIN).set('Content-Type', 'application/json').send({})
    assert.equal(res.status, 404)
  })

  it('keeps 415-before-404 for other /api/v1 paths and 404 for unknown auth paths', async () => {
    const h = createAuthHarness()
    const other = await request(h.app).post('/api/v1/other').set('Content-Type', 'text/plain').send('x')
    assert.equal(other.status, 415)
    const unknown = await request(h.app).get(`${BASE}/nothing`)
    assert.equal(unknown.status, 404)
    const unknownPost = await request(h.app).post(`${BASE}/nothing`).set('Content-Type', 'text/plain').send('x')
    assert.equal(unknownPost.status, 415)
  })
})
