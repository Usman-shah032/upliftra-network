import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { ApiError, NetworkError, type FetchLike } from '../src/lib/api/client.ts'
import { PROFILE_API_BASE, createProfileApi } from '../src/lib/profile/api.ts'
import { emptyProfile, fullProfile, sampleAchievement, sampleEducation, sampleExperience, sampleSkills } from './support/fakeProfileApi.ts'

type Recorded = { input: string; init: RequestInit }

function jsonResponse(status: number, body?: unknown, headers: Record<string, string> = {}): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  })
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

const bodyOf = (request: Recorded): unknown => (typeof request.init.body === 'string' ? JSON.parse(request.init.body) : undefined)
const headersOf = (request: Recorded) => request.init.headers as Record<string, string>

describe('profile API client: endpoint paths and request shapes', () => {
  it('GET /me is a relative same-origin request with cookie credentials and no body', async () => {
    const { fetch, requests } = recordingFetch(jsonResponse(200, emptyProfile))
    const api = createProfileApi({ fetch })

    const profile = await api.get()

    assert.deepEqual(profile, emptyProfile)
    const [request] = requests
    assert.equal(request!.input, `${PROFILE_API_BASE}/me`)
    assert.equal(PROFILE_API_BASE, '/api/v1/profile')
    assert.ok(request!.input.startsWith('/'), 'URL is relative, never an absolute origin')
    assert.equal(request!.init.method, 'GET')
    assert.equal(request!.init.credentials, 'same-origin')
    assert.equal(request!.init.cache, 'no-store')
    assert.equal(request!.init.redirect, 'error')
    assert.equal(request!.init.body, undefined)
    assert.equal(headersOf(request!)['Content-Type'], undefined)
    assert.equal(headersOf(request!)['Accept'], 'application/json')
  })

  it('PATCH /me sends exactly the given fields, including null to clear, and returns the whole profile', async () => {
    const { fetch, requests } = recordingFetch(jsonResponse(200, fullProfile))
    const api = createProfileApi({ fetch })

    const profile = await api.updateHead({ headline: 'Student', about: null, visibility: 'members' })

    assert.deepEqual(profile, fullProfile)
    assert.equal(requests[0]!.input, '/api/v1/profile/me')
    assert.equal(requests[0]!.init.method, 'PATCH')
    assert.equal(headersOf(requests[0]!)['Content-Type'], 'application/json')
    assert.deepEqual(bodyOf(requests[0]!), { headline: 'Student', about: null, visibility: 'members' })
  })

  it('education: POST, PATCH /:id and DELETE /:id with the record id in the path', async () => {
    const { fetch, requests } = recordingFetch(
      jsonResponse(201, { education: sampleEducation }),
      jsonResponse(200, { education: { ...sampleEducation, endYear: 2025, isCurrent: false } }),
      new Response(null, { status: 204 }),
    )
    const api = createProfileApi({ fetch })

    const created = await api.addEducation({ institution: 'Example University', qualification: 'BSc Computer Science', startYear: 2021, isCurrent: true })
    const updated = await api.updateEducation(sampleEducation.id, { endYear: 2025, isCurrent: false })
    await api.removeEducation(sampleEducation.id)

    assert.deepEqual(created, sampleEducation)
    assert.equal(updated.endYear, 2025)
    assert.deepEqual(
      requests.map((request) => [request.input, request.init.method]),
      [
        ['/api/v1/profile/me/education', 'POST'],
        [`/api/v1/profile/me/education/${sampleEducation.id}`, 'PATCH'],
        [`/api/v1/profile/me/education/${sampleEducation.id}`, 'DELETE'],
      ],
    )
    assert.deepEqual(bodyOf(requests[0]!), { institution: 'Example University', qualification: 'BSc Computer Science', startYear: 2021, isCurrent: true })
    assert.deepEqual(bodyOf(requests[1]!), { endYear: 2025, isCurrent: false })
    assert.equal(requests[2]!.init.body, undefined)
    assert.equal(headersOf(requests[2]!)['Content-Type'], undefined, 'a body-less DELETE sends no content type')
  })

  it('experience: POST, PATCH /:id and DELETE /:id', async () => {
    const { fetch, requests } = recordingFetch(
      jsonResponse(201, { experience: sampleExperience }),
      jsonResponse(200, { experience: sampleExperience }),
      new Response(null, { status: 204 }),
    )
    const api = createProfileApi({ fetch })

    await api.addExperience({ organization: 'Example Labs', title: 'Intern', startYear: 2025, startMonth: 6 })
    await api.updateExperience(sampleExperience.id, { title: 'Engineer' })
    await api.removeExperience(sampleExperience.id)

    assert.deepEqual(
      requests.map((request) => [request.input, request.init.method]),
      [
        ['/api/v1/profile/me/experience', 'POST'],
        [`/api/v1/profile/me/experience/${sampleExperience.id}`, 'PATCH'],
        [`/api/v1/profile/me/experience/${sampleExperience.id}`, 'DELETE'],
      ],
    )
    assert.deepEqual(bodyOf(requests[1]!), { title: 'Engineer' })
  })

  it('achievements: POST, PATCH /:id and DELETE /:id under /me/achievements', async () => {
    const { fetch, requests } = recordingFetch(
      jsonResponse(201, { achievement: sampleAchievement }),
      jsonResponse(200, { achievement: sampleAchievement }),
      new Response(null, { status: 204 }),
    )
    const api = createProfileApi({ fetch })

    const created = await api.addAchievement({ kind: 'certification', title: 'Cloud Practitioner' })
    await api.updateAchievement(sampleAchievement.id, { issuer: null })
    await api.removeAchievement(sampleAchievement.id)

    assert.deepEqual(created, sampleAchievement)
    assert.deepEqual(
      requests.map((request) => [request.input, request.init.method]),
      [
        ['/api/v1/profile/me/achievements', 'POST'],
        [`/api/v1/profile/me/achievements/${sampleAchievement.id}`, 'PATCH'],
        [`/api/v1/profile/me/achievements/${sampleAchievement.id}`, 'DELETE'],
      ],
    )
    assert.deepEqual(bodyOf(requests[1]!), { issuer: null })
  })

  it('PUT /me/skills sends labels and levels only: no position, no key', async () => {
    const { fetch, requests } = recordingFetch(jsonResponse(200, { skills: sampleSkills }))
    const api = createProfileApi({ fetch })

    const skills = await api.replaceSkills([{ skill: 'TypeScript', level: 'advanced' }, { skill: 'Data analysis' }, { skill: 'Public speaking', level: null }])

    assert.deepEqual(skills, sampleSkills)
    assert.equal(requests[0]!.input, '/api/v1/profile/me/skills')
    assert.equal(requests[0]!.init.method, 'PUT')
    assert.deepEqual(bodyOf(requests[0]!), {
      skills: [
        { skill: 'TypeScript', level: 'advanced' },
        { skill: 'Data analysis', level: null },
        { skill: 'Public speaking', level: null },
      ],
    })
  })

  it('URL-encodes a record id so it can never change the path', async () => {
    const { fetch, requests } = recordingFetch(new Response(null, { status: 204 }))
    const api = createProfileApi({ fetch })
    await api.removeEducation('a/b?c')
    assert.equal(requests[0]!.input, '/api/v1/profile/me/education/a%2Fb%3Fc')
  })
})

describe('profile API client: response contract', () => {
  it('rejects a 200 whose body is not the profile contract', async () => {
    const { fetch } = recordingFetch(jsonResponse(200, { profile: { displayName: 'x' } }))
    const api = createProfileApi({ fetch })
    await assert.rejects(api.get(), (error: unknown) => error instanceof ApiError && error.code === 'UNEXPECTED_RESPONSE')
  })

  it('rejects a record answer with an unknown vocabulary value instead of rendering it', async () => {
    const { fetch } = recordingFetch(jsonResponse(201, { achievement: { ...sampleAchievement, kind: 'medal' } }))
    const api = createProfileApi({ fetch })
    await assert.rejects(api.addAchievement({ kind: 'award', title: 'x' }), (error: unknown) => error instanceof ApiError && error.code === 'UNEXPECTED_RESPONSE')
  })

  it('rejects a completion summary outside 0..100 or with unknown section keys', async () => {
    const { fetch } = recordingFetch(jsonResponse(200, { ...emptyProfile, completion: { ...emptyProfile.completion, percent: 120 } }))
    const api = createProfileApi({ fetch })
    await assert.rejects(api.get(), (error: unknown) => error instanceof ApiError && error.code === 'UNEXPECTED_RESPONSE')
  })

  it('turns the error envelope into an ApiError with code, status, details and Retry-After', async () => {
    const { fetch } = recordingFetch(
      jsonResponse(400, { error: { code: 'VALIDATION_FAILED', message: 'x', requestId: 'r1', details: [{ path: 'headline', message: 'must be 1 to 120 characters without control characters' }] } }),
      jsonResponse(429, { error: { code: 'RATE_LIMITED', message: 'x' } }, { 'Retry-After': '30' }),
      jsonResponse(409, { error: { code: 'PROFILE_LIMIT_REACHED', message: 'x', details: [{ path: 'education', message: 'allows at most 20 records' }] } }),
    )
    const api = createProfileApi({ fetch })

    await assert.rejects(api.updateHead({ headline: 'x' }), (error: unknown) => {
      assert.ok(error instanceof ApiError)
      assert.equal(error.status, 400)
      assert.equal(error.code, 'VALIDATION_FAILED')
      assert.deepEqual(error.details, [{ path: 'headline', message: 'must be 1 to 120 characters without control characters' }])
      return true
    })
    await assert.rejects(api.get(), (error: unknown) => error instanceof ApiError && error.code === 'RATE_LIMITED' && error.retryAfterSeconds === 30)
    await assert.rejects(api.addEducation({ institution: 'a', qualification: 'b', startYear: 2020 }), (error: unknown) => error instanceof ApiError && error.status === 409 && error.details[0]?.path === 'education')
  })

  it('reports a failed connection as NetworkError and lets an abort propagate', async () => {
    const offline = createProfileApi({ fetch: recordingFetch(new TypeError('Failed to fetch')).fetch })
    await assert.rejects(offline.get(), NetworkError)

    const abort = new DOMException('Aborted', 'AbortError')
    const aborted = createProfileApi({ fetch: recordingFetch(abort).fetch })
    await assert.rejects(aborted.get(), (error: unknown) => error instanceof Error && error.name === 'AbortError')
  })

  it('a 401 is an ApiError with AUTHENTICATION_REQUIRED, the signal for an ended session', async () => {
    const { fetch } = recordingFetch(jsonResponse(401, { error: { code: 'AUTHENTICATION_REQUIRED', message: 'Sign in to continue.' } }))
    const api = createProfileApi({ fetch })
    await assert.rejects(api.get(), (error: unknown) => error instanceof ApiError && error.status === 401 && error.code === 'AUTHENTICATION_REQUIRED')
  })
})
