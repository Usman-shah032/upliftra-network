import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import request, { type Response } from 'supertest'
import { AUTH_ERROR_CODES } from '../src/auth/errors.js'
import { SESSION_COOKIE_NAME } from '../src/auth/policy.js'
import { createRateLimiter } from '../src/auth/rateLimit.js'
import { VALIDATION_FAILED_CODE } from '../src/auth/validation.js'
import { LEGAL_ERROR_CODES } from '../src/legal/errors.js'
import type { ErrorResponseBody } from '../src/lib/errors.js'
import type { MemberProfileResponse, MentorDirectoryResponse } from '../src/members/contracts.js'
import { encodeMentorCursor } from '../src/members/cursor.js'
import { MEMBERS_ERROR_CODES } from '../src/members/errors.js'
import { MEMBERS_PAGE } from '../src/members/policy.js'
import { MEMBERS_QUERY_RULES } from '../src/members/service.js'
import { PROFILE_ERROR_CODES } from '../src/profile/errors.js'
import { pictureObjectKey } from '../src/profile/pictureService.js'
import { MemoryObjectStorage } from './support/memory-object-storage.js'
import { createManualClock } from '../src/lib/clock.js'
import { createAuthHarness, legalDeclarations, TEST_EPOCH, TEST_LEGAL, TEST_ORIGIN, tokenFromEmail, type AuthHarness } from './helpers.js'

/**
 * HTTP tests of `/api/v1/members` over the in-memory stores: the middleware
 * chain (rate limit, session, legal compliance), the visibility policy on
 * every route, the directory order and paging, the response contracts and
 * the uniform 404.
 */

const AUTH = '/api/v1/auth'
const BASE = '/api/v1/members'
const PASSWORD = 'orbit lantern seventeen marble'
const MISSING_ID = '0f5b7a1e-2c3d-4e5f-8a9b-0c1d2e3f4a5b'
const V1 = 'a'.repeat(32)

const errorOf = (res: Response) => (res.body as ErrorResponseBody).error
/** Error body of a picture request, whose body arrives as raw bytes. */
const binaryErrorOf = (res: Response) => (JSON.parse(Buffer.from(res.body as Buffer).toString()) as ErrorResponseBody).error
const directoryOf = (res: Response) => res.body as MentorDirectoryResponse
const profileOf = (res: Response) => res.body as MemberProfileResponse

async function signUp(h: AuthHarness, email: string, displayName: string): Promise<{ cookie: string; accountId: string }> {
  const agent = request(h.app)
  assert.equal((await agent.post(`${AUTH}/register/start`).set('Origin', TEST_ORIGIN).send({ email })).status, 202)
  const token = tokenFromEmail(h.email.sent.at(-1)!.text)
  const complete = await agent.post(`${AUTH}/register/complete`).set('Origin', TEST_ORIGIN).send({ token, displayName, category: 'student', password: PASSWORD, legal: legalDeclarations() })
  assert.equal(complete.status, 201, JSON.stringify(complete.body))
  const login = await agent.post(`${AUTH}/login`).set('Origin', TEST_ORIGIN).send({ email, password: PASSWORD, rememberMe: false })
  assert.equal(login.status, 200)
  const setCookie: unknown = login.headers['set-cookie']
  const header = Array.isArray(setCookie) ? (setCookie as string[]).find((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`)) : undefined
  assert.ok(header, 'session cookie expected')
  return { cookie: header.split(';')[0]!, accountId: (complete.body as { account: { id: string } }).account.id }
}

interface Member {
  readonly cookie: string
  readonly accountId: string
}

/** A member with a profile head of the given visibility and, optionally, an approved or pending mentor role. */
async function member(h: AuthHarness, displayName: string, options: { visibility?: 'private' | 'members'; mentor?: 'approved' | 'pending' | 'suspended' | 'revoked'; headline?: string; skills?: string[] } = {}): Promise<Member> {
  const index = h.store.accounts.size
  // Each sign-up spends three credential attempts of the per-IP budget (20 per 15 minutes); the window is left behind every sixth member.
  if (index > 0 && index % 6 === 0) h.clock.advance(15 * 60_000 + 1000)
  const { cookie, accountId } = await signUp(h, `member${index}@example.test`, displayName)
  const headers = { Origin: TEST_ORIGIN, Cookie: cookie }
  if (options.visibility || options.headline) {
    const res = await request(h.app).patch('/api/v1/profile/me').set(headers).send({ ...(options.visibility ? { visibility: options.visibility } : {}), ...(options.headline ? { headline: options.headline } : {}) })
    assert.equal(res.status, 200, JSON.stringify(res.body))
  }
  if (options.skills) {
    const res = await request(h.app).put('/api/v1/profile/me/skills').set(headers).send({ skills: options.skills.map((skill) => ({ skill })) })
    assert.equal(res.status, 200, JSON.stringify(res.body))
  }
  if (options.mentor) h.store.setMemberRole(accountId, 'mentor', options.mentor)
  return { cookie, accountId }
}

function api(h: AuthHarness, cookie: string) {
  const agent = request(h.app)
  return {
    mentors: (query: Record<string, string> = {}) => agent.get(`${BASE}/mentors`).query(query).set('Cookie', cookie),
    profile: (accountId: string) => agent.get(`${BASE}/${accountId}/profile`).set('Cookie', cookie),
    picture: (accountId: string, version: string) => agent.get(`${BASE}/${accountId}/picture`).query({ v: version }).set('Cookie', cookie).buffer(true).parse(binaryParser),
  }
}

/** Collects the raw body; error bodies are JSON and are read back with `binaryErrorOf`. */
function binaryParser(res: Response, callback: (error: Error | null, body: Buffer) => void): void {
  const stream = res as unknown as NodeJS.ReadableStream
  const chunks: Buffer[] = []
  stream.on('data', (chunk: Buffer) => chunks.push(chunk))
  stream.on('end', () => callback(null, Buffer.concat(chunks)))
}

describe('members router: access', () => {
  it('requires a session on every route, answers no-store, and never 415 on these body-less GETs', async () => {
    const h = createAuthHarness()
    for (const path of ['/mentors', `/${MISSING_ID}/profile`, `/${MISSING_ID}/picture?v=${V1}`]) {
      const res = await request(h.app).get(`${BASE}${path}`).set('Content-Type', 'text/plain')
      assert.equal(res.status, 401, path)
      assert.equal(errorOf(res).code, AUTH_ERROR_CODES.authenticationRequired, path)
      assert.equal(res.headers['cache-control'], 'no-store', path)
    }
  })

  it('demands legal compliance like the profile routes', async () => {
    const h = createAuthHarness()
    const viewer = await member(h, 'Viewer')
    // The same accounts under a module built with newer legal versions: every members route is withheld until re-acceptance.
    const newer = createAuthHarness({ store: h.store, clock: h.clock, legal: { ...TEST_LEGAL, termsVersion: '2027-01' } })
    for (const path of ['/mentors', `/${MISSING_ID}/profile`, `/${MISSING_ID}/picture?v=${V1}`]) {
      const res = await request(newer.app).get(`${BASE}${path}`).set('Cookie', viewer.cookie)
      assert.equal(res.status, 403, path)
      assert.equal(errorOf(res).code, LEGAL_ERROR_CODES.acceptanceRequired, path)
    }
  })

  it('applies its own per-IP reads limiter, separate from the profile limiter', async () => {
    const clock = createManualClock(TEST_EPOCH)
    const h = createAuthHarness({ clock, membersLimiters: { readsPerIp: createRateLimiter({ rule: { limit: 2, windowMs: 60_000 }, clock }) } })
    const viewer = await member(h, 'Viewer')
    const calls = api(h, viewer.cookie)
    assert.equal((await calls.mentors()).status, 200)
    assert.equal((await calls.mentors()).status, 200)
    const limited = await calls.mentors()
    assert.equal(limited.status, 429)
    assert.ok(limited.headers['retry-after'])
    assert.equal((await request(h.app).get('/api/v1/profile/me').set('Cookie', viewer.cookie)).status, 200, 'the profile budget is untouched')
  })
})

describe('members router: mentor directory', () => {
  it('lists only active, approved mentors who chose members visibility, in display-name order, with the summary fields', async () => {
    const h = createAuthHarness()
    const viewer = await member(h, 'Viewer')
    const zara = await member(h, 'Zara Ahmed', { visibility: 'members', mentor: 'approved', headline: 'Data engineer', skills: ['SQL', 'Python'] })
    const ali = await member(h, 'Ali Raza', { visibility: 'members', mentor: 'approved' })
    await member(h, 'Private Mentor', { visibility: 'private', mentor: 'approved' })
    await member(h, 'No Profile Row', { mentor: 'approved' })
    await member(h, 'Pending Mentor', { visibility: 'members', mentor: 'pending' })
    await member(h, 'Suspended Role', { visibility: 'members', mentor: 'suspended' })
    await member(h, 'Revoked Role', { visibility: 'members', mentor: 'revoked' })
    const recruiter = await member(h, 'Recruiter Only', { visibility: 'members' })
    h.store.setMemberRole(recruiter.accountId, 'recruiter', 'approved')
    const suspended = await member(h, 'Suspended Account', { visibility: 'members', mentor: 'approved' })
    h.store.accounts.set(suspended.accountId, { ...h.store.accounts.get(suspended.accountId)!, status: 'suspended' })

    const res = await api(h, viewer.cookie).mentors()
    assert.equal(res.status, 200)
    assert.equal(res.headers['cache-control'], 'no-store')
    const body = directoryOf(res)
    assert.deepEqual(
      body.mentors.map((m) => m.displayName),
      ['Ali Raza', 'Zara Ahmed'],
    )
    assert.equal(body.nextCursor, null)
    const [first, second] = body.mentors
    assert.deepEqual(first, { accountId: ali.accountId, displayName: 'Ali Raza', headline: null, location: null, skills: [], picture: null })
    assert.deepEqual(second, {
      accountId: zara.accountId,
      displayName: 'Zara Ahmed',
      headline: 'Data engineer',
      location: null,
      skills: [
        { skill: 'SQL', level: null, position: 0 },
        { skill: 'Python', level: null, position: 1 },
      ],
      picture: null,
    })
    assert.deepEqual(Object.keys(second!).sort(), ['accountId', 'displayName', 'headline', 'location', 'picture', 'skills'], 'no about, e-mail, status, category, roles or visibility')
  })

  it('lists the viewer too when they qualify, and an empty directory honestly', async () => {
    const h = createAuthHarness()
    const viewer = await member(h, 'Viewer')
    assert.deepEqual(directoryOf(await api(h, viewer.cookie).mentors()), { mentors: [], nextCursor: null })
    const mentor = await member(h, 'Mentor Self', { visibility: 'members', mentor: 'approved' })
    const own = directoryOf(await api(h, mentor.cookie).mentors())
    assert.deepEqual(own.mentors.map((m) => m.accountId), [mentor.accountId])
  })

  it('caps the summary skills and carries the picture meta of a member who has one', async () => {
    const h = createAuthHarness()
    const viewer = await member(h, 'Viewer')
    const skills = Array.from({ length: MEMBERS_PAGE.summarySkills + 3 }, (_, i) => `Skill ${i}`)
    const mentor = await member(h, 'Skilled Mentor', { visibility: 'members', mentor: 'approved', skills })
    h.profileStore.pictures.set(mentor.accountId, { accountId: mentor.accountId, version: V1, objectKey: pictureObjectKey(mentor.accountId, V1), contentType: 'image/jpeg', byteSize: 10, width: 256, height: 256, createdAt: TEST_EPOCH, updatedAt: TEST_EPOCH })
    const [entry] = directoryOf(await api(h, viewer.cookie).mentors()).mentors
    assert.equal(entry!.skills.length, MEMBERS_PAGE.summarySkills)
    assert.deepEqual(entry!.skills.map((s) => s.position), Array.from({ length: MEMBERS_PAGE.summarySkills }, (_, i) => i))
    assert.deepEqual(entry!.picture, { version: V1, updatedAt: TEST_EPOCH.toISOString() })
    const full = profileOf(await api(h, viewer.cookie).profile(mentor.accountId))
    assert.equal(full.skills.length, skills.length, 'the profile carries them all')
  })

  it('pages with an opaque cursor in a stable order, including members who share a display name', async () => {
    const h = createAuthHarness()
    const viewer = await member(h, 'Viewer')
    const names = ['Bilal', 'Ayesha', 'ayesha', 'Ayesha', 'Zoya', 'Ayesha']
    const created = []
    for (const name of names) created.push({ name, ...(await member(h, name, { visibility: 'members', mentor: 'approved' })) })
    const expected = created
      .map((m) => ({ name: m.name, accountId: m.accountId }))
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.accountId < b.accountId ? -1 : a.accountId > b.accountId ? 1 : 0))
    assert.deepEqual(expected.map((m) => m.name), ['Ayesha', 'Ayesha', 'Ayesha', 'Bilal', 'Zoya', 'ayesha'], 'byte order: upper case first')

    const calls = api(h, viewer.cookie)
    const seen: string[] = []
    let cursor: string | null = null
    let pages = 0
    do {
      const res = await calls.mentors({ limit: '2', ...(cursor ? { cursor } : {}) })
      assert.equal(res.status, 200)
      const page = directoryOf(res)
      assert.ok(page.mentors.length <= 2)
      seen.push(...page.mentors.map((m) => m.accountId))
      cursor = page.nextCursor
      pages += 1
      if (cursor) assert.match(cursor, /^[A-Za-z0-9_-]+$/)
    } while (cursor !== null)
    assert.equal(pages, 3)
    assert.deepEqual(seen, expected.map((m) => m.accountId), 'every mentor exactly once, in order')

    // A cursor at the very end yields an empty last page; a cursor before everything yields the first page again.
    const last = expected.at(-1)!
    assert.deepEqual(directoryOf(await calls.mentors({ cursor: encodeMentorCursor({ displayName: last.name, accountId: last.accountId }) })), { mentors: [], nextCursor: null })
    const before = directoryOf(await calls.mentors({ cursor: encodeMentorCursor({ displayName: 'A', accountId: MISSING_ID }), limit: '50' }))
    assert.deepEqual(before.mentors.map((m) => m.accountId), expected.map((m) => m.accountId))
    assert.equal(before.nextCursor, null)
  })

  it('refuses an invalid limit or cursor with 400 and the fixed rule, never echoing the value', async () => {
    const h = createAuthHarness()
    const viewer = await member(h, 'Viewer')
    const calls = api(h, viewer.cookie)
    const limit = await calls.mentors({ limit: '0' })
    assert.equal(limit.status, 400)
    assert.equal(errorOf(limit).code, VALIDATION_FAILED_CODE)
    assert.deepEqual(errorOf(limit).details, [{ path: 'limit', message: MEMBERS_QUERY_RULES.limit }])
    const cursor = await calls.mentors({ cursor: 'tampered-value' })
    assert.equal(cursor.status, 400)
    assert.deepEqual(errorOf(cursor).details, [{ path: 'cursor', message: MEMBERS_QUERY_RULES.cursor }])
    assert.ok(!JSON.stringify(cursor.body).includes('tampered'))
    const both = await calls.mentors({ cursor: 'x', limit: '999' })
    assert.deepEqual(
      errorOf(both).details?.map((d) => d.path),
      ['cursor', 'limit'],
    )
    const repeated = await request(h.app).get(`${BASE}/mentors?limit=5&limit=6`).set('Cookie', viewer.cookie)
    assert.equal(repeated.status, 400, 'a repeated parameter is not a number')
  })
})

describe('members router: member profile', () => {
  it('serves the profile of a visible member, including a non-mentor, with the public records and approved roles only', async () => {
    const h = createAuthHarness()
    const viewer = await member(h, 'Viewer')
    const target = await member(h, 'Open Member', { visibility: 'members', headline: 'Learner', skills: ['TypeScript'] })
    const headers = { Origin: TEST_ORIGIN, Cookie: target.cookie }
    assert.equal((await request(h.app).post('/api/v1/profile/me/education').set(headers).send({ institution: 'NED University', qualification: 'BE', startYear: 2018, endYear: 2022 })).status, 201)
    assert.equal((await request(h.app).post('/api/v1/profile/me/experience').set(headers).send({ organization: 'Org', title: 'Engineer', startYear: 2022, startMonth: 9, isCurrent: true })).status, 201)
    assert.equal((await request(h.app).post('/api/v1/profile/me/achievements').set(headers).send({ kind: 'award', title: 'Prize', issuedYear: 2024 })).status, 201)
    h.store.setMemberRole(target.accountId, 'mentor', 'pending')
    h.store.setMemberRole(target.accountId, 'recruiter', 'approved')

    const res = await api(h, viewer.cookie).profile(target.accountId)
    assert.equal(res.status, 200)
    assert.equal(res.headers['cache-control'], 'no-store')
    const body = profileOf(res)
    assert.deepEqual(Object.keys(body).sort(), ['achievements', 'education', 'experience', 'member', 'skills'], 'no completion score')
    assert.deepEqual(Object.keys(body.member).sort(), ['about', 'accountId', 'displayName', 'headline', 'location', 'picture', 'roles', 'updatedAt'], 'no visibility, e-mail, status or category')
    assert.equal(body.member.accountId, target.accountId)
    assert.equal(body.member.displayName, 'Open Member')
    assert.equal(body.member.headline, 'Learner')
    assert.deepEqual(body.member.roles, ['recruiter'], 'approved roles only; the pending mentor request is not shown')
    assert.equal(body.member.picture, null)
    assert.equal(typeof body.member.updatedAt, 'string')
    assert.equal(body.education[0]!.institution, 'NED University')
    assert.equal(body.experience[0]!.title, 'Engineer')
    assert.equal(body.achievements[0]!.title, 'Prize')
    assert.deepEqual(body.skills, [{ skill: 'TypeScript', level: null, position: 0 }])
    assert.ok(!JSON.stringify(body).includes('@example.test'), 'no e-mail anywhere')
  })

  it('answers the same 404 for a private member, a member without a profile row, an inactive member, an unknown id and a malformed id', async () => {
    const h = createAuthHarness()
    const viewer = await member(h, 'Viewer')
    const privateMember = await member(h, 'Private', { visibility: 'private', mentor: 'approved' })
    const noRow = await member(h, 'No Row')
    const suspended = await member(h, 'Suspended', { visibility: 'members' })
    h.store.accounts.set(suspended.accountId, { ...h.store.accounts.get(suspended.accountId)!, status: 'suspended' })
    const deactivated = await member(h, 'Deactivated', { visibility: 'members' })
    h.store.accounts.set(deactivated.accountId, { ...h.store.accounts.get(deactivated.accountId)!, status: 'deactivated' })
    const calls = api(h, viewer.cookie)
    for (const id of [privateMember.accountId, noRow.accountId, suspended.accountId, deactivated.accountId, MISSING_ID, 'not-a-uuid', MISSING_ID.toUpperCase(), 'mentors']) {
      const res = await calls.profile(id)
      assert.equal(res.status, 404, id)
      assert.equal(errorOf(res).code, MEMBERS_ERROR_CODES.memberNotFound, id)
      assert.equal(errorOf(res).details, undefined, 'no detail distinguishes the cases')
    }
  })

  it('a member can read their own profile through the members route only on the same terms as everybody else', async () => {
    const h = createAuthHarness()
    const privateSelf = await member(h, 'Private Self')
    assert.equal((await api(h, privateSelf.cookie).profile(privateSelf.accountId)).status, 404)
    const openSelf = await member(h, 'Open Self', { visibility: 'members' })
    assert.equal((await api(h, openSelf.cookie).profile(openSelf.accountId)).status, 200)
  })

  it('reflects a visibility change on the next request, with no caching anywhere', async () => {
    const h = createAuthHarness()
    const viewer = await member(h, 'Viewer')
    const target = await member(h, 'Flipper', { visibility: 'members', mentor: 'approved' })
    const calls = api(h, viewer.cookie)
    assert.equal((await calls.profile(target.accountId)).status, 200)
    assert.equal(directoryOf(await calls.mentors()).mentors.length, 1)
    assert.equal((await request(h.app).patch('/api/v1/profile/me').set({ Origin: TEST_ORIGIN, Cookie: target.cookie }).send({ visibility: 'private' })).status, 200)
    assert.equal((await calls.profile(target.accountId)).status, 404)
    assert.equal(directoryOf(await calls.mentors()).mentors.length, 0)
  })
})

describe('members router: member picture', () => {
  it('streams a visible member\'s current picture with the same private, uncacheable headers as the own-picture route', async () => {
    const storage = new MemoryObjectStorage()
    const h = createAuthHarness({ storage })
    const viewer = await member(h, 'Viewer')
    const target = await member(h, 'Pictured', { visibility: 'members' })
    const key = pictureObjectKey(target.accountId, V1)
    await storage.put(key, Buffer.from('jpeg-bytes'), 'image/jpeg')
    h.profileStore.pictures.set(target.accountId, { accountId: target.accountId, version: V1, objectKey: key, contentType: 'image/jpeg', byteSize: 10, width: 256, height: 256, createdAt: TEST_EPOCH, updatedAt: TEST_EPOCH })
    const res = await api(h, viewer.cookie).picture(target.accountId, V1)
    assert.equal(res.status, 200)
    assert.equal(res.headers['content-type'], 'image/jpeg')
    assert.equal(res.headers['content-length'], '10')
    assert.equal(res.headers['cache-control'], 'private, no-store')
    assert.equal(res.headers['content-disposition'], 'inline; filename="profile.jpg"')
    assert.equal(res.headers['x-content-type-options'], 'nosniff')
    assert.match(res.headers['vary'] ?? '', /\bCookie\b/)
    assert.equal(res.headers['etag'], undefined)
    assert.equal(Buffer.from(res.body as Buffer).toString(), 'jpeg-bytes')
    const stale = await api(h, viewer.cookie).picture(target.accountId, 'b'.repeat(32))
    assert.equal(stale.status, 404)
    assert.equal(binaryErrorOf(stale).code, PROFILE_ERROR_CODES.pictureNotFound)
    const malformed = await api(h, viewer.cookie).picture(target.accountId, 'short')
    assert.equal(malformed.status, 404)
    assert.equal(binaryErrorOf(malformed).code, PROFILE_ERROR_CODES.pictureNotFound)
  })

  it('answers MEMBER_NOT_FOUND for a member who may not be read, before any storage access, even when they have a picture', async () => {
    const storage = new MemoryObjectStorage()
    const h = createAuthHarness({ storage })
    const viewer = await member(h, 'Viewer')
    const target = await member(h, 'Hidden', { visibility: 'private' })
    const key = pictureObjectKey(target.accountId, V1)
    await storage.put(key, Buffer.from('jpeg-bytes'), 'image/jpeg')
    h.profileStore.pictures.set(target.accountId, { accountId: target.accountId, version: V1, objectKey: key, contentType: 'image/jpeg', byteSize: 10, width: 256, height: 256, createdAt: TEST_EPOCH, updatedAt: TEST_EPOCH })
    const readsBefore = h.profileStore.pictureReads.length
    const res = await api(h, viewer.cookie).picture(target.accountId, V1)
    assert.equal(res.status, 404)
    assert.equal(binaryErrorOf(res).code, MEMBERS_ERROR_CODES.memberNotFound)
    assert.equal(h.profileStore.pictureReads.length, readsBefore, 'the picture row was never read')
    assert.equal((await api(h, viewer.cookie).picture('not-a-uuid', V1)).status, 404)
  })
})
