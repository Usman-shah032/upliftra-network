import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { ApiError, NetworkError } from '../src/lib/auth/api.ts'
import { createAuthController } from '../src/lib/auth/controller.ts'
import { afterRegistration, switchToNewAccount } from '../src/lib/auth/registrationCompletion.ts'
import { createFakeApi, sampleDeclarations, sampleUser } from './support/fakeApi.ts'

describe('registration completion while another account is signed in', () => {
  it('sends an anonymous visitor straight to sign-in and a signed-in one to the choice', () => {
    assert.equal(afterRegistration('anonymous'), 'sign-in')
    assert.equal(afterRegistration('unavailable'), 'sign-in')
    assert.equal(afterRegistration('loading'), 'sign-in')
    assert.equal(afterRegistration('authenticated'), 'choose')
  })

  it('never ends the existing session on its own: completing registration calls no logout', async () => {
    const { api, calls } = createFakeApi({
      me: async () => sampleUser,
      registerComplete: async () => ({ ...sampleUser.account, id: 'new', email: 'new.person@example.test' }),
    })
    const auth = createAuthController(api)
    await auth.restore()

    const account = await api.registerComplete({ token: 'x', displayName: 'New Person', category: 'student', password: 'a long enough password', legal: sampleDeclarations })
    const next = afterRegistration(auth.getState().status)

    assert.equal(account.email, 'new.person@example.test')
    assert.equal(next, 'choose')
    assert.equal(auth.getState().status, 'authenticated', 'the current session is untouched')
    assert.ok(!calls.some((call) => call.method === 'logout' || call.method === 'logoutAll'), 'no sign-out was issued')
  })

  it('signs out only when the person chooses to switch, and reports success', async () => {
    const { api, calls } = createFakeApi({ me: async () => sampleUser, logout: async () => undefined })
    const auth = createAuthController(api)
    await auth.restore()

    const result = await switchToNewAccount(auth.logout)

    assert.deepEqual(result, { kind: 'signed-out' })
    assert.equal(calls.filter((call) => call.method === 'logout').length, 1)
    assert.equal(auth.getState().status, 'anonymous')
  })

  it('handles a failed sign-out safely: no throw, a message, and no account left on screen', async () => {
    const { api } = createFakeApi({ me: async () => sampleUser, logout: async () => Promise.reject(new NetworkError()) })
    const auth = createAuthController(api)
    await auth.restore()

    const result = await switchToNewAccount(auth.logout)

    assert.equal(result.kind, 'failed')
    assert.ok(result.kind === 'failed' && /could not be reached/.test(result.message))
    assert.equal(auth.getState().status, 'anonymous', 'the local session is cleared so the old account is not shown as signed in')
  })

  it('treats a session that already expired as signed out', async () => {
    const { api } = createFakeApi({
      me: async () => sampleUser,
      logout: async () => Promise.reject(new ApiError(401, 'AUTHENTICATION_REQUIRED', 'Sign in to continue.')),
    })
    const auth = createAuthController(api)
    await auth.restore()

    assert.deepEqual(await switchToNewAccount(auth.logout), { kind: 'signed-out' })
    assert.equal(auth.getState().status, 'anonymous')
  })

  it('never surfaces backend text in the failure message', async () => {
    const result = await switchToNewAccount(() => Promise.reject(new ApiError(500, 'INTERNAL', 'SECRET-SERVER-TEXT')))
    assert.equal(result.kind, 'failed')
    assert.ok(result.kind === 'failed' && !result.message.includes('SECRET-SERVER-TEXT'))
  })
})
