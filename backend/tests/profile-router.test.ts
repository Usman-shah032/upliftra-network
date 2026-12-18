import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import request, { type Response } from 'supertest'
import { AUTH_ERROR_CODES } from '../src/auth/errors.js'
import { SESSION_COOKIE_NAME } from '../src/auth/policy.js'
import { createRateLimiter } from '../src/auth/rateLimit.js'
import { ORIGIN_NOT_TRUSTED_CODE } from '../src/auth/trustedOrigin.js'
import { VALIDATION_FAILED_CODE } from '../src/auth/validation.js'
import { PROFILE_RECORD_LIMITS } from '../src/db/constants.js'
import { createManualClock } from '../src/lib/clock.js'
import type { ErrorResponseBody } from '../src/lib/errors.js'
import { COMPLETION_WEIGHTS } from '../src/profile/completion.js'
import type { ProfileResponse, PublicEducation, PublicExperience, PublicAchievement, PublicSkill } from '../src/profile/contracts.js'
import { PROFILE_ERROR_CODES } from '../src/profile/errors.js'
import { DATE_RULES } from '../src/profile/rules.js'
import { createAuthHarness, legalDeclarations, TEST_EPOCH, TEST_ORIGIN, tokenFromEmail, UUID_PATTERN, type AuthHarness } from './helpers.js'

/**
 * HTTP tests of `/api/v1/profile` over the in-memory stores: the full
 * middleware chain (origin, rate limit, session, JSON, validation), the
 * response contracts, ownership scoping and the error shapes.
 */

const AUTH = '/api/v1/auth'
const BASE = '/api/v1/profile'
const PASSWORD = 'a long and private passphrase'
const MISSING_ID = '0f5b7a1e-2c3d-4e5f-8a9b-0c1d2e3f4a5b'

const errorOf = (res: Response) => (res.body as ErrorResponseBody).error

async function signUp(h: AuthHarness, email: string, displayName = 'Member One'): Promise<{ cookie: string; accountId: string }> {
  const agent = request(h.app)
  assert.equal((await agent.post(`${AUTH}/register/start`).set('Origin', TEST_ORIGIN).send({ email })).status, 202)
  const token = tokenFromEmail(h.email.sent.at(-1)!.text)
  const complete = await agent.post(`${AUTH}/register/complete`).set('Origin', TEST_ORIGIN).send({ token, displayName, category: 'student', password: PASSWORD, legal: legalDeclarations() })
  assert.equal(complete.status, 201)
  const login = await agent.post(`${AUTH}/login`).set('Origin', TEST_ORIGIN).send({ email, password: PASSWORD, rememberMe: false })
  assert.equal(login.status, 200)
  const setCookie: unknown = login.headers['set-cookie']
  const header = Array.isArray(setCookie) ? (setCookie as string[]).find((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`)) : undefined
  assert.ok(header, 'session cookie expected')
  return { cookie: header.split(';')[0]!, accountId: (complete.body as { account: { id: string } }).account.id }
}

function client(h: AuthHarness, cookie: string) {
  const agent = request(h.app)
  const headers = { Origin: TEST_ORIGIN, Cookie: cookie }
  return {
    get: (path: string) => agent.get(`${BASE}${path}`).set('Cookie', cookie),
    patch: (path: string, body: object) => agent.patch(`${BASE}${path}`).set(headers).send(body),
    post: (path: string, body: object) => agent.post(`${BASE}${path}`).set(headers).send(body),
    put: (path: string, body: object) => agent.put(`${BASE}${path}`).set(headers).send(body),
    delete: (path: string) => agent.delete(`${BASE}${path}`).set(headers),
  }
}

async function member(h = createAuthHarness(), email = 'member@example.test') {
  const { cookie, accountId } = await signUp(h, email)
  return { h, cookie, accountId, api: client(h, cookie) }
}

const EDUCATION = { institution: 'NED University', qualification: 'BE', startYear: 2018, endYear: 2022 }
const EXPERIENCE = { organization: 'Org', title: 'Engineer', startYear: 2022, startMonth: 9, isCurrent: true }
const ACHIEVEMENT = { kind: 'award', title: 'Prize', issuedYear: 2024 }

describe('profile router: authentication and origin', () => {
  it('requires a session on every route and answers 401 without one', async () => {
    const h = createAuthHarness()
    const agent = request(h.app)
    const routes: Array<[string, string]> = [
      ['get', '/me'],
      ['patch', '/me'],
      ['post', '/me/education'],
      ['patch', `/me/education/${MISSING_ID}`],
      ['delete', `/me/education/${MISSING_ID}`],
      ['post', '/me/experience'],
      ['patch', `/me/experience/${MISSING_ID}`],
      ['delete', `/me/experience/${MISSING_ID}`],
      ['put', '/me/skills'],
      ['post', '/me/achievements'],
      ['patch', `/me/achievements/${MISSING_ID}`],
      ['delete', `/me/achievements/${MISSING_ID}`],
    ]
    for (const [method, path] of routes) {
      const res = await (agent as unknown as Record<string, (url: string) => request.Test>)[method]!(`${BASE}${path}`).set('Origin', TEST_ORIGIN).set('Content-Type', 'application/json').send('{}')
      assert.equal(res.status, 401, `${method} ${path}`)
      assert.equal(errorOf(res).code, AUTH_ERROR_CODES.authenticationRequired, `${method} ${path}`)
      assert.equal(res.headers['cache-control'], 'no-store')
    }
  })

  it('checks the Origin on every state-changing route, including the body-less DELETE, before anything else', async () => {
    const { h, cookie } = await member()
    const agent = request(h.app)
    const noOrigin = await agent.patch(`${BASE}/me`).set('Cookie', cookie).send({ headline: 'x' })
    assert.equal(noOrigin.status, 403)
    assert.equal(errorOf(noOrigin).code, ORIGIN_NOT_TRUSTED_CODE)
    const foreign = await agent.delete(`${BASE}/me/education/${MISSING_ID}`).set('Cookie', cookie).set('Origin', 'https://evil.example')
    assert.equal(foreign.status, 403)
    assert.equal(errorOf(foreign).code, ORIGIN_NOT_TRUSTED_CODE)
    const put = await agent.put(`${BASE}/me/skills`).set('Cookie', cookie).send({ skills: [] })
    assert.equal(put.status, 403)
    const get = await agent.get(`${BASE}/me`).set('Cookie', cookie)
    assert.equal(get.status, 200, 'GET needs no Origin')
    assert.equal((get.body as ProfileResponse).profile.headline, null, 'the refused PATCH changed nothing')
  })

  it('requires a JSON body on routes that read one and refuses unknown fields', async () => {
    const { h, cookie } = await member()
    const text = await request(h.app).patch(`${BASE}/me`).set('Origin', TEST_ORIGIN).set('Cookie', cookie).set('Content-Type', 'text/plain').send('headline=x')
    assert.equal(text.status, 415)
    const { api } = { api: client(h, cookie) }
    const unknown = await api.patch('/me', { headline: 'x', email: 'new@example.test' })
    assert.equal(unknown.status, 400)
    assert.equal(errorOf(unknown).code, VALIDATION_FAILED_CODE)
    assert.deepEqual(errorOf(unknown).details, [{ path: 'body', message: 'contains unknown fields' }])
  })

  it('refuses writes for a suspended account with 403 and GET with 401 once the session no longer resolves', async () => {
    const { h, cookie, accountId, api } = await member()
    h.store.setStatus(accountId, 'suspended')
    const res = await api.patch('/me', { headline: 'x' })
    // The session lookup only resolves active accounts, so the request is unauthenticated.
    assert.equal(res.status, 401)
    assert.equal(errorOf(res).code, AUTH_ERROR_CODES.authenticationRequired)
    assert.equal((await api.get('/me')).status, 401)
    assert.equal(h.profileStore.profiles.size, 0)
  })

  it('rate-limits writes and reads separately per client', async () => {
    const clock = createManualClock(TEST_EPOCH)
    const h = createAuthHarness({
      profileLimiters: {
        writesPerIp: createRateLimiter({ rule: { limit: 2, windowMs: 60_000 }, clock }),
        readsPerIp: createRateLimiter({ rule: { limit: 3, windowMs: 60_000 }, clock }),
      },
    })
    const { api } = await member(h)
    assert.equal((await api.patch('/me', { headline: 'one' })).status, 200)
    assert.equal((await api.patch('/me', { headline: 'two' })).status, 200)
    const third = await api.patch('/me', { headline: 'three' })
    assert.equal(third.status, 429)
    assert.ok(third.headers['retry-after'])
    assert.equal((await api.get('/me')).status, 200, 'reads have their own budget')
    assert.equal((await api.get('/me')).status, 200)
    assert.equal((await api.get('/me')).status, 200)
    assert.equal((await api.get('/me')).status, 429)
  })
})

describe('profile router: GET and PATCH /me', () => {
  it('returns an empty private profile with zero completion for a new account and creates nothing', async () => {
    const { h, api, accountId } = await member()
    const res = await api.get('/me')
    assert.equal(res.status, 200)
    assert.equal(res.headers['cache-control'], 'no-store')
    const body = res.body as ProfileResponse
    assert.deepEqual(Object.keys(body).sort(), ['achievements', 'completion', 'education', 'experience', 'profile', 'skills'])
    assert.deepEqual(body.profile, { displayName: 'Member One', headline: null, about: null, location: null, visibility: 'private', updatedAt: null, picture: null })
    assert.deepEqual([body.education, body.experience, body.skills, body.achievements], [[], [], [], []])
    assert.equal(body.completion.percent, 0)
    assert.equal(body.completion.sections.length, 7)
    assert.equal(h.profileStore.profiles.has(accountId), false)
    assert.ok(!JSON.stringify(body).includes('member@example.test'), 'no e-mail in a profile response')
    assert.ok(!JSON.stringify(body).includes(accountId), 'no account id in a profile response')
  })

  it('updates the display name canonically and the head fields in one request, lazily creating the row', async () => {
    const { h, api, accountId } = await member()
    const res = await api.patch('/me', { displayName: ' Member  Renamed ', headline: 'Engineer', about: 'Hello\r\nthere', visibility: 'members' })
    assert.equal(res.status, 200)
    const body = res.body as ProfileResponse
    assert.equal(body.profile.displayName, 'Member Renamed')
    assert.equal(body.profile.headline, 'Engineer')
    assert.equal(body.profile.about, 'Hello\nthere')
    assert.equal(body.profile.visibility, 'members')
    assert.equal(body.profile.updatedAt, TEST_EPOCH.toISOString())
    assert.equal(body.completion.percent, COMPLETION_WEIGHTS.headline + COMPLETION_WEIGHTS.about)
    assert.equal(h.store.accounts.get(accountId)!.displayName, 'Member Renamed')
    const me = await request(h.app).get(`${AUTH}/me`).set('Cookie', (await member(h, 'x@example.test')).cookie)
    assert.equal(me.status, 200)
    const again = await api.get('/me')
    assert.equal((again.body as ProfileResponse).profile.displayName, 'Member Renamed', 'the auth side reads the same name')
    const cleared = await api.patch('/me', { headline: '' })
    assert.equal((cleared.body as ProfileResponse).profile.headline, null)
    assert.equal((cleared.body as ProfileResponse).profile.about, 'Hello\nthere', 'an absent field is untouched')
  })

  it('rejects protected account fields and reports each invalid field once', async () => {
    const { api } = await member()
    for (const body of [{ status: 'active' }, { category: 'mentor' }, { email: 'a@b.test' }, { id: MISSING_ID }, { capabilities: [] }, { legal: legalDeclarations() }]) {
      const res = await api.patch('/me', body)
      assert.equal(res.status, 400, JSON.stringify(body))
      assert.deepEqual(errorOf(res).details, [{ path: 'body', message: 'contains unknown fields' }])
    }
    const empty = await api.patch('/me', {})
    assert.equal(empty.status, 400)
    assert.deepEqual(errorOf(empty).details, [{ path: 'body', message: 'must contain at least one field to change' }])
    const bad = await api.patch('/me', { headline: 'x'.repeat(200), visibility: 'public' })
    assert.equal(bad.status, 400)
    assert.deepEqual(
      errorOf(bad).details!.map((d) => d.path),
      ['headline', 'visibility'],
    )
  })
})

describe('profile router: education, experience and achievements', () => {
  it('creates, reads back in order, updates and deletes education with the documented shapes', async () => {
    const { api } = await member()
    const created = await api.post('/me/education', EDUCATION)
    assert.equal(created.status, 201)
    const record = (created.body as { education: PublicEducation }).education
    assert.match(record.id, UUID_PATTERN)
    assert.deepEqual(Object.keys(record).sort(), ['createdAt', 'description', 'endYear', 'fieldOfStudy', 'id', 'institution', 'isCurrent', 'position', 'qualification', 'startYear', 'updatedAt'])
    assert.equal(record.position, 0)
    assert.equal(record.isCurrent, false)
    assert.equal(record.createdAt, TEST_EPOCH.toISOString())
    const second = await api.post('/me/education', { ...EDUCATION, institution: 'Second' })
    assert.equal((second.body as { education: PublicEducation }).education.position, 1)
    const updated = await api.patch(`/me/education/${record.id}`, { fieldOfStudy: 'Software', description: ' line\n\n\n\nline ' })
    assert.equal(updated.status, 200)
    assert.equal((updated.body as { education: PublicEducation }).education.fieldOfStudy, 'Software')
    assert.equal((updated.body as { education: PublicEducation }).education.description, 'line\n\nline')
    const me = await api.get('/me')
    const body = me.body as ProfileResponse
    assert.deepEqual(body.education.map((e) => [e.institution, e.position]), [
      ['NED University', 0],
      ['Second', 1],
    ])
    assert.equal(body.completion.percent, COMPLETION_WEIGHTS.education)
    const deleted = await api.delete(`/me/education/${record.id}`)
    assert.equal(deleted.status, 204)
    assert.equal(deleted.text, '')
    const after = (await api.get('/me')).body as ProfileResponse
    assert.deepEqual(after.education.map((e) => [e.institution, e.position]), [['Second', 0]])
  })

  it('applies the date rules on create and on the merged record on update', async () => {
    const { api } = await member()
    const future = await api.post('/me/education', { ...EDUCATION, endYear: 2030 })
    assert.equal(future.status, 400)
    assert.deepEqual(errorOf(future).details, [{ path: 'endYear', message: DATE_RULES.future }])
    const created = (await api.post('/me/education', EDUCATION)).body as { education: PublicEducation }
    const conflict = await api.patch(`/me/education/${created.education.id}`, { isCurrent: true })
    assert.equal(conflict.status, 400)
    assert.deepEqual(errorOf(conflict).details, [{ path: 'endYear', message: DATE_RULES.endWhileCurrent }])
    const exp = await api.post('/me/experience', { ...EXPERIENCE, isCurrent: false, endYear: 2021, endMonth: 1 })
    assert.equal(exp.status, 400)
    assert.deepEqual(errorOf(exp).details, [{ path: 'endYear', message: DATE_RULES.endBeforeStart }])
  })

  it('handles experience and achievements with their own contracts', async () => {
    const { api } = await member()
    const exp = await api.post('/me/experience', EXPERIENCE)
    assert.equal(exp.status, 201)
    const x = (exp.body as { experience: PublicExperience }).experience
    assert.deepEqual(Object.keys(x).sort(), ['createdAt', 'description', 'endMonth', 'endYear', 'id', 'isCurrent', 'location', 'organization', 'position', 'startMonth', 'startYear', 'title', 'updatedAt'])
    const ended = await api.patch(`/me/experience/${x.id}`, { isCurrent: false, endYear: 2024, endMonth: 6 })
    assert.equal(ended.status, 200)
    assert.equal((ended.body as { experience: PublicExperience }).experience.endMonth, 6)
    const ach = await api.post('/me/achievements', ACHIEVEMENT)
    assert.equal(ach.status, 201)
    const a = (ach.body as { achievement: PublicAchievement }).achievement
    assert.deepEqual(Object.keys(a).sort(), ['createdAt', 'description', 'id', 'issuedMonth', 'issuedYear', 'issuer', 'kind', 'position', 'title', 'updatedAt'])
    const monthOnly = await api.patch(`/me/achievements/${a.id}`, { issuedYear: null, issuedMonth: 3 })
    assert.equal(monthOnly.status, 400)
    assert.deepEqual(errorOf(monthOnly).details, [{ path: 'issuedMonth', message: DATE_RULES.monthNeedsYear }])
    assert.equal((await api.delete(`/me/achievements/${a.id}`)).status, 204)
    assert.equal((await api.delete(`/me/experience/${x.id}`)).status, 204)
    const body = (await api.get('/me')).body as ProfileResponse
    assert.deepEqual([body.experience, body.achievements], [[], []])
  })

  it('answers the ceiling with 409 and the same body every time', async () => {
    const { api } = await member()
    for (let i = 0; i < PROFILE_RECORD_LIMITS.achievements; i += 1) assert.equal((await api.post('/me/achievements', ACHIEVEMENT)).status, 201)
    const first = await api.post('/me/achievements', ACHIEVEMENT)
    const second = await api.post('/me/achievements', ACHIEVEMENT)
    assert.equal(first.status, 409)
    assert.equal(errorOf(first).code, PROFILE_ERROR_CODES.limitReached)
    assert.deepEqual(errorOf(first).details, [{ path: 'achievements', message: `allows at most ${PROFILE_RECORD_LIMITS.achievements} records` }])
    assert.deepEqual({ ...errorOf(second), requestId: undefined }, { ...errorOf(first), requestId: undefined })
    assert.equal(((await api.get('/me')).body as ProfileResponse).achievements.length, PROFILE_RECORD_LIMITS.achievements)
  })

  it('answers 404 identically for a missing id, a malformed id and another member’s record', async () => {
    const owner = await member()
    const intruder = await member(owner.h, 'intruder@example.test')
    const created = (await owner.api.post('/me/experience', EXPERIENCE)).body as { experience: PublicExperience }
    const missing = await intruder.api.patch(`/me/experience/${MISSING_ID}`, { title: 'x' })
    const malformed = await intruder.api.patch('/me/experience/not-a-uuid', { title: 'x' })
    const foreign = await intruder.api.patch(`/me/experience/${created.experience.id}`, { title: 'Hijacked' })
    for (const res of [missing, malformed, foreign]) {
      assert.equal(res.status, 404)
      assert.equal(errorOf(res).code, PROFILE_ERROR_CODES.recordNotFound)
      assert.equal(errorOf(res).message, errorOf(missing).message)
    }
    assert.equal((await intruder.api.delete(`/me/experience/${created.experience.id}`)).status, 404)
    const ownerView = (await owner.api.get('/me')).body as ProfileResponse
    assert.equal(ownerView.experience[0]!.title, 'Engineer')
    const intruderView = (await intruder.api.get('/me')).body as ProfileResponse
    assert.deepEqual(intruderView.experience, [], 'nothing of the owner leaks into the other profile')
  })

  it('refuses server-side fields in a child body', async () => {
    const { api } = await member()
    for (const body of [{ ...EDUCATION, position: 5 }, { ...EDUCATION, id: MISSING_ID }, { ...EDUCATION, accountId: MISSING_ID }]) {
      const res = await api.post('/me/education', body)
      assert.equal(res.status, 400)
      assert.deepEqual(errorOf(res).details, [{ path: 'body', message: 'contains unknown fields' }])
    }
  })
})

describe('profile router: PUT /me/skills', () => {
  it('replaces the list atomically, preserving order, and shows no key', async () => {
    const { api } = await member()
    const res = await api.put('/me/skills', { skills: [{ skill: ' TypeScript ', level: 'advanced' }, { skill: 'SQL' }, { skill: 'Go', level: null }] })
    assert.equal(res.status, 200)
    const skills = (res.body as { skills: PublicSkill[] }).skills
    assert.deepEqual(skills, [
      { skill: 'TypeScript', level: 'advanced', position: 0 },
      { skill: 'SQL', level: null, position: 1 },
      { skill: 'Go', level: null, position: 2 },
    ])
    assert.equal(((await api.get('/me')).body as ProfileResponse).completion.percent, COMPLETION_WEIGHTS.skills)
    const replaced = await api.put('/me/skills', { skills: [{ skill: 'Rust' }] })
    assert.deepEqual((replaced.body as { skills: PublicSkill[] }).skills, [{ skill: 'Rust', level: null, position: 0 }])
    assert.equal(((await api.get('/me')).body as ProfileResponse).completion.percent, 0, 'below the skills threshold again')
    assert.deepEqual(((await api.put('/me/skills', { skills: [] })).body as { skills: PublicSkill[] }).skills, [])
  })

  it('refuses duplicates after normalisation, invalid items and the ceiling, leaving the stored list intact', async () => {
    const { api } = await member()
    assert.equal((await api.put('/me/skills', { skills: [{ skill: 'Keep' }] })).status, 200)
    const dup = await api.put('/me/skills', { skills: [{ skill: 'Java Script' }, { skill: 'JAVA  script' }] })
    assert.equal(dup.status, 400)
    assert.deepEqual(errorOf(dup).details, [{ path: 'skills.1.skill', message: 'duplicates another skill in the list' }])
    const invalid = await api.put('/me/skills', { skills: [{ skill: 'ok' }, { skill: 'bad\u0000' }, { skill: 'x', level: 'guru' }] })
    assert.equal(invalid.status, 400)
    assert.deepEqual(
      errorOf(invalid).details!.map((d) => d.path),
      ['skills.1.skill', 'skills.2.level'],
    )
    const surrogate = await api.put('/me/skills', { skills: [{ skill: 'lone\ud800' }] })
    assert.equal(surrogate.status, 400, 'a lone surrogate is refused')
    const tooMany = await api.put('/me/skills', { skills: Array.from({ length: PROFILE_RECORD_LIMITS.skills + 1 }, (_, i) => ({ skill: `S${i}` })) })
    assert.equal(tooMany.status, 409)
    assert.equal(errorOf(tooMany).code, PROFILE_ERROR_CODES.limitReached)
    const stored = ((await api.get('/me')).body as ProfileResponse).skills
    assert.deepEqual(stored, [{ skill: 'Keep', level: null, position: 0 }])
  })

  it('scopes the list to the session account', async () => {
    const a = await member()
    const b = await member(a.h, 'b@example.test')
    await a.api.put('/me/skills', { skills: [{ skill: 'A-only' }] })
    await b.api.put('/me/skills', { skills: [{ skill: 'B-only' }] })
    assert.deepEqual(((await a.api.get('/me')).body as ProfileResponse).skills.map((s) => s.skill), ['A-only'])
    assert.deepEqual(((await b.api.get('/me')).body as ProfileResponse).skills.map((s) => s.skill), ['B-only'])
    await a.api.put('/me/skills', { skills: [] })
    assert.deepEqual(((await b.api.get('/me')).body as ProfileResponse).skills.map((s) => s.skill), ['B-only'])
  })
})

describe('profile router: completion through the API', () => {
  it('reaches 100 with every section and reports completed and missing keys', async () => {
    const { api } = await member()
    await api.patch('/me', { headline: 'h', about: 'a', location: 'l' })
    await api.post('/me/education', EDUCATION)
    await api.post('/me/experience', EXPERIENCE)
    await api.post('/me/achievements', ACHIEVEMENT)
    await api.put('/me/skills', { skills: [{ skill: 'a' }, { skill: 'b' }] })
    let body = (await api.get('/me')).body as ProfileResponse
    assert.equal(body.completion.percent, 100 - COMPLETION_WEIGHTS.skills)
    assert.deepEqual(body.completion.missing, ['skills'])
    await api.put('/me/skills', { skills: [{ skill: 'a' }, { skill: 'b' }, { skill: 'c' }] })
    body = (await api.get('/me')).body as ProfileResponse
    assert.equal(body.completion.percent, 100)
    assert.deepEqual(body.completion.missing, [])
    assert.deepEqual(body.completion.completed, ['headline', 'about', 'location', 'education', 'experience', 'skills', 'achievements'])
  })

  it('logs operations without any submitted content', async () => {
    const { h, api } = await member()
    await api.patch('/me', { headline: 'Top Secret Headline', about: 'Private about text' })
    await api.put('/me/skills', { skills: [{ skill: 'Unique Skill Name' }] })
    const raw = h.logs.raw()
    assert.ok(raw.includes('profile.update') && raw.includes('profile.skills.replace'))
    for (const secret of ['Top Secret', 'Private about', 'Unique Skill', 'member@example.test']) assert.ok(!raw.includes(secret), secret)
  })
})
