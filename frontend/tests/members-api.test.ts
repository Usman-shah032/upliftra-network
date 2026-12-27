import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { ApiError, NetworkError, UNEXPECTED_RESPONSE_CODE, type FetchLike } from '../src/lib/api/client.ts'
import { MEMBERS_API_BASE, createMembersApi, memberPictureUrl, mentorsQueryString } from '../src/lib/members/api.ts'
import { isMemberProfile, isMemberSummary, isMentorDirectoryPage } from '../src/lib/members/contracts.ts'
import { MEMBERS_PAGE } from '../src/lib/members/types.ts'
import { MENTOR_ONE_ID, PAGE_TWO_CURSOR, bareMemberProfile, emptyPage, firstPage, fullMemberProfile, lastPage, mentorOne, mentorTwo } from './support/fakeMembersApi.ts'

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

const errorBody = (code: string, message = 'fixed message') => ({ error: { code, message, requestId: 'req-1' } })

describe('members API client: the directory', () => {
  it('GET /mentors is a relative same-origin request with cookie credentials, no cache and no body', async () => {
    const { fetch, requests } = recordingFetch(jsonResponse(200, firstPage))
    const api = createMembersApi({ fetch })

    const page = await api.listMentors()

    assert.deepEqual(page, firstPage)
    const [request] = requests
    assert.equal(MEMBERS_API_BASE, '/api/v1/members')
    assert.equal(request!.input, '/api/v1/members/mentors')
    assert.equal(request!.init.method, 'GET')
    assert.equal(request!.init.credentials, 'same-origin')
    assert.equal(request!.init.cache, 'no-store')
    assert.equal(request!.init.redirect, 'error')
    assert.equal(request!.init.body, undefined)
    assert.equal((request!.init.headers as Record<string, string>)['Accept'], 'application/json')
  })

  it('passes the cursor and limit through the query string exactly as given', async () => {
    const { fetch, requests } = recordingFetch(jsonResponse(200, lastPage))
    const api = createMembersApi({ fetch })

    await api.listMentors({ cursor: PAGE_TWO_CURSOR, limit: 5 })

    assert.equal(requests[0]!.input, `/api/v1/members/mentors?cursor=${PAGE_TWO_CURSOR}&limit=5`)
  })

  it('builds the query string only from the parameters given and refuses a limit the backend would reject', () => {
    assert.equal(mentorsQueryString(), '')
    assert.equal(mentorsQueryString({}), '')
    assert.equal(mentorsQueryString({ limit: 1 }), '?limit=1')
    assert.equal(mentorsQueryString({ limit: MEMBERS_PAGE.maxLimit }), `?limit=${MEMBERS_PAGE.maxLimit}`)
    assert.equal(mentorsQueryString({ cursor: 'a b&c' }), '?cursor=a+b%26c')
    assert.throws(() => mentorsQueryString({ limit: 0 }), RangeError)
    assert.throws(() => mentorsQueryString({ limit: MEMBERS_PAGE.maxLimit + 1 }), RangeError)
    assert.throws(() => mentorsQueryString({ limit: 2.5 }), RangeError)
  })

  it('accepts an empty directory and a last page without a cursor', async () => {
    const { fetch } = recordingFetch(jsonResponse(200, emptyPage), jsonResponse(200, lastPage))
    const api = createMembersApi({ fetch })

    assert.deepEqual(await api.listMentors(), emptyPage)
    assert.deepEqual(await api.listMentors({ cursor: PAGE_TWO_CURSOR }), lastPage)
  })

  it('rejects a 200 whose body is not the directory contract as an unexpected response', async () => {
    const bad = [
      { mentors: [{ ...mentorOne, accountId: 7 }], nextCursor: null },
      { mentors: [{ ...mentorOne, picture: { version: 'short' } }], nextCursor: null },
      { mentors: [mentorTwo], nextCursor: 12 },
      { mentors: [mentorTwo] },
      { items: [mentorTwo], nextCursor: null },
    ]
    for (const body of bad) {
      const { fetch } = recordingFetch(jsonResponse(200, body))
      await assert.rejects(createMembersApi({ fetch }).listMentors(), (error: unknown) => error instanceof ApiError && error.code === UNEXPECTED_RESPONSE_CODE)
    }
  })

  it('turns the backend error envelope into an ApiError with status, code and Retry-After', async () => {
    const { fetch } = recordingFetch(jsonResponse(429, errorBody('RATE_LIMITED'), { 'Retry-After': '30' }))
    await assert.rejects(createMembersApi({ fetch }).listMentors(), (error: unknown) => {
      assert.ok(error instanceof ApiError)
      assert.equal(error.status, 429)
      assert.equal(error.code, 'RATE_LIMITED')
      assert.equal(error.retryAfterSeconds, 30)
      return true
    })
  })

  it('reports a failed connection as a NetworkError', async () => {
    const { fetch } = recordingFetch(new TypeError('Failed to fetch'))
    await assert.rejects(createMembersApi({ fetch }).listMentors(), NetworkError)
  })
})

describe('members API client: a member profile', () => {
  it('GET /:accountId/profile encodes the id into the path and returns the checked profile', async () => {
    const { fetch, requests } = recordingFetch(jsonResponse(200, fullMemberProfile))
    const api = createMembersApi({ fetch })

    const profile = await api.getProfile(MENTOR_ONE_ID)

    assert.deepEqual(profile, fullMemberProfile)
    assert.equal(requests[0]!.input, `/api/v1/members/${MENTOR_ONE_ID}/profile`)
    assert.equal(requests[0]!.init.method, 'GET')
  })

  it('never lets an id change the path: slashes and query characters are encoded', async () => {
    const { fetch, requests } = recordingFetch(jsonResponse(200, bareMemberProfile))
    await createMembersApi({ fetch }).getProfile('../mentors?x=1')
    assert.equal(requests[0]!.input, '/api/v1/members/..%2Fmentors%3Fx%3D1/profile')
  })

  it('accepts a bare profile: no head row, no roles, empty lists', async () => {
    const { fetch } = recordingFetch(jsonResponse(200, bareMemberProfile))
    assert.deepEqual(await createMembersApi({ fetch }).getProfile(MENTOR_ONE_ID), bareMemberProfile)
  })

  it('passes the uniform 404 through as an ApiError with the MEMBER_NOT_FOUND code', async () => {
    const { fetch } = recordingFetch(jsonResponse(404, errorBody('MEMBER_NOT_FOUND', 'This member profile is not available.')))
    await assert.rejects(createMembersApi({ fetch }).getProfile(MENTOR_ONE_ID), (error: unknown) => error instanceof ApiError && error.status === 404 && error.code === 'MEMBER_NOT_FOUND')
  })

  it('rejects a profile that carries fields the contract does not allow or lacks the member head', async () => {
    const bad = [
      { ...fullMemberProfile, member: { ...fullMemberProfile.member, roles: ['admin'] } },
      { ...fullMemberProfile, member: { ...fullMemberProfile.member, roles: 'mentor' } },
      { ...fullMemberProfile, member: undefined },
      { ...fullMemberProfile, skills: [{ skill: 'x', level: 'guru', position: 0 }] },
      { ...fullMemberProfile, education: [{ id: 'e' }] },
    ]
    for (const body of bad) {
      const { fetch } = recordingFetch(jsonResponse(200, body))
      await assert.rejects(createMembersApi({ fetch }).getProfile(MENTOR_ONE_ID), (error: unknown) => error instanceof ApiError && error.code === UNEXPECTED_RESPONSE_CODE)
    }
  })
})

describe('members contract guards', () => {
  it('accept the committed shapes', () => {
    assert.ok(isMemberSummary(mentorOne))
    assert.ok(isMemberSummary(mentorTwo))
    assert.ok(isMentorDirectoryPage(firstPage))
    assert.ok(isMentorDirectoryPage(emptyPage))
    assert.ok(isMemberProfile(fullMemberProfile))
    assert.ok(isMemberProfile(bareMemberProfile))
  })

  it('refuse a summary that leaks fields the backend never sends as a different shape', () => {
    assert.equal(isMemberSummary({ ...mentorOne, headline: undefined }), false)
    assert.equal(isMemberSummary({ ...mentorOne, skills: 'none' }), false)
    assert.equal(isMemberSummary(null), false)
    assert.equal(isMemberSummary([]), false)
  })
})

describe('member picture address', () => {
  it('is the members picture route with the id and the version in the address, and nothing without a picture', () => {
    assert.equal(memberPictureUrl(MENTOR_ONE_ID, mentorOne.picture), `/api/v1/members/${MENTOR_ONE_ID}/picture?v=0123456789abcdef0123456789abcdef`)
    assert.equal(memberPictureUrl(MENTOR_ONE_ID, null), undefined)
    assert.equal(memberPictureUrl(MENTOR_ONE_ID, undefined), undefined)
  })

  it('encodes the id and the version so neither can change the path or the query', () => {
    assert.equal(memberPictureUrl('a/b', { version: 'v&w', updatedAt: '2026-12-20T10:00:00.000Z' }), '/api/v1/members/a%2Fb/picture?v=v%26w')
  })
})
