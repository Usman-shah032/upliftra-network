import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { AUTH_ERROR_CODES } from '../src/auth/errors.js'
import type { AccountRecord } from '../src/auth/store.js'
import { VALIDATION_FAILED_CODE } from '../src/auth/validation.js'
import { PROFILE_RECORD_LIMITS, PROFILE_TEXT_LIMITS } from '../src/db/constants.js'
import { createManualClock } from '../src/lib/clock.js'
import { AppError } from '../src/lib/errors.js'
import { PROFILE_ERROR_CODES } from '../src/profile/errors.js'
import { DATE_RULES } from '../src/profile/rules.js'
import { createProfileService, prepareSkillList } from '../src/profile/services.js'
import { SKILL_LIST_RULES } from '../src/profile/validation.js'
import { captureLogs, TEST_EPOCH } from './helpers.js'
import { MemoryAuthStore } from './support/memory-auth-store.js'
import { MemoryProfileStore } from './support/memory-profile-store.js'

/**
 * Service tests over the in-memory store: rule application, outcome
 * mapping, atomicity of each use case and the absence of input in logs.
 */

function harness() {
  const clock = createManualClock(TEST_EPOCH)
  const auth = new MemoryAuthStore(clock)
  const store = new MemoryProfileStore(auth, clock)
  const service = createProfileService({ store, clock })
  const logs = captureLogs()
  const account = auth.seedAccount({ email: 'member@example.test', displayName: 'Member One', passwordHash: 'x' })
  const other = auth.seedAccount({ email: 'other@example.test', displayName: 'Other One', passwordHash: 'x' })
  const ctx = (who: AccountRecord = account) => ({ log: logs.logger, account: who })
  return { clock, auth, store, service, logs, account, other, ctx }
}

const expectError = async (run: Promise<unknown>, code: string, status: number): Promise<AppError> => {
  try {
    await run
  } catch (error) {
    assert.ok(error instanceof AppError, `AppError expected, got ${String(error)}`)
    assert.equal(error.code, code)
    assert.equal(error.statusCode, status)
    return error
  }
  assert.fail('expected a failure')
}

const EDUCATION = { institution: 'NED University', qualification: 'BE', fieldOfStudy: null, startYear: 2018, endYear: 2022, isCurrent: false, description: null }
const EXPERIENCE = { organization: 'Org', title: 'Engineer', location: null, startYear: 2022, startMonth: 9, endYear: null, endMonth: null, isCurrent: true, description: null }
const ACHIEVEMENT = { kind: 'award' as const, title: 'Prize', issuer: null, issuedYear: 2024, issuedMonth: null, description: null }

describe('profile service: head profile', () => {
  it('answers an account with no profile row as an empty private profile without creating anything', async () => {
    const h = harness()
    const view = await h.service.get(h.ctx())
    assert.equal(view.displayName, 'Member One')
    assert.equal(view.aggregate.profile, undefined)
    assert.deepEqual([view.aggregate.education, view.aggregate.experience, view.aggregate.skills, view.aggregate.achievements], [[], [], [], []])
    assert.equal(view.completion.percent, 0)
    assert.equal(h.store.profiles.size, 0, 'GET is read-only')
    assert.deepEqual(h.store.writes, [])
  })

  it('creates the row lazily on the first head write and updates the canonical display name in the same unit', async () => {
    const h = harness()
    const view = await h.service.update({ ...h.ctx(), patch: { displayName: 'Member Renamed', headline: 'Engineer' } })
    assert.equal(view.displayName, 'Member Renamed')
    assert.equal(h.auth.accounts.get(h.account.id)!.displayName, 'Member Renamed', 'accounts is the only home of the display name')
    assert.equal(h.store.profiles.get(h.account.id)!.headline, 'Engineer')
    assert.equal(view.completion.percent, 15)
    assert.deepEqual(h.store.writes, ['updateProfile'])
    const account = h.auth.accounts.get(h.account.id)!
    assert.equal(account.email, 'member@example.test')
    assert.equal(account.status, 'active')
    assert.equal(account.category, 'student')
  })

  it('a display-name-only patch does not create a profile row', async () => {
    const h = harness()
    await h.service.update({ ...h.ctx(), patch: { displayName: 'Only Name' } })
    assert.equal(h.store.profiles.size, 0)
    assert.equal(h.auth.accounts.get(h.account.id)!.displayName, 'Only Name')
  })

  it('refuses every write for a non-active account but still serves reads', async () => {
    const h = harness()
    h.auth.setStatus(h.account.id, 'suspended')
    const suspended = { ...h.account, status: 'suspended' as const }
    await expectError(h.service.update({ ...h.ctx(suspended), patch: { headline: 'x' } }), AUTH_ERROR_CODES.accountInactive, 403)
    await expectError(h.service.addEducation({ ...h.ctx(suspended), record: EDUCATION }), AUTH_ERROR_CODES.accountInactive, 403)
    await expectError(h.service.replaceSkills({ ...h.ctx(suspended), skills: [{ skill: 'x', level: null }] }), AUTH_ERROR_CODES.accountInactive, 403)
    await expectError(h.service.deleteEducation({ ...h.ctx(suspended), id: '0f5b7a1e-2c3d-4e5f-8a9b-0c1d2e3f4a5b' }), AUTH_ERROR_CODES.accountInactive, 403)
    assert.deepEqual(h.store.writes, [])
    assert.equal((await h.service.get(h.ctx(suspended))).completion.percent, 0)
  })

  it('a store failure propagates unchanged and leaves nothing written', async () => {
    const h = harness()
    h.store.failNextWith = new Error('connection reset (secret-in-message)')
    await assert.rejects(h.service.update({ ...h.ctx(), patch: { displayName: 'Renamed', headline: 'x' } }), /connection reset/)
    assert.equal(h.auth.accounts.get(h.account.id)!.displayName, 'Member One')
    assert.equal(h.store.profiles.size, 0)
  })
})

describe('profile service: education, experience and achievements', () => {
  it('creates with server-assigned contiguous positions and reports the ceiling as 409 with the collection and limit', async () => {
    const h = harness()
    for (let i = 0; i < PROFILE_RECORD_LIMITS.education; i += 1) {
      const record = await h.service.addEducation({ ...h.ctx(), record: EDUCATION })
      assert.equal(record.position, i)
      assert.equal(record.accountId, h.account.id)
    }
    const error = await expectError(h.service.addEducation({ ...h.ctx(), record: EDUCATION }), PROFILE_ERROR_CODES.limitReached, 409)
    assert.deepEqual(error.details, [{ path: 'education', message: `allows at most ${PROFILE_RECORD_LIMITS.education} records` }])
    assert.equal(h.store.education.length, PROFILE_RECORD_LIMITS.education)
  })

  it('applies the date rules on create before touching the store', async () => {
    const h = harness()
    const future = await expectError(h.service.addEducation({ ...h.ctx(), record: { ...EDUCATION, startYear: 2027, endYear: null } }), VALIDATION_FAILED_CODE, 400)
    assert.deepEqual(future.details, [{ path: 'startYear', message: DATE_RULES.future }])
    const before = await expectError(h.service.addEducation({ ...h.ctx(), record: { ...EDUCATION, startYear: 2020, endYear: 2019 } }), VALIDATION_FAILED_CODE, 400)
    assert.deepEqual(before.details, [{ path: 'endYear', message: DATE_RULES.endBeforeStart }])
    const current = await expectError(h.service.addEducation({ ...h.ctx(), record: { ...EDUCATION, isCurrent: true } }), VALIDATION_FAILED_CODE, 400)
    assert.deepEqual(current.details, [{ path: 'endYear', message: DATE_RULES.endWhileCurrent }])
    const pair = await expectError(h.service.addExperience({ ...h.ctx(), record: { ...EXPERIENCE, endYear: 2023 } }), VALIDATION_FAILED_CODE, 400)
    assert.deepEqual(pair.details, [{ path: 'endMonth', message: DATE_RULES.endMonthPair }])
    const monthOnly = await expectError(h.service.addExperience({ ...h.ctx(), record: { ...EXPERIENCE, endMonth: 3 } }), VALIDATION_FAILED_CODE, 400)
    assert.deepEqual(monthOnly.details, [{ path: 'endYear', message: DATE_RULES.endPair }])
    const futureMonth = await expectError(h.service.addExperience({ ...h.ctx(), record: { ...EXPERIENCE, startYear: 2027, startMonth: 1 } }), VALIDATION_FAILED_CODE, 400)
    assert.deepEqual(futureMonth.details, [{ path: 'startYear', message: DATE_RULES.future }])
    assert.equal(futureMonth.details?.length, 1)
    assert.deepEqual(h.store.writes, [])
    // The clock is 10 Dec 2026: December 2026 is this month, so it is allowed.
    const ok = await h.service.addExperience({ ...h.ctx(), record: { ...EXPERIENCE, startYear: 2026, startMonth: 12, isCurrent: true } })
    assert.equal(ok.position, 0)
    const issue = await expectError(h.service.addAchievement({ ...h.ctx(), record: { ...ACHIEVEMENT, issuedYear: null, issuedMonth: 4 } }), VALIDATION_FAILED_CODE, 400)
    assert.deepEqual(issue.details, [{ path: 'issuedMonth', message: DATE_RULES.monthNeedsYear }])
  })

  it('re-validates a partial update against the merged record inside the store', async () => {
    const h = harness()
    const created = await h.service.addEducation({ ...h.ctx(), record: EDUCATION })
    const error = await expectError(h.service.updateEducation({ ...h.ctx(), id: created.id, patch: { startYear: 2023 } }), VALIDATION_FAILED_CODE, 400)
    assert.deepEqual(error.details, [{ path: 'endYear', message: DATE_RULES.endBeforeStart }], 'the stored end year 2022 is now before the new start')
    assert.equal(h.store.education[0]!.startYear, 2018, 'nothing changed')
    const updated = await h.service.updateEducation({ ...h.ctx(), id: created.id, patch: { startYear: 2023, endYear: null, isCurrent: true } })
    assert.equal(updated.startYear, 2023)
    assert.equal(updated.isCurrent, true)
    assert.equal(updated.position, 0, 'position is untouched by a content update')
  })

  it('renumbers the following records one by one after a deletion and keeps other accounts untouched', async () => {
    const h = harness()
    const ids: string[] = []
    for (let i = 0; i < 4; i += 1) ids.push((await h.service.addExperience({ ...h.ctx(), record: EXPERIENCE })).id)
    const foreign = await h.service.addExperience({ ...h.ctx(h.other), record: EXPERIENCE })
    await h.service.deleteExperience({ ...h.ctx(), id: ids[1]! })
    const mine = h.store.experience.filter((row) => row.accountId === h.account.id).sort((a, b) => a.position - b.position)
    assert.deepEqual(
      mine.map((row) => [row.id, row.position]),
      [
        [ids[0], 0],
        [ids[2], 1],
        [ids[3], 2],
      ],
    )
    assert.equal(h.store.experience.find((row) => row.id === foreign.id)!.position, 0, 'the other account keeps its own numbering')
    const next = await h.service.addExperience({ ...h.ctx(), record: EXPERIENCE })
    assert.equal(next.position, 3, 'the freed slot is reused at the end')
  })

  it('answers 404 for a missing record and the same 404 for another account’s record, on update and delete', async () => {
    const h = harness()
    const foreign = await h.service.addAchievement({ ...h.ctx(h.other), record: ACHIEVEMENT })
    const missing = await expectError(h.service.updateAchievement({ ...h.ctx(), id: '0f5b7a1e-2c3d-4e5f-8a9b-0c1d2e3f4a5b', patch: { title: 'x' } }), PROFILE_ERROR_CODES.recordNotFound, 404)
    const stolen = await expectError(h.service.updateAchievement({ ...h.ctx(), id: foreign.id, patch: { title: 'x' } }), PROFILE_ERROR_CODES.recordNotFound, 404)
    assert.equal(missing.message, stolen.message)
    await expectError(h.service.deleteAchievement({ ...h.ctx(), id: foreign.id }), PROFILE_ERROR_CODES.recordNotFound, 404)
    assert.equal(h.store.achievements[0]!.title, 'Prize')
    assert.equal(h.store.achievements.length, 1)
  })

  it('logs the operation and outcome but never the content', async () => {
    const h = harness()
    await h.service.addAchievement({ ...h.ctx(), record: { ...ACHIEVEMENT, title: 'Very Secret Prize Name' } })
    const raw = h.logs.raw()
    assert.ok(raw.includes('profile.achievement.add'))
    assert.ok(raw.includes('created'))
    assert.ok(!raw.includes('Very Secret') && !raw.includes(h.account.email))
  })
})

describe('profile service: skills', () => {
  it('derives keys, preserves order and replaces the whole list atomically', async () => {
    const h = harness()
    const first = await h.service.replaceSkills({ ...h.ctx(), skills: [{ skill: 'TypeScript', level: 'advanced' }, { skill: 'SQL', level: null }] })
    assert.deepEqual(
      first.map((s) => [s.skillKey, s.skill, s.level, s.position]),
      [
        ['typescript', 'TypeScript', 'advanced', 0],
        ['sql', 'SQL', null, 1],
      ],
    )
    const second = await h.service.replaceSkills({ ...h.ctx(), skills: [{ skill: 'Go', level: null }] })
    assert.deepEqual(second.map((s) => s.skillKey), ['go'])
    assert.deepEqual(h.store.skills.filter((s) => s.accountId === h.account.id).map((s) => s.skillKey), ['go'])
    assert.deepEqual(await h.service.replaceSkills({ ...h.ctx(), skills: [] }), [])
    assert.equal(h.store.skills.filter((s) => s.accountId === h.account.id).length, 0)
  })

  it('refuses the whole list on a normalised duplicate and leaves the previous list intact', async () => {
    const h = harness()
    await h.service.replaceSkills({ ...h.ctx(), skills: [{ skill: 'Keep', level: null }] })
    const error = await expectError(
      h.service.replaceSkills({ ...h.ctx(), skills: [{ skill: 'JavaScript', level: null }, { skill: 'Python', level: null }, { skill: 'Ｊａｖａｓｃｒｉｐｔ', level: null }] }),
      VALIDATION_FAILED_CODE,
      400,
    )
    assert.deepEqual(error.details, [{ path: 'skills.2.skill', message: SKILL_LIST_RULES.duplicate }])
    assert.deepEqual(h.store.skills.map((s) => s.skillKey), ['keep'])
    assert.deepEqual(h.store.writes, ['replaceSkills'], 'the refused request never reached the store')
  })

  it('reports the ceiling as 409 before deriving anything and refuses a key that normalises too long', async () => {
    const h = harness()
    const tooMany = Array.from({ length: PROFILE_RECORD_LIMITS.skills + 1 }, (_, i) => ({ skill: `Skill ${i}`, level: null }))
    const error = await expectError(h.service.replaceSkills({ ...h.ctx(), skills: tooMany }), PROFILE_ERROR_CODES.limitReached, 409)
    assert.deepEqual(error.details, [{ path: 'skills', message: `allows at most ${PROFILE_RECORD_LIMITS.skills} records` }])
    const exactly = tooMany.slice(0, PROFILE_RECORD_LIMITS.skills)
    assert.equal((await h.service.replaceSkills({ ...h.ctx(), skills: exactly })).length, PROFILE_RECORD_LIMITS.skills)
    // U+FB03 (ffi ligature) expands to three letters under NFKC: a 60-character label can exceed the key limit.
    const label = 'ﬃ'.repeat(PROFILE_TEXT_LIMITS.skill)
    const long = await expectError(h.service.replaceSkills({ ...h.ctx(), skills: [{ skill: label, level: null }] }), VALIDATION_FAILED_CODE, 400)
    assert.deepEqual(long.details, [{ path: 'skills.0.skill', message: SKILL_LIST_RULES.keyTooLong }])
  })

  it('prepareSkillList reports every problem item once, by position', () => {
    const result = prepareSkillList([
      { skill: 'A', level: null },
      { skill: 'a', level: null },
      { skill: 'B', level: 'expert' },
      { skill: ' b ', level: null },
    ])
    assert.equal(result.ok, false)
    if (!result.ok) {
      assert.deepEqual(result.details, [
        { path: 'skills.1.skill', message: SKILL_LIST_RULES.duplicate },
        { path: 'skills.3.skill', message: SKILL_LIST_RULES.duplicate },
      ])
    }
    const ok = prepareSkillList([{ skill: 'Ć', level: null }])
    assert.equal(ok.ok, true)
    if (ok.ok) assert.deepEqual(ok.skills, [{ skill: 'Ć', skillKey: 'ć', level: null }])
  })
})
