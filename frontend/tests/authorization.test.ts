import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { createAuthApi, parseAuthorization, type FetchLike } from '../src/lib/auth/api.ts'
import { createAuthController } from '../src/lib/auth/controller.ts'
import { findRoleRequest, guardCapability, hasCapability } from '../src/lib/auth/guards.ts'
import { authReducer, initialAuthState } from '../src/lib/auth/state.ts'
import { createFakeApi, deferred, sampleUser } from './support/fakeApi.ts'

const pendingMentor = { role: 'mentor' as const, status: 'pending' as const, requestedAt: '2026-12-01T10:00:00.000Z', decidedAt: null }
const approvedMentor = { ...pendingMentor, status: 'approved' as const, decidedAt: '2026-12-10T10:00:00.000Z' }

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

describe('authorization contract from GET /me', () => {
  it('keeps the additive authorization object and drops words outside the vocabulary', () => {
    assert.deepEqual(parseAuthorization({ capabilities: ['mentor:access', 'root:access'], roleRequests: [pendingMentor, { role: 'admin', status: 'pending', requestedAt: 'x', decidedAt: null }] }), {
      capabilities: ['mentor:access'],
      roleRequests: [pendingMentor],
    })
    assert.equal(parseAuthorization(undefined), null)
    assert.equal(parseAuthorization({ capabilities: 'all' }), null)
  })

  it('the API client reads it from GET /me and reports null after POST /login, whose answer has none', async () => {
    const responses = [
      jsonResponse(200, { account: sampleUser.account, session: sampleUser.session, authorization: { capabilities: ['recruiter:access'], roleRequests: [] } }),
      jsonResponse(200, { account: sampleUser.account, session: sampleUser.session }),
    ]
    const fetch: FetchLike = async () => responses.shift()!
    const api = createAuthApi({ fetch })
    const me = await api.me()
    assert.deepEqual(me.authorization, { capabilities: ['recruiter:access'], roleRequests: [] })
    const login = await api.login({ email: 'a@b.test', password: 'x', rememberMe: false })
    assert.equal(login.authorization, null)
  })

  it('the controller carries the authorization into the authenticated state', async () => {
    const withAccess = { ...sampleUser, authorization: { capabilities: ['mentor:access' as const], roleRequests: [approvedMentor] } }
    const auth = createAuthController(createFakeApi({ me: async () => withAccess }).api)
    await auth.restore()
    assert.deepEqual(auth.getState().authorization, withAccess.authorization)
  })

  it('after a login the authorization is unknown until the next GET /me, which a refresh supplies', async () => {
    const afterLogin = { ...sampleUser, authorization: null }
    const { api } = createFakeApi({ login: async () => afterLogin, me: async () => sampleUser })
    const auth = createAuthController(api)
    await auth.login({ email: 'a@b.test', password: 'x', rememberMe: false })
    assert.equal(auth.getState().status, 'authenticated')
    assert.equal(auth.getState().authorization, null)
    await auth.restore()
    assert.deepEqual(auth.getState().authorization, { capabilities: [], roleRequests: [] })
  })
})

describe('capability guard', () => {
  const grant = { capabilities: ['mentor:access' as const], roleRequests: [approvedMentor] }

  it('follows the protected guard first: wait, redirect to sign-in, unavailable', () => {
    assert.deepEqual(guardCapability('loading', null, 'mentor:access', '/portal/mentor'), { kind: 'wait' })
    assert.deepEqual(guardCapability('anonymous', null, 'mentor:access', '/portal/mentor'), { kind: 'redirect', to: '/login?next=%2Fportal%2Fmentor' })
    assert.deepEqual(guardCapability('unavailable', null, 'mentor:access', '/portal/mentor'), { kind: 'unavailable' })
  })

  it('asks for a refresh while the authorization is unknown, renders with the capability, otherwise shows the request', () => {
    assert.deepEqual(guardCapability('authenticated', null, 'mentor:access', '/portal/mentor'), { kind: 'refresh' })
    assert.deepEqual(guardCapability('authenticated', grant, 'mentor:access', '/portal/mentor'), { kind: 'render' })
    assert.deepEqual(guardCapability('authenticated', grant, 'recruiter:access', '/portal/recruiter'), { kind: 'forbidden', request: null })
    assert.deepEqual(guardCapability('authenticated', { capabilities: [], roleRequests: [pendingMentor] }, 'mentor:access', '/portal/mentor'), {
      kind: 'forbidden',
      request: pendingMentor,
    })
  })

  it('reports every actual request status without granting anything', () => {
    for (const status of ['pending', 'approved', 'suspended', 'revoked'] as const) {
      const request = { ...pendingMentor, status }
      const decision = guardCapability('authenticated', { capabilities: [], roleRequests: [request] }, 'mentor:access', '/portal/mentor')
      assert.deepEqual(decision, { kind: 'forbidden', request })
    }
  })

  it('never infers a capability from the category or from another role', () => {
    const mentorByCategory = { ...sampleUser.account, category: 'mentor' as const }
    void mentorByCategory
    assert.equal(hasCapability({ capabilities: [], roleRequests: [pendingMentor] }, 'mentor:access'), false)
    assert.equal(hasCapability({ capabilities: ['admin:access'], roleRequests: [] }, 'mentor:access'), false)
    assert.equal(hasCapability(null, 'mentor:access'), false)
    assert.equal(findRoleRequest({ capabilities: [], roleRequests: [pendingMentor] }, 'recruiter'), null)
    assert.deepEqual(findRoleRequest({ capabilities: [], roleRequests: [pendingMentor, { ...pendingMentor, role: 'recruiter' }] }, 'mentor'), pendingMentor)
  })
})

describe('auth state: account updates from the profile editor', () => {
  it('replaces the account summary for the same account and keeps session and authorization', () => {
    const signedIn = authReducer(initialAuthState, { type: 'signed_in', ...sampleUser })
    const renamed = authReducer(signedIn, { type: 'account_updated', account: { ...sampleUser.account, displayName: 'Renamed Person' } })
    assert.equal(renamed.account?.displayName, 'Renamed Person')
    assert.equal(renamed.session, signedIn.session)
    assert.equal(renamed.authorization, signedIn.authorization)
    const other = authReducer(signedIn, { type: 'account_updated', account: { ...sampleUser.account, id: 'someone-else', displayName: 'X' } })
    assert.equal(other, signedIn, 'another account id is ignored')
    assert.equal(authReducer(initialAuthState, { type: 'account_updated', account: sampleUser.account }), initialAuthState)
  })

  it('the controller publishes a display-name change without a logout or a new GET /me', async () => {
    const { api, calls } = createFakeApi({ me: async () => sampleUser })
    const auth = createAuthController(api)
    await auth.restore()
    let notified = 0
    auth.subscribe(() => {
      notified += 1
    })
    auth.updateAccount({ displayName: 'Renamed Person' })
    assert.equal(auth.getState().status, 'authenticated')
    assert.equal(auth.getState().account?.displayName, 'Renamed Person')
    assert.equal(auth.getState().account?.email, sampleUser.account.email)
    assert.equal(notified, 1)
    assert.equal(calls.filter((call) => call.method === 'me').length, 1)
  })

  it('a pending restore is not confused by an update, and nothing is updated while anonymous', async () => {
    const slow = deferred<typeof sampleUser>()
    const auth = createAuthController(createFakeApi({ me: () => slow.promise }).api)
    const restore = auth.restore()
    auth.updateAccount({ displayName: 'Nobody' })
    assert.equal(auth.getState().status, 'loading')
    slow.resolve(sampleUser)
    await restore
    assert.equal(auth.getState().account?.displayName, 'Test User')
  })
})
