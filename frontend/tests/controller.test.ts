import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { ApiError, NetworkError } from '../src/lib/auth/api.ts'
import { createAuthController } from '../src/lib/auth/controller.ts'
import { createFakeApi, deferred, flush, sampleUser, unauthenticated } from './support/fakeApi.ts'

describe('auth controller: session restore', () => {
  it('starts loading and becomes authenticated when GET /me succeeds', async () => {
    const { api, calls } = createFakeApi({ me: async () => sampleUser })
    const auth = createAuthController(api)
    assert.equal(auth.getState().status, 'loading')

    await auth.restore()

    assert.equal(auth.getState().status, 'authenticated')
    assert.deepEqual(auth.getState().account, sampleUser.account)
    assert.equal(calls.filter((call) => call.method === 'me').length, 1)
  })

  it('becomes anonymous on 401 and unavailable on a network failure', async () => {
    const anonymous = createAuthController(createFakeApi({ me: async () => Promise.reject(unauthenticated()) }).api)
    await anonymous.restore()
    assert.equal(anonymous.getState().status, 'anonymous')

    const offline = createAuthController(createFakeApi({ me: async () => Promise.reject(new NetworkError()) }).api)
    await offline.restore()
    assert.equal(offline.getState().status, 'unavailable')

    const serverError = createAuthController(
      createFakeApi({ me: async () => Promise.reject(new ApiError(503, 'SERVER_BUSY', 'Busy.')) }).api,
    )
    await serverError.restore()
    assert.equal(serverError.getState().status, 'unavailable')
  })

  it('notifies subscribers once per change and stops after unsubscribe', async () => {
    const auth = createAuthController(createFakeApi({ me: async () => sampleUser }).api)
    let notified = 0
    const unsubscribe = auth.subscribe(() => {
      notified += 1
    })

    await auth.restore()
    assert.equal(notified, 1, 'loading → authenticated is one change (restore_started is a no-op while loading)')

    unsubscribe()
    auth.markSignedOut()
    assert.equal(notified, 1)
    assert.equal(auth.getState().status, 'anonymous')
  })

  it('a second restore cancels the first and only the newest answer is applied', async () => {
    const first = deferred<typeof sampleUser>()
    const signals: AbortSignal[] = []
    let count = 0
    const { api } = createFakeApi({
      me: (signal) => {
        signals.push(signal!)
        count += 1
        return count === 1 ? first.promise : Promise.reject(unauthenticated())
      },
    })
    const auth = createAuthController(api)

    const slow = auth.restore()
    await auth.restore()
    assert.ok(signals[0]!.aborted, 'the superseded request was aborted')
    assert.equal(auth.getState().status, 'anonymous')

    first.resolve(sampleUser)
    await slow
    assert.equal(auth.getState().status, 'anonymous', 'the stale success did not overwrite the newer answer')
  })

  it('dispose() aborts the restore in flight and ignores its answer', async () => {
    const pending = deferred<typeof sampleUser>()
    const signals: AbortSignal[] = []
    const { api } = createFakeApi({
      me: (signal) => {
        signals.push(signal!)
        return pending.promise
      },
    })
    const auth = createAuthController(api)

    const restoring = auth.restore()
    auth.dispose()
    assert.ok(signals[0]!.aborted)
    pending.resolve(sampleUser)
    await restoring

    assert.equal(auth.getState().status, 'loading')
  })

  it('refresh from the unavailable state goes back through loading', async () => {
    let attempt = 0
    const { api } = createFakeApi({
      me: async () => {
        attempt += 1
        if (attempt === 1) throw new NetworkError()
        return sampleUser
      },
    })
    const auth = createAuthController(api)
    const seen: string[] = []
    auth.subscribe(() => seen.push(auth.getState().status))

    await auth.restore()
    await auth.restore()

    assert.deepEqual(seen, ['unavailable', 'loading', 'authenticated'])
  })

  it('a restore that never answers times out into the unavailable state', async () => {
    const { api } = createFakeApi({
      me: (signal) =>
        new Promise((_resolve, reject) => {
          signal!.addEventListener('abort', () => reject(signal!.reason))
        }),
    })
    const auth = createAuthController(api, { restoreTimeoutMs: 20 })

    await auth.restore()

    assert.equal(auth.getState().status, 'unavailable')
  })

  it('a background refresh failure keeps a confirmed session', async () => {
    let attempt = 0
    const { api } = createFakeApi({
      me: async () => {
        attempt += 1
        if (attempt === 1) return sampleUser
        throw new NetworkError()
      },
    })
    const auth = createAuthController(api)

    await auth.restore()
    await auth.restore()

    assert.equal(auth.getState().status, 'authenticated')
  })
})

describe('auth controller: login', () => {
  it('publishes the account after a successful login and returns it', async () => {
    const { api, calls } = createFakeApi({ me: async () => Promise.reject(unauthenticated()), login: async () => sampleUser })
    const auth = createAuthController(api)
    await auth.restore()

    const user = await auth.login({ email: sampleUser.account.email, password: 'secret-long-password', rememberMe: true })

    assert.deepEqual(user, sampleUser)
    assert.equal(auth.getState().status, 'authenticated')
    assert.deepEqual(calls.at(-1)?.args[0], { email: sampleUser.account.email, password: 'secret-long-password', rememberMe: true })
  })

  it('a login that finishes while a restore is in flight wins over the stale 401', async () => {
    const slowMe = deferred<typeof sampleUser>()
    const { api } = createFakeApi({ me: () => slowMe.promise, login: async () => sampleUser })
    const auth = createAuthController(api)

    const restoring = auth.restore()
    await auth.login({ email: sampleUser.account.email, password: 'x', rememberMe: false })
    assert.equal(auth.getState().status, 'authenticated')

    slowMe.reject(unauthenticated())
    await restoring
    assert.equal(auth.getState().status, 'authenticated', 'the stale 401 was ignored')
  })

  it('a failed login while a restore was cancelled does not leave the state loading', async () => {
    const never = deferred<typeof sampleUser>()
    const failure = new ApiError(401, 'INVALID_CREDENTIALS', 'Incorrect.')
    const { api } = createFakeApi({ me: () => never.promise, login: async () => Promise.reject(failure) })
    const auth = createAuthController(api)

    const restoring = auth.restore()
    assert.equal(auth.getState().status, 'loading')
    await assert.rejects(auth.login({ email: 'a@b.test', password: 'x', rememberMe: false }), (error) => error === failure)

    assert.equal(auth.getState().status, 'unavailable', 'the cancelled restore cannot answer, so the state resolves')
    never.resolve(sampleUser)
    await restoring
    assert.equal(auth.getState().status, 'unavailable', 'the cancelled restore answer is ignored')
  })

  it('a failed login leaves the state untouched and rethrows', async () => {
    const failure = new ApiError(401, 'INVALID_CREDENTIALS', 'Incorrect.')
    const { api } = createFakeApi({ me: async () => Promise.reject(unauthenticated()), login: async () => Promise.reject(failure) })
    const auth = createAuthController(api)
    await auth.restore()

    await assert.rejects(auth.login({ email: 'a@b.test', password: 'x', rememberMe: false }), (error) => error === failure)
    assert.equal(auth.getState().status, 'anonymous')
  })
})

describe('auth controller: logout', () => {
  async function signedIn(overrides: Parameters<typeof createFakeApi>[0]) {
    const fake = createFakeApi({ me: async () => sampleUser, ...overrides })
    const auth = createAuthController(fake.api)
    await auth.restore()
    assert.equal(auth.getState().status, 'authenticated')
    return { auth, calls: fake.calls }
  }

  it('logout calls the backend and clears the account', async () => {
    const { auth, calls } = await signedIn({ logout: async () => undefined })

    await auth.logout()

    assert.equal(auth.getState().status, 'anonymous')
    assert.equal(auth.getState().account, null)
    assert.ok(calls.some((call) => call.method === 'logout'))
  })

  it('logoutAll calls the logout-all route', async () => {
    const { auth, calls } = await signedIn({ logoutAll: async () => undefined })

    await auth.logoutAll()

    assert.equal(auth.getState().status, 'anonymous')
    assert.ok(calls.some((call) => call.method === 'logoutAll'))
  })

  it('a 401 during logout counts as already signed out and does not throw', async () => {
    const { auth } = await signedIn({ logout: async () => Promise.reject(unauthenticated()) })

    await auth.logout()

    assert.equal(auth.getState().status, 'anonymous')
  })

  it('a network failure during logout clears the local state but is reported', async () => {
    const { auth } = await signedIn({ logout: async () => Promise.reject(new NetworkError()) })

    await assert.rejects(auth.logout(), (error) => error instanceof NetworkError)
    assert.equal(auth.getState().status, 'anonymous')
  })

  it('markSignedOut applies an externally noticed 401 immediately', async () => {
    const { auth } = await signedIn({})

    auth.markSignedOut()

    assert.equal(auth.getState().status, 'anonymous')
    await flush()
    assert.equal(auth.getState().status, 'anonymous')
  })
})
