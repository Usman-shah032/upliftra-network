import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { ApiError, NetworkError, type FetchLike } from '../src/lib/api/client.ts'
import { createAuthApi, isAccount, isAccountPicture, withPicture } from '../src/lib/auth/api.ts'
import { createAuthController } from '../src/lib/auth/controller.ts'
import { authReducer } from '../src/lib/auth/state.ts'
import { PROFILE_API_BASE, createProfileApi } from '../src/lib/profile/api.ts'
import { isPictureResponse, isProfileData, isProfileHead } from '../src/lib/profile/contracts.ts'
import { createProfileController } from '../src/lib/profile/controller.ts'
import { PICTURE_NOT_FOUND_MESSAGE, describeProfileError, isPictureNotFound, profileFieldErrorsFrom } from '../src/lib/profile/errors.ts'
import {
  PICTURE_INPUT_ACCEPT,
  PICTURE_SELECTION_MESSAGES,
  PROFILE_PICTURE_PATH,
  checkPictureDimensions,
  checkPictureSelection,
  isPictureAcceptedType,
  profilePictureUrl,
} from '../src/lib/profile/picture.ts'
import { initialProfileState, profileReducer } from '../src/lib/profile/state.ts'
import { PICTURE_ACCEPTED_TYPES, PROFILE_PICTURE_LIMITS } from '../src/lib/profile/types.ts'
import { createFakeApi, deferred, flush, sampleUser } from './support/fakeApi.ts'
import {
  callsTo,
  createFakeProfileApi,
  createStatefulProfileApi,
  emptyProfile,
  fullProfile,
  pictureInvalid,
  pictureNotFound,
  profileUnauthenticated,
  replacedPicture,
  samplePicture,
  storageUnavailable,
} from './support/fakeProfileApi.ts'

/**
 * The profile picture on the frontend: the contract (a version and a
 * timestamp on the account and the profile head, nothing else), the two
 * mutations over the shared client (raw bytes, never JSON or multipart),
 * the address an avatar loads from, the checks run in the browser before
 * anything is sent, the controller's rules (applied from the backend's
 * answer only, reported to the account summary, stale reads discarded,
 * a vanished picture cleared and re-read), and the messages shown.
 */

type Recorded = { input: string; init: RequestInit }

function jsonResponse(status: number, body?: unknown, headers: Record<string, string> = {}): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } })
}

function recordingFetch(...responses: Array<Response | Error>) {
  const requests: Recorded[] = []
  const fetch: FetchLike = async (input, init) => {
    requests.push({ input, init })
    const next = responses.shift()
    if (next === undefined) throw new Error('no response queued')
    if (next instanceof Error) throw next
    return next
  }
  return { fetch, requests }
}

const headersOf = (request: Recorded) => request.init.headers as Record<string, string>
const png = (bytes = 2048) => new Blob([new Uint8Array(bytes).fill(0x89)], { type: 'image/png' })

describe('profile picture: contract', () => {
  it('a picture summary is exactly a 32-hex version and a timestamp; the account and the head carry it or null', () => {
    assert.equal(isAccountPicture(samplePicture), true)
    assert.equal(isAccountPicture(null), false)
    assert.equal(isAccountPicture({ version: 'latest', updatedAt: samplePicture.updatedAt }), false)
    assert.equal(isAccountPicture({ version: samplePicture.version.toUpperCase(), updatedAt: samplePicture.updatedAt }), false)
    assert.equal(isAccountPicture({ version: samplePicture.version }), false)
    assert.equal(isAccountPicture({ ...samplePicture, url: 'https://storage.example/x.jpg' }), true, 'extra keys are ignored, never used')

    assert.equal(isAccount(sampleUser.account), true)
    assert.equal(isAccount({ ...sampleUser.account, picture: samplePicture }), true)
    const { picture: _dropped, ...withoutPicture } = sampleUser.account
    void _dropped
    assert.equal(isAccount(withoutPicture), true, 'absent is tolerated (a backend from before the field) and read as null')
    assert.deepEqual(withPicture(withoutPicture).picture, null)
    assert.deepEqual(withPicture({ ...sampleUser.account, picture: samplePicture }).picture, samplePicture)
    assert.equal(isAccount({ ...sampleUser.account, picture: 'none' }), false)
    assert.equal(isAccount({ ...sampleUser.account, picture: {} }), false)

    assert.equal(isProfileHead(fullProfile.profile), true)
    assert.equal(isProfileHead(emptyProfile.profile), true)
    assert.equal(isProfileHead({ ...emptyProfile.profile, picture: undefined }), true, 'absent is tolerated and read as null by the client')
    assert.equal(isProfileHead({ ...emptyProfile.profile, picture: { version: 'x', updatedAt: 'y' } }), false)
    assert.equal(isProfileData(fullProfile), true)
    assert.equal(isPictureResponse({ picture: samplePicture }), true)
    assert.equal(isPictureResponse({ picture: null }), false, 'an upload always answers with a picture')
    assert.equal(isPictureResponse({}), false)
  })

  it('the auth and profile clients read a missing picture field as null, so a backend from before the field still signs people in', async () => {
    const { picture: _dropped, ...withoutPicture } = sampleUser.account
    void _dropped
    const { fetch } = recordingFetch(jsonResponse(200, { ...sampleUser, account: withoutPicture }))
    assert.equal((await createAuthApi({ fetch }).me()).account.picture, null)
    const login = recordingFetch(jsonResponse(200, { account: withoutPicture, session: sampleUser.session }))
    assert.equal((await createAuthApi({ fetch: login.fetch }).login({ email: 'a@b.c', password: 'x', rememberMe: false })).account.picture, null)
    const { picture: _droppedHead, ...headWithoutPicture } = fullProfile.profile
    void _droppedHead
    const profile = recordingFetch(jsonResponse(200, { ...fullProfile, profile: headWithoutPicture }))
    assert.equal((await createProfileApi({ fetch: profile.fetch }).get()).profile.picture, null)
    const malformed = recordingFetch(jsonResponse(200, { ...sampleUser, account: { ...withoutPicture, picture: 'latest' } }))
    await assert.rejects(createAuthApi({ fetch: malformed.fetch }).me(), (error: unknown) => error instanceof ApiError && error.code === 'UNEXPECTED_RESPONSE')
    const ok = recordingFetch(jsonResponse(200, { ...sampleUser, account: { ...sampleUser.account, picture: samplePicture } }))
    assert.deepEqual((await createAuthApi({ fetch: ok.fetch }).me()).account.picture, samplePicture)
  })
})

describe('profile picture: API client', () => {
  it('PUT /me/picture sends the bytes as the whole body with the file type, same-origin cookies, no cache and no redirects, and returns the stored version', async () => {
    const { fetch, requests } = recordingFetch(jsonResponse(200, { picture: samplePicture }))
    const api = createProfileApi({ fetch })
    const file = png(3000)

    const picture = await api.uploadPicture(file)

    assert.deepEqual(picture, samplePicture)
    const [request] = requests
    assert.equal(request!.input, `${PROFILE_API_BASE}/me/picture`)
    assert.equal(request!.init.method, 'PUT')
    assert.equal(request!.init.body, file, 'the Blob itself, not a JSON or multipart wrapper')
    assert.deepEqual(headersOf(request!), { Accept: 'application/json', 'Content-Type': 'image/png' })
    assert.equal(request!.init.credentials, 'same-origin')
    assert.equal(request!.init.cache, 'no-store')
    assert.equal(request!.init.redirect, 'error')
  })

  it('an upload answer without a well-formed picture is an unexpected response, never applied', async () => {
    for (const body of [{}, { picture: null }, { picture: { version: 'v1', updatedAt: 'x' } }, 'ok']) {
      const { fetch } = recordingFetch(jsonResponse(200, body))
      await assert.rejects(createProfileApi({ fetch }).uploadPicture(png()), (error: unknown) => error instanceof ApiError && error.code === 'UNEXPECTED_RESPONSE')
    }
  })

  it('error answers become ApiErrors with their code, details and Retry-After; a failed connection a NetworkError', async () => {
    const invalid = recordingFetch(
      jsonResponse(400, { error: { code: 'PROFILE_PICTURE_INVALID', message: 'x', details: [{ path: 'picture', message: 'must not be an animated image' }] } }),
    )
    await assert.rejects(createProfileApi({ fetch: invalid.fetch }).uploadPicture(png()), (error: unknown) => {
      assert.ok(error instanceof ApiError)
      assert.equal(error.code, 'PROFILE_PICTURE_INVALID')
      assert.deepEqual(error.details, [{ path: 'picture', message: 'must not be an animated image' }])
      return true
    })
    const unavailable = recordingFetch(jsonResponse(503, { error: { code: 'STORAGE_UNAVAILABLE', message: 'x' } }, { 'Retry-After': '30' }))
    await assert.rejects(
      createProfileApi({ fetch: unavailable.fetch }).uploadPicture(png()),
      (error: unknown) => error instanceof ApiError && error.code === 'STORAGE_UNAVAILABLE' && error.retryAfterSeconds === 30,
    )
    const tooLarge = recordingFetch(jsonResponse(413, { error: { code: 'PAYLOAD_TOO_LARGE', message: 'x' } }))
    await assert.rejects(createProfileApi({ fetch: tooLarge.fetch }).uploadPicture(png()), (error: unknown) => error instanceof ApiError && error.status === 413)
    const offline = recordingFetch(new TypeError('fetch failed'))
    await assert.rejects(createProfileApi({ fetch: offline.fetch }).uploadPicture(png()), NetworkError)
  })

  it('DELETE /me/picture has no body and resolves on 204; a 404 is the picture-not-found error', async () => {
    const { fetch, requests } = recordingFetch(new Response(null, { status: 204 }))
    await createProfileApi({ fetch }).removePicture()
    assert.equal(requests[0]!.input, '/api/v1/profile/me/picture')
    assert.equal(requests[0]!.init.method, 'DELETE')
    assert.equal(requests[0]!.init.body, undefined)
    assert.equal(headersOf(requests[0]!)['Content-Type'], undefined)
    const gone = recordingFetch(jsonResponse(404, { error: { code: 'PROFILE_PICTURE_NOT_FOUND', message: 'x' } }))
    await assert.rejects(createProfileApi({ fetch: gone.fetch }).removePicture(), (error: unknown) => isPictureNotFound(error))
  })

  it('an avatar loads from the same-origin picture route with the version in the query, and nothing without a picture', () => {
    assert.equal(PROFILE_PICTURE_PATH, '/api/v1/profile/me/picture')
    assert.equal(profilePictureUrl(samplePicture), `/api/v1/profile/me/picture?v=${samplePicture.version}`)
    assert.equal(profilePictureUrl(null), undefined)
    assert.equal(profilePictureUrl(undefined), undefined)
    assert.ok(profilePictureUrl(samplePicture)!.startsWith('/'), 'relative, never a storage origin')
    assert.equal(profilePictureUrl({ version: 'a b&c', updatedAt: 'x' }), '/api/v1/profile/me/picture?v=a%20b%26c', 'encoded defensively')
  })
})

describe('profile picture: checks before anything is sent', () => {
  it('accepts exactly the three source types, by declared type', () => {
    assert.deepEqual([...PICTURE_ACCEPTED_TYPES], ['image/jpeg', 'image/png', 'image/webp'])
    assert.equal(PICTURE_INPUT_ACCEPT, 'image/jpeg,image/png,image/webp')
    for (const type of PICTURE_ACCEPTED_TYPES) assert.equal(isPictureAcceptedType(type), true)
    for (const type of ['image/gif', 'image/svg+xml', 'image/jpg', 'application/octet-stream', '', 'IMAGE/PNG']) assert.equal(isPictureAcceptedType(type), false, type)
  })

  it('refuses a selection by type, emptiness and size, in that order, with a fixed message each', () => {
    assert.equal(checkPictureSelection({ type: 'image/gif', size: 10 }), 'unsupported_type')
    assert.equal(checkPictureSelection({ type: 'image/png', size: 0 }), 'empty')
    assert.equal(checkPictureSelection({ type: 'image/png', size: PROFILE_PICTURE_LIMITS.maxUploadBytes + 1 }), 'too_large')
    assert.equal(checkPictureSelection({ type: 'image/png', size: PROFILE_PICTURE_LIMITS.maxUploadBytes }), undefined, 'exactly the ceiling is accepted, as on the backend')
    assert.equal(checkPictureSelection({ type: 'image/webp', size: 1 }), undefined)
    assert.equal(PROFILE_PICTURE_LIMITS.maxUploadBytes, 5 * 1024 * 1024)
    assert.equal(PICTURE_SELECTION_MESSAGES.too_large, 'The image must be smaller than 5 MB.')
    assert.equal(PICTURE_SELECTION_MESSAGES.unsupported_type, 'Choose a JPEG, PNG or WebP image.')
  })

  it('bounds the decoded dimensions like the backend: 64..6000 on each side, at most 25 million pixels', () => {
    const { minSide, maxSide, maxPixels } = PROFILE_PICTURE_LIMITS
    assert.deepEqual([minSide, maxSide, maxPixels], [64, 6000, 25_000_000])
    assert.equal(checkPictureDimensions(minSide, minSide), undefined)
    assert.equal(checkPictureDimensions(maxSide, 4000), undefined)
    assert.equal(checkPictureDimensions(minSide - 1, 100), 'too_small')
    assert.equal(checkPictureDimensions(100, minSide - 1), 'too_small')
    assert.equal(checkPictureDimensions(maxSide + 1, 100), 'too_big')
    assert.equal(checkPictureDimensions(5001, 5000), 'too_many_pixels')
    for (const bad of [0, -1, 1.5, Number.NaN]) {
      assert.equal(checkPictureDimensions(bad, 100), 'undecodable', String(bad))
      assert.equal(checkPictureDimensions(100, bad), 'undecodable', String(bad))
    }
    assert.ok(PICTURE_SELECTION_MESSAGES.too_small.includes('64'))
    assert.ok(PICTURE_SELECTION_MESSAGES.too_big.includes('6000'))
  })
})

describe('profile picture: reducer', () => {
  const ready = profileReducer(initialProfileState, { type: 'loaded', data: emptyProfile })

  it('applies the backend picture to the head and keeps everything else; the same picture is a no-op', () => {
    const withPicture = profileReducer(ready, { type: 'picture_changed', picture: samplePicture })
    assert.equal(withPicture.status, 'ready')
    assert.deepEqual(withPicture.data?.profile.picture, samplePicture)
    assert.equal(withPicture.data?.education, emptyProfile.education)
    assert.equal(profileReducer(withPicture, { type: 'picture_changed', picture: { ...samplePicture } }), withPicture)
    const cleared = profileReducer(withPicture, { type: 'picture_changed', picture: null })
    assert.equal(cleared.data?.profile.picture, null)
    assert.equal(profileReducer(cleared, { type: 'picture_changed', picture: null }), cleared)
  })

  it('ignores a picture change while nothing is loaded', () => {
    assert.equal(profileReducer(initialProfileState, { type: 'picture_changed', picture: samplePicture }), initialProfileState)
    const loading = profileReducer(initialProfileState, { type: 'load_started' })
    assert.equal(profileReducer(loading, { type: 'picture_changed', picture: samplePicture }), loading)
  })
})

describe('profile picture: controller', () => {
  it('uploads: the stored version comes from the answer, is applied to the head and reported once to the account summary', async () => {
    const reported: Array<unknown> = []
    const { api, calls } = createFakeProfileApi({ get: async () => emptyProfile, uploadPicture: async () => samplePicture })
    const profile = createProfileController(api, { onPictureChanged: (picture) => reported.push(picture) })
    await profile.load()
    assert.deepEqual(reported, [null], 'the loaded profile reports its (absent) picture once')

    const file = png()
    const picture = await profile.uploadPicture(file)
    assert.deepEqual(picture, samplePicture)
    assert.deepEqual(profile.getState().data?.profile.picture, samplePicture)
    assert.deepEqual(callsTo(calls, 'uploadPicture')[0]!.args, [file])
    assert.deepEqual(reported, [null, samplePicture])
    assert.equal(callsTo(calls, 'get').length, 1, 'no re-read: the completion does not depend on the picture')
  })

  it('a read that started before the upload is discarded when it answers late, so an older picture never overwrites the newer one', async () => {
    const reported: Array<unknown> = []
    const slowRead = deferred<typeof emptyProfile>()
    let reads = 0
    const { api } = createFakeProfileApi({
      get: () => {
        reads += 1
        return reads === 1 ? Promise.resolve(fullProfile) : slowRead.promise
      },
      uploadPicture: async () => replacedPicture,
    })
    const profile = createProfileController(api, { onPictureChanged: (picture) => reported.push(picture) })
    await profile.load()
    const stale = profile.load() // in flight while the upload happens
    await profile.uploadPicture(png())
    assert.deepEqual(profile.getState().data?.profile.picture, replacedPicture)
    slowRead.resolve(fullProfile) // the old picture, answered late
    await stale
    await flush()
    assert.deepEqual(profile.getState().data?.profile.picture, replacedPicture, 'the stale read was discarded')
    assert.deepEqual(reported, [samplePicture, replacedPicture])
  })

  it('a later read that finds a different picture (changed elsewhere) applies and reports it; the same one is not reported again', async () => {
    const reported: Array<unknown> = []
    const { api } = createStatefulProfileApi(fullProfile)
    const profile = createProfileController(api, { onPictureChanged: (picture) => reported.push(picture) })
    await profile.load()
    await profile.load()
    assert.deepEqual(reported, [samplePicture])
    await api.removePicture() // another session removed it
    await profile.load()
    assert.equal(profile.getState().data?.profile.picture, null)
    assert.deepEqual(reported, [samplePicture, null])
  })

  it('removes: cleared from the answer (204), reported as null; a 404 clears it locally, re-reads and passes the error on', async () => {
    const reported: Array<unknown> = []
    const stateful = createStatefulProfileApi(fullProfile)
    const profile = createProfileController(stateful.api, { onPictureChanged: (picture) => reported.push(picture) })
    await profile.load()
    await profile.removePicture()
    assert.equal(profile.getState().data?.profile.picture, null)
    assert.deepEqual(reported, [samplePicture, null])

    const gone = createFakeProfileApi({ get: async () => fullProfile, removePicture: async () => Promise.reject(pictureNotFound()) })
    const other = createProfileController(gone.api)
    await other.load()
    await assert.rejects(other.removePicture(), (error: unknown) => isPictureNotFound(error))
    await flush()
    assert.equal(callsTo(gone.calls, 'get').length, 2, 'the profile was re-read')
    assert.deepEqual(other.getState().data?.profile.picture, samplePicture, 'the re-read answer (still the fake picture) wins over the local clearing')
  })

  it('a failed upload changes nothing and reports nothing; a 401 ends the session', async () => {
    const reported: Array<unknown> = []
    let ended = 0
    const refused = createFakeProfileApi({ get: async () => fullProfile, uploadPicture: async () => Promise.reject(pictureInvalid('must not be an animated image')) })
    const profile = createProfileController(refused.api, { onPictureChanged: (picture) => reported.push(picture), onSessionEnded: () => (ended += 1) })
    await profile.load()
    await assert.rejects(profile.uploadPicture(png()), (error: unknown) => error instanceof ApiError && error.code === 'PROFILE_PICTURE_INVALID')
    assert.deepEqual(profile.getState().data?.profile.picture, samplePicture)
    assert.deepEqual(reported, [samplePicture])
    assert.equal(ended, 0)

    const unauthenticated = createFakeProfileApi({ get: async () => fullProfile, uploadPicture: async () => Promise.reject(profileUnauthenticated()) })
    const signedOut = createProfileController(unauthenticated.api, { onSessionEnded: () => (ended += 1) })
    await signedOut.load()
    await assert.rejects(signedOut.uploadPicture(png()))
    assert.equal(signedOut.getState().status, 'signed-out')
    assert.equal(ended, 1)
  })

  it('a detached controller applies and reports nothing that answers late', async () => {
    const reported: Array<unknown> = []
    const slow = deferred<typeof samplePicture>()
    const { api } = createFakeProfileApi({ get: async () => emptyProfile, uploadPicture: () => slow.promise })
    const profile = createProfileController(api, { onPictureChanged: (picture) => reported.push(picture) })
    await profile.load()
    const pending = profile.uploadPicture(png())
    profile.detach()
    slow.resolve(samplePicture)
    await pending
    assert.deepEqual(reported, [null])
    assert.equal(profile.getState().data?.profile.picture, null)
  })
})

describe('profile picture: the account summary follows', () => {
  it('updateAccount publishes a picture to the signed-in account only, keeping session and authorization', async () => {
    const { api } = createFakeApi({ me: async () => sampleUser })
    const auth = createAuthController(api)
    await auth.restore()
    auth.updateAccount({ picture: samplePicture })
    const state = auth.getState()
    assert.equal(state.status, 'authenticated')
    assert.deepEqual(state.account?.picture, samplePicture)
    assert.deepEqual(state.session, sampleUser.session)
    assert.deepEqual(state.authorization, sampleUser.authorization)
    auth.updateAccount({ picture: null })
    assert.equal(auth.getState().account?.picture, null)
    auth.markSignedOut()
    auth.updateAccount({ picture: samplePicture })
    assert.equal(auth.getState().status, 'anonymous')
  })

  it('the reducer never applies a picture to another account', () => {
    const signedIn = authReducer({ status: 'loading', account: null, session: null, authorization: null, legal: null }, { type: 'signed_in', ...sampleUser })
    const other = authReducer(signedIn, { type: 'account_updated', account: { ...sampleUser.account, id: 'someone-else', picture: samplePicture } })
    assert.equal(other, signedIn)
  })
})

describe('profile picture: messages', () => {
  it('names the fixed rule of a refused image under the picture field and says nothing twice', () => {
    const error = pictureInvalid('must be at least 64 pixels on each side')
    assert.deepEqual(profileFieldErrorsFrom(error), { picture: 'Must be at least 64 pixels on each side.' })
    assert.equal(describeProfileError(error, ['picture']), undefined)
    assert.equal(describeProfileError(error), 'The image could not be accepted. Choose a JPEG, PNG or WebP photo and try again.')
    assert.equal(
      describeProfileError(new ApiError(400, 'PROFILE_PICTURE_INVALID', 'x')),
      'The image could not be accepted. Choose a JPEG, PNG or WebP photo and try again.',
    )
  })

  it('has a fixed sentence for every other picture failure, with the Retry-After when storage is unavailable', () => {
    assert.equal(describeProfileError(pictureNotFound()), PICTURE_NOT_FOUND_MESSAGE)
    assert.equal(describeProfileError(storageUnavailable(30)), 'Profile pictures are temporarily unavailable. Please try again in 30 seconds.')
    assert.equal(describeProfileError(storageUnavailable(600)), 'Profile pictures are temporarily unavailable. Please try again in about 10 minutes.')
    assert.equal(describeProfileError(new ApiError(503, 'STORAGE_UNAVAILABLE', 'x')), 'Profile pictures are temporarily unavailable. Please try again in a moment.')
    assert.equal(describeProfileError(new ApiError(413, 'PAYLOAD_TOO_LARGE', 'x')), 'The image is too large to upload. Choose a smaller file.')
    assert.equal(describeProfileError(new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'x')), 'This file type is not accepted. Choose a JPEG, PNG or WebP image.')
    assert.equal(describeProfileError(new ApiError(503, 'SERVER_BUSY', 'x', { retryAfterSeconds: 5 })), 'The server is busy right now. Please try again in 5 seconds.')
    for (const message of [describeProfileError(storageUnavailable()), describeProfileError(pictureNotFound())]) {
      assert.ok(!message!.includes('supabase') && !message!.includes('bucket') && !message!.includes('http'), message)
    }
  })
})
