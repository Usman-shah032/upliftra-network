import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { createAuthController } from '../src/lib/auth/controller.ts'
import { createProfileController } from '../src/lib/profile/controller.ts'
import { createFakeApi, deferred, flush, sampleUser } from './support/fakeApi.ts'
import { callsTo, createFakeProfileApi, emptyProfile, fullProfile, profileUnauthenticated } from './support/fakeProfileApi.ts'

/**
 * The provider's effect is `setup: load(); cleanup: detach()`. React runs
 * it once in production and, in development under StrictMode, as
 * setup → cleanup → setup on the very same controller. These tests drive
 * the controller through exactly those sequences.
 */
describe('profile lifecycle: the provider effect under a development replay', () => {
  it('setup, cleanup, setup ends with a live read and a ready profile (the Step E defect)', async () => {
    const signals: AbortSignal[] = []
    const { api, calls } = createFakeProfileApi({
      get: (signal) =>
        new Promise((resolve, reject) => {
          signals.push(signal!)
          signal!.addEventListener('abort', () => reject(signal!.reason))
          setTimeout(() => resolve(fullProfile), 0)
        }),
    })
    const profile = createProfileController(api)

    const first = profile.load() // setup
    profile.detach() // cleanup
    const second = profile.load() // setup again
    await Promise.all([first, second])

    assert.equal(callsTo(calls, 'get').length, 2, 'the replayed setup starts a new request')
    assert.ok(signals[0]!.aborted, 'the first request was cancelled by the cleanup')
    assert.ok(!signals[1]!.aborted, 'the second request runs to completion')
    assert.equal(profile.getState().status, 'ready')
    assert.deepEqual(profile.getState().data, fullProfile)
  })

  it('the cancelled first answer can never overwrite the second one, whichever arrives last', async () => {
    const slowFirst = deferred<typeof emptyProfile>()
    let reads = 0
    const { api } = createFakeProfileApi({
      get: () => {
        reads += 1
        return reads === 1 ? slowFirst.promise : Promise.resolve(fullProfile)
      },
    })
    const profile = createProfileController(api)

    const first = profile.load()
    profile.detach()
    await profile.load()
    assert.deepEqual(profile.getState().data, fullProfile)

    slowFirst.resolve(emptyProfile) // the fake ignores the abort and answers late
    await first
    assert.deepEqual(profile.getState().data, fullProfile, 'the stale answer was discarded')
  })

  it('a cleanup with no setup after it (the provider is really gone) leaves idle, not loading, and no request behind', async () => {
    const never = deferred<typeof fullProfile>()
    const { api, calls } = createFakeProfileApi({ get: () => never.promise })
    const profile = createProfileController(api)

    const pending = profile.load()
    assert.equal(profile.getState().status, 'loading')
    profile.detach()
    assert.equal(profile.getState().status, 'idle', 'nothing is loading once the read is cancelled')
    never.resolve(fullProfile)
    await pending
    assert.equal(profile.getState().status, 'idle')
    assert.equal(callsTo(calls, 'get').length, 1)
  })

  it('a cleanup after the profile is ready keeps the data until the controller is replaced', async () => {
    const profile = createProfileController(createFakeProfileApi({ get: async () => fullProfile }).api)
    await profile.load()
    profile.detach()
    assert.equal(profile.getState().status, 'ready', 'a replayed effect must not blank a loaded profile')
    await profile.load()
    assert.equal(profile.getState().status, 'ready')
  })

  it('a failed first read after the replay is a recoverable unavailable state, and the retry loads', async () => {
    let reads = 0
    const { api } = createFakeProfileApi({
      get: async () => {
        reads += 1
        if (reads <= 2) throw new TypeError('Failed to fetch')
        return fullProfile
      },
    })
    const profile = createProfileController(api)
    const first = profile.load()
    profile.detach()
    await Promise.all([first, profile.load()])
    const failed = profile.getState()
    assert.equal(failed.status, 'unavailable')
    assert.equal(failed.status === 'unavailable' && failed.failure, 'unexpected')
    await profile.load() // the "Try again" button
    assert.equal(profile.getState().status, 'ready')
  })
})

describe('profile lifecycle: session restore and login', () => {
  it('the profile read starts once the restored session names an account, and completes', async () => {
    const auth = createAuthController(createFakeApi({ me: async () => sampleUser }).api)
    const { api, calls } = createFakeProfileApi({ get: async () => fullProfile })
    const profile = createProfileController(api, { onSessionEnded: auth.markSignedOut })

    // Before the restore answers the provider has no account id and starts nothing.
    assert.equal(auth.getState().status, 'loading')
    assert.equal(callsTo(calls, 'get').length, 0)

    await auth.restore()
    assert.equal(auth.getState().status, 'authenticated')
    // The provider mounts for this account: setup, cleanup, setup in development.
    const first = profile.load()
    profile.detach()
    await Promise.all([first, profile.load()])

    assert.equal(profile.getState().status, 'ready')
    assert.equal(callsTo(calls, 'get').length, 2)
  })

  it('after a login the read starts even though the login answer carried no authorization', async () => {
    const afterLogin = { ...sampleUser, authorization: null }
    const auth = createAuthController(createFakeApi({ login: async () => afterLogin, me: async () => sampleUser }).api)
    await auth.login({ email: 'a@b.test', password: 'x', rememberMe: false })
    assert.equal(auth.getState().authorization, null)

    const { api, calls } = createFakeProfileApi({ get: async () => fullProfile })
    const profile = createProfileController(api, { onSessionEnded: auth.markSignedOut })
    const first = profile.load()
    profile.detach()
    await Promise.all([first, profile.load()])
    assert.equal(profile.getState().status, 'ready')

    // The portal's one-time authorization refresh keeps the session authenticated
    // (the provider stays mounted) and does not touch the profile.
    await auth.restore()
    assert.equal(auth.getState().status, 'authenticated')
    assert.deepEqual(auth.getState().authorization, { capabilities: [], roleRequests: [] })
    assert.equal(profile.getState().status, 'ready')
    assert.equal(callsTo(calls, 'get').length, 2)
  })
})

describe('profile lifecycle: logout and account switch stay isolated', () => {
  it('a detached controller applies nothing from a write that answers late and starts no re-read', async () => {
    const slowWrite = deferred<typeof fullProfile>()
    const { api, calls } = createFakeProfileApi({ get: async () => fullProfile, updateHead: () => slowWrite.promise })
    const profile = createProfileController(api)
    await profile.load()
    const write = profile.updateHead({ headline: 'Changed' })
    profile.detach() // logout while the save is in flight
    slowWrite.resolve({ ...fullProfile, profile: { ...fullProfile.profile, headline: 'Changed' } })
    await write
    await flush()
    assert.equal(profile.getState().data?.profile.headline, fullProfile.profile.headline, 'not applied')
    assert.equal(callsTo(calls, 'get').length, 1, 'no re-read')
  })

  it('a 401 that answers a detached controller does not end the session that started since', async () => {
    const auth = createAuthController(createFakeApi({ me: async () => sampleUser }).api)
    await auth.restore()
    const slowWrite = deferred<never>()
    const { api } = createFakeProfileApi({ get: async () => fullProfile, updateHead: () => slowWrite.promise })
    const old = createProfileController(api, { onSessionEnded: auth.markSignedOut })
    await old.load()
    const write = old.updateHead({ headline: 'x' })

    old.detach() // the person signed out; the old controller is gone from the tree
    await auth.restore() // and signed in again (a new controller would be created for the account)
    assert.equal(auth.getState().status, 'authenticated')

    slowWrite.reject(profileUnauthenticated())
    await assert.rejects(write)
    assert.equal(auth.getState().status, 'authenticated', 'the stale 401 was not reported')
    assert.notEqual(old.getState().status, 'signed-out')
  })

  it('a replaced controller never reloads on its own; the new one starts from nothing', async () => {
    const first = createProfileController(createFakeProfileApi({ get: async () => fullProfile }).api)
    await first.load()
    first.detach()
    await assert.rejects(first.addEducation({ institution: 'x', qualification: 'y', startYear: 2020 }))

    const second = createProfileController(createFakeProfileApi({ get: async () => emptyProfile }).api)
    assert.equal(second.getState().status, 'idle')
    await second.load()
    assert.deepEqual(second.getState().data, emptyProfile)
    assert.deepEqual(first.getState().data, fullProfile, 'the old controller is untouched and unobserved')
  })
})
