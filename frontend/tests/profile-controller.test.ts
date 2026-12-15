import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { ApiError, NetworkError } from '../src/lib/api/client.ts'
import { createProfileController } from '../src/lib/profile/controller.ts'
import { initialProfileState, profileReducer } from '../src/lib/profile/state.ts'
import { deferred, flush } from './support/fakeApi.ts'
import {
  callsTo,
  createFakeProfileApi,
  createStatefulProfileApi,
  emptyProfile,
  fullProfile,
  partialProfile,
  profileUnauthenticated,
  recordNotFound,
  sampleAchievement,
  sampleEducation,
  sampleExperience,
  sampleSkills,
} from './support/fakeProfileApi.ts'

describe('profile controller: loading', () => {
  it('starts idle, loads, and becomes ready with the backend answer', async () => {
    const { api, calls } = createFakeProfileApi({ get: async () => emptyProfile })
    const profile = createProfileController(api)
    assert.equal(profile.getState().status, 'idle')

    const pending = profile.load()
    assert.equal(profile.getState().status, 'loading')
    await pending

    const state = profile.getState()
    assert.equal(state.status, 'ready')
    assert.deepEqual(state.data, emptyProfile)
    assert.equal(callsTo(calls, 'get').length, 1)
  })

  it('an empty profile is a valid ready state, not an error', async () => {
    const profile = createProfileController(createFakeProfileApi({ get: async () => emptyProfile }).api)
    await profile.load()
    const state = profile.getState()
    assert.equal(state.status, 'ready')
    assert.equal(state.data?.profile.updatedAt, null)
    assert.equal(state.data?.completion.percent, 0)
    assert.equal(state.data?.education.length, 0)
  })

  it('classifies failures: network, inactive, busy, server, unexpected', async () => {
    const outcomes: Array<[unknown, string]> = [
      [new NetworkError(), 'network'],
      [new ApiError(403, 'ACCOUNT_INACTIVE', 'x'), 'inactive'],
      [new ApiError(429, 'RATE_LIMITED', 'x'), 'busy'],
      [new ApiError(503, 'SERVER_BUSY', 'x'), 'busy'],
      [new ApiError(500, 'INTERNAL', 'x'), 'server'],
      [new ApiError(200, 'UNEXPECTED_RESPONSE', 'x'), 'unexpected'],
    ]
    for (const [error, failure] of outcomes) {
      const profile = createProfileController(createFakeProfileApi({ get: async () => Promise.reject(error) }).api)
      await profile.load()
      const state = profile.getState()
      assert.equal(state.status, 'unavailable')
      assert.equal(state.status === 'unavailable' && state.failure, failure)
    }
  })

  it('a 401 drops to signed-out and tells the session owner once', async () => {
    let endedCalls = 0
    const profile = createProfileController(createFakeProfileApi({ get: async () => Promise.reject(profileUnauthenticated()) }).api, {
      onSessionEnded: () => {
        endedCalls += 1
      },
    })
    await profile.load()
    assert.equal(profile.getState().status, 'signed-out')
    assert.equal(profile.getState().data, null)
    assert.equal(endedCalls, 1)
  })

  it('a second load cancels the first; only the newest answer is applied (stale protection)', async () => {
    const first = deferred<typeof emptyProfile>()
    const signals: AbortSignal[] = []
    let count = 0
    const { api } = createFakeProfileApi({
      get: (signal) => {
        signals.push(signal!)
        count += 1
        return count === 1 ? first.promise : Promise.resolve(fullProfile)
      },
    })
    const profile = createProfileController(api)

    const one = profile.load()
    const two = profile.load()
    assert.ok(signals[0]!.aborted, 'the first request is aborted')
    first.resolve(emptyProfile)
    await Promise.all([one, two])

    assert.deepEqual(profile.getState().data, fullProfile)
  })

  it('a refresh keeps the profile on screen and marks it stale when it fails', async () => {
    let attempt = 0
    const { api } = createFakeProfileApi({
      get: async () => {
        attempt += 1
        if (attempt === 1) return fullProfile
        throw new NetworkError()
      },
    })
    const profile = createProfileController(api)
    await profile.load()

    const refresh = profile.load()
    const during = profile.getState()
    assert.equal(during.status, 'ready')
    assert.equal(during.status === 'ready' && during.refreshing, true)
    await refresh

    const after = profile.getState()
    assert.equal(after.status, 'ready')
    assert.deepEqual(after.data, fullProfile)
    assert.equal(after.status === 'ready' && after.stale, true)
  })

  it('a read that never answers times out into the unavailable state', async () => {
    // Like fetch, the fake settles only when the signal is aborted, with the abort reason.
    const { api } = createFakeProfileApi({
      get: (signal) =>
        new Promise((_resolve, reject) => {
          signal!.addEventListener('abort', () => reject(signal!.reason))
        }),
    })
    const profile = createProfileController(api, { loadTimeoutMs: 1 })
    await profile.load()
    const state = profile.getState()
    assert.equal(state.status, 'unavailable')
    assert.equal(state.status === 'unavailable' && state.failure, 'network')
  })

  it('notifies subscribers once per change and stops after unsubscribe', async () => {
    const profile = createProfileController(createFakeProfileApi({ get: async () => emptyProfile }).api)
    let notified = 0
    const unsubscribe = profile.subscribe(() => {
      notified += 1
    })
    await profile.load()
    assert.equal(notified, 2, 'idle → loading → ready')
    unsubscribe()
    profile.reset()
    assert.equal(notified, 2)
    assert.equal(profile.getState().status, 'idle')
  })
})

describe('profile controller: writes', () => {
  async function ready(overrides: Parameters<typeof createFakeProfileApi>[0] = {}) {
    const fake = createFakeProfileApi({ get: async () => partialProfile, ...overrides })
    const profile = createProfileController(fake.api)
    await profile.load()
    return { profile, ...fake }
  }

  it('PATCH /me publishes the backend answer as the whole profile without a re-read', async () => {
    const { profile, calls } = await ready({ updateHead: async () => fullProfile })
    const answer = await profile.updateHead({ displayName: 'Test User' })
    await flush()
    assert.deepEqual(answer, fullProfile)
    assert.deepEqual(profile.getState().data, fullProfile)
    assert.equal(callsTo(calls, 'get').length, 1, 'the PATCH answer already carries the completion')
    assert.deepEqual(callsTo(calls, 'updateHead')[0]!.args, [{ displayName: 'Test User' }])
  })

  it('nothing is applied before the backend answers (no optimistic success)', async () => {
    const pending = deferred<typeof sampleEducation>()
    let reads = 0
    const { profile } = await ready({
      get: async () => {
        reads += 1
        return reads === 1 ? partialProfile : { ...partialProfile, education: [sampleEducation] }
      },
      addEducation: () => pending.promise,
    })
    const write = profile.addEducation({ institution: 'x', qualification: 'y', startYear: 2020 })
    await flush()
    assert.equal(profile.getState().data?.education.length, 0, 'the list is unchanged while the request is in flight')
    pending.resolve(sampleEducation)
    await write
    assert.equal(profile.getState().data?.education.length, 1)
    await flush()
    assert.equal(profile.getState().data?.education.length, 1, 'and the re-read agrees')
  })

  it('adding a child record applies the returned record and re-reads the profile for the completion', async () => {
    let reads = 0
    const { profile, calls } = await ready({
      get: async () => {
        reads += 1
        return reads === 1 ? partialProfile : { ...partialProfile, education: [sampleEducation], completion: { ...partialProfile.completion, percent: 45 } }
      },
      addEducation: async () => sampleEducation,
    })

    const record = await profile.addEducation({ institution: 'Example University', qualification: 'BSc Computer Science', startYear: 2021, isCurrent: true })
    assert.deepEqual(record, sampleEducation)
    assert.deepEqual(profile.getState().data?.education, [sampleEducation], 'applied from the answer at once')
    await flush()
    assert.equal(callsTo(calls, 'get').length, 2, 'then re-read')
    assert.equal(profile.getState().data?.completion.percent, 45, 'the completion is the backend\'s, never computed here')
  })

  it('updating and removing education, experience and achievements keeps the lists ordered by position', async () => {
    const second = { ...sampleEducation, id: 'e2', position: 1, qualification: 'MSc' }
    const server = createStatefulProfileApi({ ...fullProfile, education: [sampleEducation, second] })
    const profile = createProfileController(server.api)
    await profile.load()

    await profile.updateEducation(sampleEducation.id, { qualification: 'BEng' })
    assert.deepEqual(profile.getState().data?.education.map((entry) => entry.qualification), ['BEng', 'MSc'])
    await profile.removeEducation(sampleEducation.id)
    await flush()
    assert.deepEqual(profile.getState().data?.education.map((entry) => [entry.id, entry.position]), [['e2', 0]], 'the gap is closed by the re-read')

    await profile.updateExperience(sampleExperience.id, { title: 'Engineer' })
    assert.equal(profile.getState().data?.experience[0]?.title, 'Engineer')
    await profile.removeExperience(sampleExperience.id)
    assert.equal(profile.getState().data?.experience.length, 0)

    await profile.updateAchievement(sampleAchievement.id, { issuer: null })
    assert.equal(profile.getState().data?.achievements[0]?.issuer, null)
    await profile.removeAchievement(sampleAchievement.id)
    assert.equal(profile.getState().data?.achievements.length, 0)
    await flush()
    assert.deepEqual(profile.getState().data, server.current(), 'after the re-reads the state is exactly the server copy')
  })

  it('replacing skills publishes the backend list as the new list', async () => {
    const server = createStatefulProfileApi(fullProfile)
    const profile = createProfileController(server.api)
    await profile.load()
    const skills = await profile.replaceSkills([{ skill: 'Rust' }, { skill: 'Go', level: 'intermediate' }])
    assert.deepEqual(skills, [
      { skill: 'Rust', level: null, position: 0 },
      { skill: 'Go', level: 'intermediate', position: 1 },
    ])
    assert.deepEqual(profile.getState().data?.skills, skills)
    assert.deepEqual(callsTo(server.calls, 'replaceSkills')[0]!.args, [[{ skill: 'Rust' }, { skill: 'Go', level: 'intermediate' }]])
    await flush()
    assert.deepEqual(profile.getState().data?.skills, skills, 'the re-read agrees')
  })

  it('a failed save leaves the state untouched and passes the error to the caller', async () => {
    const failure = new ApiError(400, 'VALIDATION_FAILED', 'x', { details: [{ path: 'startYear', message: 'must not be in the future' }] })
    const { profile } = await ready({ addExperience: async () => Promise.reject(failure) })
    const before = profile.getState()
    await assert.rejects(profile.addExperience({ organization: 'x', title: 'y', startYear: 2099, startMonth: 1 }), failure)
    assert.equal(profile.getState(), before, 'the very same state object: nothing changed')
  })

  it('a 404 on update or delete drops the vanished record locally, re-reads, and still reports', async () => {
    let reads = 0
    const { profile, calls } = await ready({
      get: async () => {
        reads += 1
        return reads === 1 ? fullProfile : { ...fullProfile, education: [] }
      },
      updateEducation: async () => Promise.reject(recordNotFound()),
    })
    await assert.rejects(profile.updateEducation(sampleEducation.id, { qualification: 'x' }), (error: unknown) => error instanceof ApiError && error.status === 404)
    assert.equal(profile.getState().data?.education.length, 0)
    await flush()
    assert.equal(callsTo(calls, 'get').length, 2)
  })

  it('a 401 during a save drops the data, reports the ended session and rethrows', async () => {
    let ended = 0
    const fake = createFakeProfileApi({ get: async () => fullProfile, updateHead: async () => Promise.reject(profileUnauthenticated()) })
    const profile = createProfileController(fake.api, {
      onSessionEnded: () => {
        ended += 1
      },
    })
    await profile.load()
    await assert.rejects(profile.updateHead({ headline: 'x' }))
    assert.equal(profile.getState().status, 'signed-out')
    assert.equal(profile.getState().data, null)
    assert.equal(ended, 1)
  })

  it('a read that started before a write cannot overwrite the written record (stale protection)', async () => {
    const slowRead = deferred<typeof partialProfile>()
    let reads = 0
    const { profile } = await ready({
      get: () => {
        reads += 1
        return reads === 2 ? slowRead.promise : Promise.resolve({ ...partialProfile, skills: [{ skill: 'Rust', level: null, position: 0 }] })
      },
      replaceSkills: async () => [{ skill: 'Rust', level: null, position: 0 }],
    })

    const staleRead = profile.load() // read 2: slow, started before the write
    await profile.replaceSkills([{ skill: 'Rust' }]) // write, then read 3 (fresh)
    await flush()
    slowRead.resolve(partialProfile) // the old answer arrives last
    await staleRead
    assert.deepEqual(profile.getState().data?.skills, [{ skill: 'Rust', level: null, position: 0 }], 'the old answer was discarded')
  })
})

describe('profile controller: isolation on logout and account change', () => {
  it('reset() drops the data and ignores any answer still in flight', async () => {
    const slow = deferred<typeof fullProfile>()
    const profile = createProfileController(createFakeProfileApi({ get: () => slow.promise }).api)
    const pending = profile.load()
    profile.reset()
    assert.equal(profile.getState().status, 'idle')
    slow.resolve(fullProfile)
    await pending
    assert.equal(profile.getState().status, 'idle')
    assert.equal(profile.getState().data, null)
  })

  it('detach() ignores a late answer and refuses further work until the next load', async () => {
    const slow = deferred<typeof fullProfile>()
    const { api, calls } = createFakeProfileApi({ get: () => slow.promise, updateHead: async () => fullProfile })
    const profile = createProfileController(api)
    const pending = profile.load()
    profile.detach()
    slow.resolve(fullProfile)
    await pending
    assert.notEqual(profile.getState().status, 'ready')
    await assert.rejects(profile.updateHead({ headline: 'x' }))
    assert.equal(callsTo(calls, 'updateHead').length, 0)
  })

  it('a new controller for another account starts from nothing', async () => {
    const first = createProfileController(createFakeProfileApi({ get: async () => fullProfile }).api)
    await first.load()
    first.detach()
    const second = createProfileController(createFakeProfileApi({ get: async () => emptyProfile }).api)
    assert.equal(second.getState().status, 'idle')
    assert.equal(second.getState().data, null)
    await second.load()
    assert.deepEqual(second.getState().data, emptyProfile)
  })
})

describe('profile state reducer', () => {
  it('upserts by id, removes by id and keeps position order', () => {
    const ready = profileReducer(initialProfileState, { type: 'loaded', data: emptyProfile })
    const b = { ...sampleEducation, id: 'b', position: 1 }
    const a = { ...sampleEducation, id: 'a', position: 0 }
    let state = profileReducer(ready, { type: 'education_upserted', record: b })
    state = profileReducer(state, { type: 'education_upserted', record: a })
    assert.deepEqual(state.data?.education.map((entry) => entry.id), ['a', 'b'])
    state = profileReducer(state, { type: 'education_upserted', record: { ...a, qualification: 'changed' } })
    assert.equal(state.data?.education.length, 2)
    assert.equal(state.data?.education[0]?.qualification, 'changed')
    const removed = profileReducer(state, { type: 'education_removed', id: 'a' })
    assert.deepEqual(removed.data?.education.map((entry) => entry.id), ['b'])
    assert.equal(profileReducer(removed, { type: 'education_removed', id: 'missing' }), removed, 'a no-op keeps the same object')
  })

  it('ignores record changes outside the ready state and clears on signed_out and reset', () => {
    assert.equal(profileReducer(initialProfileState, { type: 'skills_replaced', skills: sampleSkills }), initialProfileState)
    const ready = profileReducer(initialProfileState, { type: 'loaded', data: fullProfile })
    assert.deepEqual(profileReducer(ready, { type: 'signed_out' }), { status: 'signed-out', data: null })
    assert.deepEqual(profileReducer(ready, { type: 'reset' }), initialProfileState)
  })

  it('load_started keeps a ready profile (refreshing) and load_failed keeps it stale', () => {
    const ready = profileReducer(initialProfileState, { type: 'loaded', data: fullProfile })
    const refreshing = profileReducer(ready, { type: 'load_started' })
    assert.equal(refreshing.status, 'ready')
    assert.equal(refreshing.status === 'ready' && refreshing.refreshing, true)
    const failed = profileReducer(refreshing, { type: 'load_failed', failure: 'network' })
    assert.equal(failed.status, 'ready')
    assert.deepEqual(failed.data, fullProfile)
    assert.equal(failed.status === 'ready' && failed.stale, true)
    assert.deepEqual(profileReducer(initialProfileState, { type: 'load_failed', failure: 'server' }), { status: 'unavailable', data: null, failure: 'server' })
  })
})
