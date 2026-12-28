import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import request, { type Response } from 'supertest'
import { createApp } from '../src/app.js'
import { AUTH_ERROR_CODES } from '../src/auth/errors.js'
import { SESSION_COOKIE_NAME } from '../src/auth/policy.js'
import { createRateLimiter } from '../src/auth/rateLimit.js'
import { ORIGIN_NOT_TRUSTED_CODE } from '../src/auth/trustedOrigin.js'
import { VALIDATION_FAILED_CODE } from '../src/auth/validation.js'
import { LEGAL_ERROR_CODES } from '../src/legal/errors.js'
import type { PublicLegalStatus } from '../src/legal/contracts.js'
import type { LegalVersions } from '../src/legal/requirements.js'
import { createManualClock } from '../src/lib/clock.js'
import type { ErrorResponseBody } from '../src/lib/errors.js'
import { authenticate, requireAuthenticated } from '../src/middleware/authenticate.js'
import { requireCapability } from '../src/middleware/authorize.js'
import { requireLegalCompliance } from '../src/middleware/legalCompliance.js'
import { captureLogs, createAuthHarness, legalDeclarations, TEST_EPOCH, TEST_LEGAL, TEST_ORIGIN, testConfig, tokenFromEmail, type AuthHarness } from './helpers.js'

/**
 * HTTP tests of `/api/v1/legal` and of the legal-compliance enforcement
 * across the authentication and profile routers, over the in-memory
 * stores: registration with explicit declarations, the restricted state
 * of an account without current explicit acceptances (a pre-0010 account
 * with legacy evidence, or any account after a version change), what that
 * state still allows, re-acceptance, idempotence, version changes, and
 * cross-account isolation. The store double applies the same rules as the
 * SQL; what PostgreSQL does with the Drizzle store's statements is proved
 * separately (`auth-store-drizzle.test.ts`) and, live, by the owner.
 */

const AUTH = '/api/v1/auth'
const LEGAL = '/api/v1/legal'
const PROFILE = '/api/v1/profile'
const PASSWORD = 'a long and private passphrase'
const CURRENT_1_0: LegalVersions = { termsVersion: '1.0', privacyVersion: '1.0', adultEligibilityVersion: '1.0' }

const errorOf = (res: Response) => (res.body as ErrorResponseBody).error
const legalOf = (res: Response) => (res.body as { legal: PublicLegalStatus }).legal
const cookieOf = (res: Response): string => {
  const header = res.headers['set-cookie']
  const found = Array.isArray(header) ? header.find((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`)) : undefined
  assert.ok(found, 'session cookie expected')
  return found.split(';')[0]!
}

function client(h: AuthHarness, cookie?: string) {
  const agent = request(h.app)
  const withCookie = (req: request.Test) => (cookie ? req.set('Cookie', cookie) : req)
  return {
    get: (path: string) => withCookie(agent.get(path)),
    /** `origin: null` sends no Origin header at all. */
    post: (path: string, body?: unknown, origin: string | null = TEST_ORIGIN) => {
      let req = withCookie(agent.post(path))
      if (origin !== null) req = req.set('Origin', origin)
      if (body !== undefined) req = req.set('Content-Type', 'application/json').send(JSON.stringify(body))
      return req
    },
    patch: (path: string, body: unknown) => withCookie(agent.patch(path)).set('Origin', TEST_ORIGIN).send(body as object),
  }
}

/** Registers through the API with the harness's current versions and signs in. */
async function registerAndLogin(h: AuthHarness, email: string, versions: LegalVersions = TEST_LEGAL): Promise<{ cookie: string; accountId: string; login: Response }> {
  const api = client(h)
  assert.equal((await api.post(`${AUTH}/register/start`, { email })).status, 202)
  const token = tokenFromEmail(h.email.sent.at(-1)!.text)
  const complete = await api.post(`${AUTH}/register/complete`, { token, displayName: 'Member One', category: 'student', password: PASSWORD, legal: legalDeclarations(versions) })
  assert.equal(complete.status, 201)
  const login = await api.post(`${AUTH}/login`, { email, password: PASSWORD, rememberMe: false })
  assert.equal(login.status, 200)
  return { cookie: cookieOf(login), accountId: (complete.body as { account: { id: string } }).account.id, login }
}

/**
 * An account as migration 0010 left an existing one: its own legal columns
 * and two retrospective `legacy` rows, no explicit acceptance of anything.
 */
async function seedLegacyMember(h: AuthHarness, email: string): Promise<{ cookie: string; accountId: string; login: Response }> {
  const account = h.store.seedAccount({ email, passwordHash: await h.hasher.hash(PASSWORD), legal: { termsVersion: TEST_LEGAL.termsVersion, privacyVersion: TEST_LEGAL.privacyVersion } })
  h.clock.advance(60_000)
  h.store.seedLegacyAcceptances(account.id)
  const login = await client(h).post(`${AUTH}/login`, { email, password: PASSWORD, rememberMe: false })
  assert.equal(login.status, 200)
  return { cookie: cookieOf(login), accountId: account.id, login }
}

const rowsOf = (h: AuthHarness, accountId: string) =>
  h.store.legalAcceptances.filter((row) => row.accountId === accountId).map(({ document, version, origin, acceptedAt }) => ({ document, version, origin, acceptedAt }))

describe('legal router: requirements', () => {
  it('publishes the current versions and the minimum age to anyone, with no-store, and needs no session', async () => {
    const h = createAuthHarness({ legal: CURRENT_1_0 })
    const res = await client(h).get(`${LEGAL}/requirements`)
    assert.equal(res.status, 200)
    assert.equal(res.headers['cache-control'], 'no-store')
    assert.deepEqual(res.body, {
      minimumAge: 18,
      documents: { terms: { version: '1.0' }, privacy: { version: '1.0' }, adult_eligibility: { version: '1.0' } },
      registrationOpen: true,
      registrationCategories: ['student', 'professional', 'mentor', 'recruiter'],
    })
  })

  it('reports registrationOpen: false while registration is closed, and the registration routes refuse with 403 REGISTRATION_CLOSED', async () => {
    const h = createAuthHarness({ legal: CURRENT_1_0, registrationOpen: false })
    const requirements = await client(h).get(`${LEGAL}/requirements`)
    assert.equal(requirements.status, 200)
    assert.equal((requirements.body as { registrationOpen: boolean }).registrationOpen, false)

    for (const path of ['/register/start', '/register/resend']) {
      const res = await client(h).post(`${AUTH}${path}`).set('Origin', TEST_ORIGIN).send({ email: 'closed@example.test' })
      assert.equal(res.status, 403, path)
      assert.equal((res.body as { error: { code: string } }).error.code, 'REGISTRATION_CLOSED')
    }
    assert.equal(h.email.sent.length, 0, 'no link is issued while closed')
    const complete = await client(h)
      .post(`${AUTH}/register/complete`)
      .set('Origin', TEST_ORIGIN)
      .send({ token: 'A'.repeat(43), displayName: 'Closed', category: 'student', password: 'correct horse battery staple', legal: legalDeclarations(CURRENT_1_0) })
    assert.equal(complete.status, 403)
    assert.equal((complete.body as { error: { code: string } }).error.code, 'REGISTRATION_CLOSED')

    // Existing members are unaffected: an account registered while open signs in and reaches the portal.
    const open = createAuthHarness({ legal: CURRENT_1_0 })
    const { cookie } = await registerAndLogin(open, 'member@example.test', CURRENT_1_0)
    assert.equal((await client(open, cookie).get(`${PROFILE}/me`)).status, 200)
  })
})

describe('legal router: registration with explicit declarations', () => {
  it('records three registration acceptances, and login and /me report a compliant standing', async () => {
    const h = createAuthHarness()
    const { cookie, accountId, login } = await registerAndLogin(h, 'new@example.test')
    assert.deepEqual(Object.keys(login.body as object).sort(), ['account', 'legal', 'session'])
    const standing = legalOf(login)
    assert.equal(standing.compliant, true)
    assert.deepEqual(Object.keys(standing.documents), ['terms', 'privacy', 'adult_eligibility'])
    for (const document of Object.values(standing.documents)) assert.deepEqual(document, { version: TEST_LEGAL.termsVersion, accepted: true, acceptedAt: TEST_EPOCH.toISOString() })
    assert.deepEqual(
      rowsOf(h, accountId).map((r) => [r.document, r.version, r.origin]),
      [
        ['terms', TEST_LEGAL.termsVersion, 'registration'],
        ['privacy', TEST_LEGAL.privacyVersion, 'registration'],
        ['adult_eligibility', TEST_LEGAL.adultEligibilityVersion, 'registration'],
      ],
    )
    const me = await client(h, cookie).get(`${AUTH}/me`)
    assert.equal(me.status, 200)
    assert.deepEqual(Object.keys(me.body as object).sort(), ['account', 'authorization', 'legal', 'session'])
    assert.equal(legalOf(me).compliant, true)
    assert.ok(!JSON.stringify(me.body).includes('registration') && !JSON.stringify(me.body).includes('legacy'), 'origins are internal')
    assert.equal((await client(h, cookie).get(`${PROFILE}/me`)).status, 200, 'a compliant member reaches member functionality')
  })

  it('refuses a stale declaration with 409 before consuming the proof or hashing, and a missing or false one with 400', async () => {
    const h = createAuthHarness({ legal: CURRENT_1_0 })
    const api = client(h)
    await api.post(`${AUTH}/register/start`, { email: 'stale@example.test' })
    const token = tokenFromEmail(h.email.sent.at(-1)!.text)
    const base = { token, displayName: 'Member One', category: 'student', password: PASSWORD }
    const stale = await api.post(`${AUTH}/register/complete`, { ...base, legal: { ...legalDeclarations(CURRENT_1_0), privacy: { version: '0.9', accepted: true } } })
    assert.equal(stale.status, 409)
    assert.equal(errorOf(stale).code, LEGAL_ERROR_CODES.versionMismatch)
    assert.deepEqual(errorOf(stale).details, [{ path: 'legal.privacy.version', message: 'is not the current version' }])
    assert.equal(h.hasher.calls.hash, 0, 'nothing was hashed')
    assert.equal(h.store.intents.size, 1, 'the proof survives for a retry with the current version')
    assert.equal(h.store.accounts.size, 0)

    const missing = await api.post(`${AUTH}/register/complete`, { ...base, legal: { terms: { version: '1.0', accepted: true }, privacy: { version: '1.0', accepted: true } } })
    assert.equal(missing.status, 400)
    assert.equal(errorOf(missing).code, VALIDATION_FAILED_CODE)
    assert.deepEqual(errorOf(missing).details?.map((d) => d.path), ['legal.adult_eligibility'])
    const refused = await api.post(`${AUTH}/register/complete`, { ...base, legal: { ...legalDeclarations(CURRENT_1_0), adult_eligibility: { version: '1.0', accepted: false } } })
    assert.equal(refused.status, 400)
    assert.deepEqual(errorOf(refused).details?.map((d) => d.path), ['legal.adult_eligibility.accepted'])
    assert.equal(h.store.accounts.size, 0)

    const ok = await api.post(`${AUTH}/register/complete`, { ...base, legal: legalDeclarations(CURRENT_1_0) })
    assert.equal(ok.status, 201)
  })
})

describe('legal router: the student-first registration categories', () => {
  it('reports the configured categories, refuses a closed category with 403 before the token is consumed, and keeps existing accounts untouched', async () => {
    const h = createAuthHarness({ legal: CURRENT_1_0, registrationCategories: ['student'] })
    const api = client(h)
    const requirements = await api.get(`${LEGAL}/requirements`)
    assert.deepEqual((requirements.body as { registrationCategories: string[] }).registrationCategories, ['student'])

    await api.post(`${AUTH}/register/start`, { email: 'mentor@example.test' })
    const token = tokenFromEmail(h.email.sent.at(-1)!.text)
    const base = { token, displayName: 'Member One', password: PASSWORD, legal: legalDeclarations(CURRENT_1_0) }
    for (const category of ['mentor', 'recruiter', 'professional']) {
      const refused = await api.post(`${AUTH}/register/complete`, { ...base, category })
      assert.equal(refused.status, 403, category)
      assert.equal(errorOf(refused).code, 'REGISTRATION_CATEGORY_CLOSED')
      assert.ok(!JSON.stringify(refused.body).includes(category), 'the submitted word is not echoed')
    }
    assert.equal(h.hasher.calls.hash, 0, 'nothing was hashed')
    assert.equal(h.store.intents.size, 1, 'the link survives for a completion with an open category')
    assert.equal(h.store.accounts.size, 0)
    assert.equal(h.store.roles.length, 0, 'no role request was recorded')

    const ok = await api.post(`${AUTH}/register/complete`, { ...base, category: 'student' })
    assert.equal(ok.status, 201)
    assert.equal((ok.body as { account: { category: string } }).account.category, 'student')

    // An unknown word is still a validation error, not a closed category.
    await api.post(`${AUTH}/register/start`, { email: 'other@example.test' })
    const invalid = await api.post(`${AUTH}/register/complete`, { ...base, token: tokenFromEmail(h.email.sent.at(-1)!.text), category: 'admin' })
    assert.equal(invalid.status, 400)
    assert.equal(errorOf(invalid).code, VALIDATION_FAILED_CODE)
  })

  it('accepts every category by default, so a harness without the option behaves as before', async () => {
    const h = createAuthHarness({ legal: CURRENT_1_0 })
    assert.deepEqual((await client(h).get(`${LEGAL}/requirements`)).body, {
      minimumAge: 18,
      documents: { terms: { version: '1.0' }, privacy: { version: '1.0' }, adult_eligibility: { version: '1.0' } },
      registrationOpen: true,
      registrationCategories: ['student', 'professional', 'mentor', 'recruiter'],
    })
    const api = client(h)
    await api.post(`${AUTH}/register/start`, { email: 'mentor@example.test' })
    const complete = await api.post(`${AUTH}/register/complete`, {
      token: tokenFromEmail(h.email.sent.at(-1)!.text),
      displayName: 'Mentor One',
      category: 'mentor',
      password: PASSWORD,
      legal: legalDeclarations(CURRENT_1_0),
    })
    assert.equal(complete.status, 201)
  })
})

describe('legal router: the restricted state of an account without current explicit acceptance', () => {
  it('reports a legacy account as non-compliant on login and /me, legacy evidence of the same version notwithstanding', async () => {
    const h = createAuthHarness()
    const { cookie, accountId, login } = await seedLegacyMember(h, 'legacy@example.test')
    const standing = legalOf(login)
    assert.equal(standing.compliant, false)
    for (const document of Object.values(standing.documents)) assert.deepEqual(document, { version: TEST_LEGAL.termsVersion, accepted: false, acceptedAt: null })
    assert.equal(rowsOf(h, accountId).filter((r) => r.origin === 'legacy').length, 2, 'the legacy rows carry the very version that is current')
    const me = await client(h, cookie).get(`${AUTH}/me`)
    assert.equal(me.status, 200, 'session inspection stays available')
    assert.equal(legalOf(me).compliant, false)
    const status = await client(h, cookie).get(`${LEGAL}/status`)
    assert.equal(status.status, 200)
    assert.deepEqual(status.body, { legal: standing })
  })

  it('blocks every profile route with 403 LEGAL_ACCEPTANCE_REQUIRED naming the outstanding documents, after origin and session checks', async () => {
    const h = createAuthHarness()
    const { cookie } = await seedLegacyMember(h, 'legacy@example.test')
    const api = client(h, cookie)
    const blocked = [
      api.get(`${PROFILE}/me`),
      api.patch(`${PROFILE}/me`, { headline: 'x' }),
      api.post(`${PROFILE}/me/education`, { institution: 'NED University', qualification: 'BE', startYear: 2018, endYear: 2022 }),
      api.get(`${PROFILE}/me/picture?v=${'0'.repeat(32)}`),
      request(h.app).delete(`${PROFILE}/me/picture`).set('Cookie', cookie).set('Origin', TEST_ORIGIN),
      request(h.app).put(`${PROFILE}/me/skills`).set('Cookie', cookie).set('Origin', TEST_ORIGIN).send({ skills: [] }),
    ]
    for (const res of await Promise.all(blocked)) {
      assert.equal(res.status, 403)
      assert.equal(errorOf(res).code, LEGAL_ERROR_CODES.acceptanceRequired)
      assert.deepEqual(errorOf(res).details?.map((d) => d.path), ['terms', 'privacy', 'adult_eligibility'])
      assert.equal(res.headers['cache-control'], 'no-store')
    }
    assert.equal(h.profileStore.profiles.size, 0, 'nothing was written')
    const csrf = await request(h.app).patch(`${PROFILE}/me`).set('Cookie', cookie).set('Origin', 'https://evil.test').send({ headline: 'x' })
    assert.equal(errorOf(csrf).code, ORIGIN_NOT_TRUSTED_CODE, 'the origin check still comes first')
    const anonymous = await request(h.app).get(`${PROFILE}/me`)
    assert.equal(anonymous.status, 401, 'no session is still 401, never 403')
  })

  it('still allows the requirements, status, logout, logout-all and password recovery, and recovery never implies acceptance', async () => {
    const h = createAuthHarness()
    const { cookie, accountId } = await seedLegacyMember(h, 'legacy@example.test')
    const api = client(h, cookie)
    assert.equal((await api.get(`${LEGAL}/requirements`)).status, 200)
    assert.equal((await api.get(`${LEGAL}/status`)).status, 200)
    assert.equal((await api.post(`${AUTH}/logout-all`)).status, 204)
    h.email.clear()
    assert.equal((await client(h).post(`${AUTH}/password/forgot`, { email: 'legacy@example.test' })).status, 202)
    const token = tokenFromEmail(h.email.sent.at(-1)!.text)
    assert.equal((await client(h).post(`${AUTH}/password/reset`, { token, password: 'a brand new private passphrase' })).status, 204)
    const login = await client(h).post(`${AUTH}/login`, { email: 'legacy@example.test', password: 'a brand new private passphrase', rememberMe: false })
    assert.equal(login.status, 200)
    assert.equal(legalOf(login).compliant, false, 'a reset and a login record no acceptance')
    assert.equal(rowsOf(h, accountId).length, 2, 'only the legacy rows exist')
    assert.equal((await client(h, cookieOf(login)).post(`${AUTH}/logout`)).status, 204)
  })

  it('blocks a capability-gated route in the restricted state, and acceptance grants no capability', async () => {
    const h = createAuthHarness()
    const logs = captureLogs()
    const app = createApp({
      config: testConfig({ appOrigin: TEST_ORIGIN }),
      logger: logs.logger,
      auth: h.module,
      profile: h.profile,
      configureTestRoutes: (express) => {
        const session = authenticate(h.module.sessions, h.module.cookies)
        express.get(
          '/__test/mentor-area',
          session,
          requireAuthenticated(),
          requireLegalCompliance(h.module.legal),
          requireCapability('mentor:access', h.module.authorization),
          (_req, res) => {
            res.status(200).json({ ok: true })
          },
        )
      },
    })
    const mentor = await seedLegacyMember(h, 'mentor@example.test')
    h.store.setMemberRole(mentor.accountId, 'mentor', 'approved')
    const member = await seedLegacyMember(h, 'member@example.test')
    const gated = (cookie: string) => request(app).get('/__test/mentor-area').set('Cookie', cookie)
    for (const { cookie } of [mentor, member]) {
      const res = await gated(cookie)
      assert.equal(res.status, 403)
      assert.equal(errorOf(res).code, LEGAL_ERROR_CODES.acceptanceRequired)
    }
    for (const { cookie } of [mentor, member]) {
      assert.equal((await request(app).post(`${LEGAL}/accept`).set('Cookie', cookie).set('Origin', TEST_ORIGIN).send(legalDeclarations())).status, 200)
    }
    assert.equal((await gated(mentor.cookie)).status, 200, 'the approved role, not the acceptance, admits')
    const still = await gated(member.cookie)
    assert.equal(still.status, 403)
    assert.equal(errorOf(still).code, AUTH_ERROR_CODES.forbidden, 'acceptance granted nothing')
    assert.equal((await request(app).get('/__test/mentor-area')).status, 401)
  })
})

describe('legal router: POST /accept', () => {
  it('needs a trusted origin, a session and a strict JSON body; the account comes from the session only', async () => {
    const h = createAuthHarness()
    const { cookie } = await seedLegacyMember(h, 'legacy@example.test')
    const api = client(h, cookie)
    const noOrigin = await api.post(`${LEGAL}/accept`, legalDeclarations(), null)
    assert.equal(noOrigin.status, 403)
    assert.equal(errorOf(noOrigin).code, ORIGIN_NOT_TRUSTED_CODE)
    const foreign = await api.post(`${LEGAL}/accept`, legalDeclarations(), 'https://evil.test')
    assert.equal(errorOf(foreign).code, ORIGIN_NOT_TRUSTED_CODE)
    const anonymous = await client(h).post(`${LEGAL}/accept`, legalDeclarations())
    assert.equal(anonymous.status, 401)
    assert.equal(errorOf(anonymous).code, AUTH_ERROR_CODES.authenticationRequired)
    const text = await request(h.app).post(`${LEGAL}/accept`).set('Cookie', cookie).set('Origin', TEST_ORIGIN).set('Content-Type', 'text/plain').send('terms=yes')
    assert.equal(text.status, 415)
    const empty = await api.post(`${LEGAL}/accept`, {})
    assert.equal(empty.status, 400)
    assert.equal(errorOf(empty).code, VALIDATION_FAILED_CODE)
    assert.deepEqual(errorOf(empty).details?.map((d) => d.path), ['terms', 'privacy', 'adult_eligibility'])
    const falseOne = await api.post(`${LEGAL}/accept`, { ...legalDeclarations(), adult_eligibility: { version: TEST_LEGAL.adultEligibilityVersion, accepted: false } })
    assert.equal(falseOne.status, 400)
    assert.deepEqual(errorOf(falseOne).details, [{ path: 'adult_eligibility.accepted', message: 'must be true to accept this document' }])
    const other = h.store.seedAccount({ email: 'other@example.test', passwordHash: '$fake$x' })
    const spoofed = await api.post(`${LEGAL}/accept`, { ...legalDeclarations(), accountId: other.id })
    assert.equal(spoofed.status, 400)
    assert.deepEqual(errorOf(spoofed).details, [{ path: 'body', message: 'contains unknown fields' }])
    const stamped = await api.post(`${LEGAL}/accept`, { ...legalDeclarations(), terms: { version: TEST_LEGAL.termsVersion, accepted: true, acceptedAt: '2020-01-01T00:00:00.000Z' } })
    assert.equal(stamped.status, 400)
    assert.equal(h.store.legalAcceptances.filter((r) => r.origin !== 'legacy').length, 0, 'nothing was recorded')
    assert.equal(h.store.legalAcceptances.filter((r) => r.accountId === other.id).length, 0)
  })

  it('records the re-acceptance atomically, restores access, and keeps the account columns consistent with the explicit history', async () => {
    const h = createAuthHarness()
    const { cookie, accountId } = await seedLegacyMember(h, 'legacy@example.test')
    const before = h.store.legalColumnsOf(accountId)
    h.clock.advance(5 * 60_000)
    const acceptedAt = h.clock.now()
    const res = await client(h, cookie).post(`${LEGAL}/accept`, legalDeclarations())
    assert.equal(res.status, 200)
    assert.equal(res.headers['cache-control'], 'no-store')
    const standing = legalOf(res)
    assert.equal(standing.compliant, true)
    for (const document of Object.values(standing.documents)) assert.deepEqual(document, { version: TEST_LEGAL.termsVersion, accepted: true, acceptedAt: acceptedAt.toISOString() })
    const rows = rowsOf(h, accountId)
    assert.deepEqual(
      rows.map((r) => [r.document, r.origin]),
      [
        ['terms', 'legacy'],
        ['privacy', 'legacy'],
        ['terms', 'reacceptance'],
        ['privacy', 'reacceptance'],
        ['adult_eligibility', 'reacceptance'],
      ],
      'legacy rows untouched; one explicit row per document, same version as the legacy evidence',
    )
    assert.ok(rows.filter((r) => r.origin === 'legacy').every((r) => r.acceptedAt.getTime() < acceptedAt.getTime()))
    const after = h.store.legalColumnsOf(accountId)
    assert.deepEqual(after, { termsVersion: TEST_LEGAL.termsVersion, termsAcceptedAt: acceptedAt, privacyVersion: TEST_LEGAL.privacyVersion, privacyAcknowledgedAt: acceptedAt })
    assert.ok(after.termsAcceptedAt.getTime() > before.termsAcceptedAt.getTime(), 'the columns now describe the explicit acceptance, not the legacy evidence')
    assert.equal((await client(h, cookie).get(`${PROFILE}/me`)).status, 200, 'access restored without a new login')
    assert.equal(legalOf(await client(h, cookie).get(`${AUTH}/me`)).compliant, true)
    assert.ok(!h.store.eventTypes().some((type) => type.startsWith('legal')), 'no event type exists for acceptance; none is invented')
    const line = h.logs.lines().find((l) => l['operation'] === 'legal.accept')
    assert.deepEqual(line?.['recorded'], ['terms', 'privacy', 'adult_eligibility'])
  })

  it('is idempotent: a repeat and overlapping requests add no row and keep the original timestamp', async () => {
    const h = createAuthHarness()
    const { cookie, accountId } = await seedLegacyMember(h, 'legacy@example.test')
    const accept = () => client(h, cookie).post(`${LEGAL}/accept`, legalDeclarations())
    const [first, second] = await Promise.all([accept(), accept()])
    assert.equal(first.status, 200)
    assert.equal(second.status, 200)
    const original = h.clock.now()
    h.clock.advance(10 * 60_000)
    const repeat = await accept()
    assert.equal(repeat.status, 200)
    assert.equal(legalOf(repeat).compliant, true)
    assert.equal(legalOf(repeat).documents.terms.acceptedAt, original.toISOString(), 'the original acceptance time is reported, never a later one')
    const rows = rowsOf(h, accountId)
    assert.equal(rows.filter((r) => r.origin === 'reacceptance').length, 3, 'exactly one explicit row per document after three acceptances')
    assert.ok(rows.filter((r) => r.origin === 'reacceptance').every((r) => r.acceptedAt.getTime() === original.getTime()))
    assert.deepEqual(h.store.legalColumnsOf(accountId).termsAcceptedAt, original)
    const line = h.logs.lines().filter((l) => l['operation'] === 'legal.accept').at(-1)
    assert.deepEqual(line?.['recorded'], [], 'the repeat recorded nothing')
    const compliant = await registerAndLogin(h, 'fresh@example.test')
    const again = await client(h, compliant.cookie).post(`${LEGAL}/accept`, legalDeclarations())
    assert.equal(again.status, 200, 'an already compliant member may accept again without effect')
    assert.equal(rowsOf(h, compliant.accountId).length, 3)
  })

  it('refuses stale versions with 409 and writes nothing', async () => {
    const h = createAuthHarness({ legal: CURRENT_1_0 })
    const { cookie, accountId } = await seedLegacyMember(h, 'legacy@example.test')
    const stale = await client(h, cookie).post(`${LEGAL}/accept`, {
      ...legalDeclarations(CURRENT_1_0),
      terms: { version: '0.9', accepted: true },
      adult_eligibility: { version: '2.0', accepted: true },
    })
    assert.equal(stale.status, 409)
    assert.equal(errorOf(stale).code, LEGAL_ERROR_CODES.versionMismatch)
    assert.deepEqual(errorOf(stale).details, [
      { path: 'terms.version', message: 'is not the current version' },
      { path: 'adult_eligibility.version', message: 'is not the current version' },
    ])
    assert.equal(rowsOf(h, accountId).filter((r) => r.origin !== 'legacy').length, 0)
    assert.equal(legalOf(await client(h, cookie).get(`${LEGAL}/status`)).compliant, false)
  })

  it('answers 5xx and leaves the history and the restriction unchanged when the transaction fails', async () => {
    const h = createAuthHarness()
    const { cookie, accountId } = await seedLegacyMember(h, 'legacy@example.test')
    h.store.failNextWith = new Error('synthetic transaction failure with secret-detail')
    const failed = await client(h, cookie).post(`${LEGAL}/accept`, legalDeclarations())
    assert.ok(failed.status >= 500, `got ${failed.status}`)
    assert.ok(!JSON.stringify(failed.body).includes('secret-detail'))
    assert.equal(rowsOf(h, accountId).length, 2, 'only the legacy rows')
    const stillBlocked = await client(h, cookie).get(`${PROFILE}/me`)
    assert.equal(stillBlocked.status, 403, `still restricted: ${JSON.stringify(stillBlocked.body)}`)
    const retry = await client(h, cookie).post(`${LEGAL}/accept`, legalDeclarations())
    assert.equal(retry.status, 200, 'no dead end: the next attempt succeeds')
  })

  it('refuses an account that is no longer active through the service, and the session no longer resolves over HTTP', async () => {
    const h = createAuthHarness()
    const { cookie, accountId } = await seedLegacyMember(h, 'legacy@example.test')
    const account = h.store.accounts.get(accountId)!
    h.store.setStatus(accountId, 'suspended')
    await assert.rejects(h.module.legal.accept({ account, declarations: legalDeclarations(), log: h.logs.logger }), (error: { code?: string; statusCode?: number }) => {
      assert.equal(error.code, AUTH_ERROR_CODES.accountInactive)
      assert.equal(error.statusCode, 403)
      return true
    })
    assert.equal(rowsOf(h, accountId).length, 2)
    assert.equal((await client(h, cookie).post(`${LEGAL}/accept`, legalDeclarations())).status, 401)
  })

  it('rate-limits acceptance per client on its own budget', async () => {
    const clock = createManualClock(TEST_EPOCH)
    const h = createAuthHarness({ clock, limiters: { legalWritesPerIp: createRateLimiter({ rule: { limit: 1, windowMs: 60_000 }, clock }) } })
    const { cookie } = await seedLegacyMember(h, 'legacy@example.test')
    const firstAccept = await client(h, cookie).post(`${LEGAL}/accept`, legalDeclarations())
    assert.equal(firstAccept.status, 200, JSON.stringify(firstAccept.body))
    const limited = await client(h, cookie).post(`${LEGAL}/accept`, legalDeclarations())
    assert.equal(limited.status, 429)
    assert.ok(limited.headers['retry-after'])
    assert.equal((await client(h, cookie).get(`${LEGAL}/status`)).status, 200, 'reads are on the reads budget')
  })
})

describe('legal router: version changes and account isolation', () => {
  it('restricts every account again when a document version changes, and re-acceptance of that document alone restores access', async () => {
    const h = createAuthHarness()
    const member = await registerAndLogin(h, 'member@example.test')
    assert.equal((await client(h, member.cookie).get(`${PROFILE}/me`)).status, 200)
    // The next deployment: the same accounts and sessions, the terms at a new version.
    const next = createAuthHarness({ store: h.store, clock: h.clock, legal: { ...TEST_LEGAL, termsVersion: '2.0' } })
    const me = await client(next, member.cookie).get(`${AUTH}/me`)
    assert.equal(me.status, 200)
    assert.equal(legalOf(me).compliant, false)
    assert.deepEqual(legalOf(me).documents.terms, { version: '2.0', accepted: false, acceptedAt: null })
    assert.equal(legalOf(me).documents.privacy.accepted, true, 'the unchanged documents stay accepted')
    const blocked = await client(next, member.cookie).get(`${PROFILE}/me`)
    assert.equal(blocked.status, 403)
    assert.deepEqual(errorOf(blocked).details, [{ path: 'terms', message: 'the current version must be accepted' }])
    const old = await client(next, member.cookie).post(`${LEGAL}/accept`, legalDeclarations())
    assert.equal(old.status, 409, 'the declarations the client cached are stale')
    assert.deepEqual(errorOf(old).details?.map((d) => d.path), ['terms.version'])
    h.clock.advance(60_000)
    const accepted = await client(next, member.cookie).post(`${LEGAL}/accept`, legalDeclarations({ ...TEST_LEGAL, termsVersion: '2.0' }))
    assert.equal(accepted.status, 200)
    assert.equal(legalOf(accepted).compliant, true)
    const rows = rowsOf(h, member.accountId)
    assert.deepEqual(
      rows.map((r) => [r.document, r.version, r.origin]),
      [
        ['terms', TEST_LEGAL.termsVersion, 'registration'],
        ['privacy', TEST_LEGAL.privacyVersion, 'registration'],
        ['adult_eligibility', TEST_LEGAL.adultEligibilityVersion, 'registration'],
        ['terms', '2.0', 'reacceptance'],
      ],
    )
    const columns = h.store.legalColumnsOf(member.accountId)
    assert.equal(columns.termsVersion, '2.0')
    assert.deepEqual(columns.termsAcceptedAt, h.clock.now())
    assert.deepEqual(columns.privacyAcknowledgedAt, TEST_EPOCH, 'the privacy columns were not touched')
    assert.equal((await client(next, member.cookie).get(`${PROFILE}/me`)).status, 200)
    assert.equal((await client(h, member.cookie).get(`${PROFILE}/me`)).status, 200, 'the earlier version is a different explicit row; both standings hold')
  })

  it('keeps accounts apart: one member’s acceptance changes nothing for another, and status is only ever the caller’s', async () => {
    const h = createAuthHarness()
    const first = await seedLegacyMember(h, 'first@example.test')
    const second = await seedLegacyMember(h, 'second@example.test')
    assert.equal((await client(h, first.cookie).post(`${LEGAL}/accept`, legalDeclarations())).status, 200)
    assert.equal(legalOf(await client(h, second.cookie).get(`${LEGAL}/status`)).compliant, false)
    assert.equal((await client(h, second.cookie).get(`${PROFILE}/me`)).status, 403)
    assert.equal(rowsOf(h, second.accountId).filter((r) => r.origin !== 'legacy').length, 0)
    assert.equal(legalOf(await client(h, first.cookie).get(`${LEGAL}/status`)).compliant, true)
    const text = JSON.stringify((await client(h, first.cookie).get(`${LEGAL}/status`)).body)
    assert.ok(!text.includes(second.accountId) && !text.includes(first.accountId), 'no account identifier in the status')
  })
})
