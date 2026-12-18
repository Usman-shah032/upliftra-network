import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import request, { type Response } from 'supertest'
import {
  CAPABILITIES,
  computeCapabilities,
  isCapability,
  NO_AUTHORIZATION_RECORDS,
  publicAuthorization,
  type AuthorizationRecords,
  type Capability,
} from '../src/auth/authorization.js'
import { AUTH_ERROR_CODES } from '../src/auth/errors.js'
import { SESSION_COOKIE_NAME } from '../src/auth/policy.js'
import { createAuthorizationService } from '../src/auth/services.js'
import { ACCOUNT_CATEGORIES, ACCOUNT_ROLE_NAMES, ACCOUNT_ROLE_STATUSES, ACCOUNT_STATUSES, ADMIN_ROLE_NAMES } from '../src/db/constants.js'
import { createApp } from '../src/app.js'
import { authenticate } from '../src/middleware/authenticate.js'
import { requireCapability } from '../src/middleware/authorize.js'
import type { ErrorResponseBody } from '../src/lib/errors.js'
import { captureLogs, createAuthHarness, legalDeclarations, offlineGuard, TEST_EPOCH, TEST_ORIGIN, testConfig, tokenFromEmail, type AuthHarness } from './helpers.js'

/**
 * OFFLINE: the policy is pure; the HTTP layer runs against the in-memory
 * store. Nothing here touches a database, a network or a real credential.
 */

const EMAIL = 'member@example.test'
const PASSWORD = 'a long and private passphrase'
const T0 = new Date('2026-12-01T00:00:00.000Z')
const T1 = new Date('2026-12-02T00:00:00.000Z')

const active = { status: 'active' } as const
const member = (role: 'mentor' | 'recruiter', status: 'pending' | 'approved' | 'suspended' | 'revoked') => ({
  role,
  status,
  requestedAt: T0,
  decidedAt: status === 'pending' ? null : T1,
})
const admin = (role: 'admin' | 'moderator', revoked = false) => ({ role, grantedAt: T0, revokedAt: revoked ? T1 : null })
const records = (memberRoles: AuthorizationRecords['memberRoles'] = [], adminRoles: AuthorizationRecords['adminRoles'] = []): AuthorizationRecords => ({ memberRoles, adminRoles })

describe('computeCapabilities (pure policy)', () => {
  it('runs under the offline network guard', () => {
    assert.equal(offlineGuard().installed, true)
  })

  it('grants nothing without role rows, whatever the category', () => {
    for (const category of ACCOUNT_CATEGORIES) {
      assert.deepEqual(computeCapabilities({ status: 'active', category } as { status: 'active' }, NO_AUTHORIZATION_RECORDS), [])
    }
  })

  it('member roles: only an approved row grants, and only its own capability', () => {
    for (const role of ACCOUNT_ROLE_NAMES) {
      for (const status of ACCOUNT_ROLE_STATUSES) {
        const granted = computeCapabilities(active, records([member(role, status)]))
        if (status === 'approved') assert.deepEqual(granted, [`${role}:access`], `${role} ${status}`)
        else assert.deepEqual(granted, [], `${role} ${status} must grant nothing`)
      }
    }
  })

  it('administrative roles: only an unrevoked row grants, and admin does not imply moderator', () => {
    for (const role of ADMIN_ROLE_NAMES) {
      assert.deepEqual(computeCapabilities(active, records([], [admin(role)])), [`${role}:access`])
      assert.deepEqual(computeCapabilities(active, records([], [admin(role, true)])), [])
    }
    assert.ok(!computeCapabilities(active, records([], [admin('admin')])).includes('moderator:access'))
    assert.ok(!computeCapabilities(active, records([], [admin('moderator')])).includes('admin:access'))
    assert.ok(!computeCapabilities(active, records([], [admin('admin')])).includes('mentor:access'))
  })

  it('denies every capability to a non-active account, even with every grant on record', () => {
    const everything = records(
      [member('mentor', 'approved'), member('recruiter', 'approved')],
      [admin('admin'), admin('moderator')],
    )
    for (const status of ACCOUNT_STATUSES) {
      const granted = computeCapabilities({ status }, everything)
      if (status === 'active') assert.deepEqual(granted, [...CAPABILITIES])
      else assert.deepEqual(granted, [], status)
    }
  })

  it('combines several grants independently, in a fixed order, without duplicates', () => {
    const granted = computeCapabilities(
      active,
      records(
        [member('recruiter', 'approved'), member('mentor', 'suspended'), member('recruiter', 'approved')],
        [admin('moderator'), admin('admin', true)],
      ),
    )
    assert.deepEqual(granted, ['recruiter:access', 'moderator:access'])
  })

  it('is independent of the registration category: a mentor-category account with a pending row has nothing, a student with an approved row has mentor access', () => {
    const pendingMentor = { status: 'active', category: 'mentor' } as const
    assert.deepEqual(computeCapabilities(pendingMentor, records([member('mentor', 'pending')])), [])
    const approvedStudent = { status: 'active', category: 'student' } as const
    assert.deepEqual(computeCapabilities(approvedStudent, records([member('mentor', 'approved')])), ['mentor:access'])
  })

  it('exposes a closed vocabulary and recognises nothing else', () => {
    assert.deepEqual([...CAPABILITIES], ['mentor:access', 'recruiter:access', 'admin:access', 'moderator:access'])
    for (const value of ['', 'admin', 'ADMIN:ACCESS', 'mentor', 'mentor:access ', null, undefined, 1, {}]) assert.equal(isCapability(value), false)
    for (const value of CAPABILITIES) assert.equal(isCapability(value), true)
  })

  it('serialises only the member\u2019s own role requests with status and dates: no reviewer, no administrative rows', () => {
    const granted: readonly Capability[] = ['mentor:access', 'admin:access']
    const shown = publicAuthorization(granted, records([member('mentor', 'approved'), member('recruiter', 'pending')], [admin('admin')]))
    assert.deepEqual(shown, {
      capabilities: ['mentor:access', 'admin:access'],
      roleRequests: [
        { role: 'mentor', status: 'approved', requestedAt: T0.toISOString(), decidedAt: T1.toISOString() },
        { role: 'recruiter', status: 'pending', requestedAt: T0.toISOString(), decidedAt: null },
      ],
    })
    const text = JSON.stringify(shown)
    assert.ok(!text.includes('decidedBy') && !text.includes('grantedAt') && !text.includes('adminRoles'))
    assert.deepEqual(publicAuthorization([], NO_AUTHORIZATION_RECORDS), { capabilities: [], roleRequests: [] })
  })
})

describe('authorization service', () => {
  it('reads the rows fresh and propagates a lookup failure instead of granting', async () => {
    const h = createAuthHarness()
    const account = h.store.seedAccount({ email: EMAIL, passwordHash: 'x' })
    const service = createAuthorizationService({ store: h.store })
    const current = { account, session: {} as never }
    assert.deepEqual((await service.current(current)).capabilities, [])
    h.store.setMemberRole(account.id, 'recruiter', 'approved')
    assert.deepEqual((await service.current(current)).capabilities, ['recruiter:access'])
    h.store.failAuthorizationWith = new Error('lookup failed (synthetic)')
    await assert.rejects(service.current(current), /lookup failed/)
    assert.deepEqual((await service.current(current)).capabilities, ['recruiter:access'], 'the failure was not cached')
  })
})

/* ------------------------------------------------------------------------ */
/* HTTP: GET /me and a capability-gated route                                 */
/* ------------------------------------------------------------------------ */

const BASE = '/api/v1/auth'
const errorOf = (res: Response) => (res.body as ErrorResponseBody).error

interface MeBody {
  account: { id: string; email: string; displayName: string; category: string; status: string; createdAt: string }
  session: { remembered: boolean; createdAt: string; expiresAt: string }
  authorization: { capabilities: string[]; roleRequests: Array<{ role: string; status: string; requestedAt: string; decidedAt: string | null }> }
}

/** The harness app plus a capability-gated test route built from the same module. */
function gatedHarness(): AuthHarness & { readonly gated: ReturnType<typeof request> } {
  const h = createAuthHarness()
  const logs = captureLogs()
  const app = createApp({
    config: testConfig({ appOrigin: TEST_ORIGIN }),
    logger: logs.logger,
    auth: h.module,
    configureTestRoutes: (express) => {
      const session = authenticate(h.module.sessions, h.module.cookies)
      express.get('/__test/mentor-area', session, requireCapability('mentor:access', h.module.authorization), (_req, res) => {
        res.status(200).json({ capabilities: res.locals.authorization?.capabilities })
      })
      express.get('/__test/admin-area', session, requireCapability('admin:access', h.module.authorization), (_req, res) => {
        res.status(200).json({ ok: true })
      })
    },
  })
  return { ...h, app, logs, gated: request(app) }
}

async function registerAndLogin(h: AuthHarness, category = 'student'): Promise<{ cookie: string; accountId: string }> {
  const agent = request(h.app)
  assert.equal((await agent.post(`${BASE}/register/start`).set('Origin', TEST_ORIGIN).send({ email: EMAIL })).status, 202)
  const token = tokenFromEmail(h.email.sent.at(-1)!.text)
  const complete = await agent.post(`${BASE}/register/complete`).set('Origin', TEST_ORIGIN).send({ token, displayName: 'Member One', category, password: PASSWORD, legal: legalDeclarations() })
  assert.equal(complete.status, 201)
  const login = await agent.post(`${BASE}/login`).set('Origin', TEST_ORIGIN).send({ email: EMAIL, password: PASSWORD, rememberMe: false })
  assert.equal(login.status, 200)
  const setCookie: unknown = login.headers['set-cookie']
  const header = Array.isArray(setCookie) ? (setCookie as string[]).find((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`)) : undefined
  assert.ok(header, 'session cookie expected')
  return { cookie: header.split(';')[0]!, accountId: (complete.body as { account: { id: string } }).account.id }
}

describe('GET /me authorization block', () => {
  it('keeps the existing account and session fields and adds the member\u2019s capabilities and role requests', async () => {
    const h = gatedHarness()
    const { cookie, accountId } = await registerAndLogin(h, 'mentor')
    const me = await request(h.app).get(`${BASE}/me`).set('Cookie', cookie)
    assert.equal(me.status, 200)
    const body = me.body as MeBody
    assert.deepEqual(Object.keys(body).sort(), ['account', 'authorization', 'legal', 'session'])
    assert.deepEqual(Object.keys(body.account).sort(), ['category', 'createdAt', 'displayName', 'email', 'id', 'picture', 'status'])
    assert.deepEqual(Object.keys(body.session).sort(), ['createdAt', 'expiresAt', 'remembered'])
    assert.equal(body.account.id, accountId)
    assert.equal(body.account.category, 'mentor')
    assert.deepEqual(body.authorization.capabilities, [], 'the mentor category grants nothing')
    assert.deepEqual(body.authorization.roleRequests, [{ role: 'mentor', status: 'pending', requestedAt: TEST_EPOCH.toISOString(), decidedAt: null }])
    assert.equal(me.headers['cache-control'], 'no-store')
    const text = JSON.stringify(body)
    assert.ok(!text.includes('decidedBy') && !text.includes('passwordHash') && !text.includes('termsVersion'))
  })

  it('reflects an approval, then a revocation, on the next call without a new login; a lookup failure answers 5xx', async () => {
    const h = gatedHarness()
    const { cookie, accountId } = await registerAndLogin(h, 'student')
    const me = () => request(h.app).get(`${BASE}/me`).set('Cookie', cookie)
    assert.deepEqual(((await me()).body as MeBody).authorization, { capabilities: [], roleRequests: [] })
    h.store.setMemberRole(accountId, 'recruiter', 'approved')
    h.store.setAdminRole(accountId, 'moderator')
    assert.deepEqual(((await me()).body as MeBody).authorization.capabilities, ['recruiter:access', 'moderator:access'])
    h.store.setMemberRole(accountId, 'recruiter', 'revoked')
    h.store.setAdminRole(accountId, 'moderator', true)
    const after = (await me()).body as MeBody
    assert.deepEqual(after.authorization.capabilities, [])
    assert.equal(after.authorization.roleRequests[0]!.status, 'revoked')
    h.store.failAuthorizationWith = new Error('synthetic lookup failure')
    const failed = await me()
    assert.ok(failed.status >= 500, `fails closed, got ${failed.status}`)
    assert.ok(!JSON.stringify(failed.body).includes('synthetic'), 'the failure text is not exposed')
  })
})

describe('requireCapability middleware', () => {
  it('answers 401 without a session and 403 with a session that lacks the capability, 200 with it', async () => {
    const h = gatedHarness()
    const anonymous = await h.gated.get('/__test/mentor-area')
    assert.equal(anonymous.status, 401)
    assert.equal(errorOf(anonymous).code, AUTH_ERROR_CODES.authenticationRequired)
    const stale = await h.gated.get('/__test/mentor-area').set('Cookie', `${SESSION_COOKIE_NAME}=not-a-real-token`)
    assert.equal(stale.status, 401)

    const { cookie, accountId } = await registerAndLogin(h, 'mentor')
    const pending = await h.gated.get('/__test/mentor-area').set('Cookie', cookie)
    assert.equal(pending.status, 403, 'a pending mentor request is not access')
    assert.equal(errorOf(pending).code, AUTH_ERROR_CODES.forbidden)
    assert.ok(!JSON.stringify(pending.body).includes('mentor'), 'the message does not name the capability')

    h.store.setMemberRole(accountId, 'mentor', 'approved')
    const approved = await h.gated.get('/__test/mentor-area').set('Cookie', cookie)
    assert.equal(approved.status, 200)
    assert.deepEqual(approved.body, { capabilities: ['mentor:access'] })
    assert.equal((await h.gated.get('/__test/admin-area').set('Cookie', cookie)).status, 403, 'a different capability is not enough')

    for (const status of ['suspended', 'revoked', 'pending'] as const) {
      h.store.setMemberRole(accountId, 'mentor', status)
      assert.equal((await h.gated.get('/__test/mentor-area').set('Cookie', cookie)).status, 403, `${status} on the next request, no logout`)
    }
  })

  it('denies a suspended account even with an approved role, and fails closed on a lookup failure', async () => {
    const h = gatedHarness()
    const { cookie, accountId } = await registerAndLogin(h)
    h.store.setMemberRole(accountId, 'mentor', 'approved')
    assert.equal((await h.gated.get('/__test/mentor-area').set('Cookie', cookie)).status, 200)
    h.store.failAuthorizationWith = new Error('synthetic lookup failure')
    const failed = await h.gated.get('/__test/mentor-area').set('Cookie', cookie)
    assert.ok(failed.status >= 500 && failed.status !== 200, `fails closed, got ${failed.status}`)
    assert.ok(!JSON.stringify(failed.body).includes('synthetic'))
    h.store.setStatus(accountId, 'suspended')
    const suspended = await h.gated.get('/__test/mentor-area').set('Cookie', cookie)
    assert.equal(suspended.status, 401, 'the session of a non-active account is no longer valid at all')
  })

  it('refuses to be built with an unknown capability', () => {
    const h = createAuthHarness()
    assert.throws(() => requireCapability('root:access' as Capability, h.module.authorization), RangeError)
    assert.throws(() => requireCapability('' as Capability, h.module.authorization), RangeError)
  })
})
