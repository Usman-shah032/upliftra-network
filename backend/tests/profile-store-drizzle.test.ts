import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { drizzle } from 'drizzle-orm/node-postgres'
import type { Pool } from 'pg'
import { schema } from '../src/db/schema/index.js'
import { DrizzleProfileStore } from '../src/profile/store.drizzle.js'
import { StoreCommitUncertainError } from '../src/profile/store.js'
import { FakePool } from './support/fake-pg.js'
import { assertTransaction, auditPrivileges } from './support/sql-audit.js'

/**
 * What SQL the profile store sends and how it drives each transaction,
 * recorded by the fake pool. Every statement is checked against the
 * runtime privilege matrix. Nothing here proves what PostgreSQL does with
 * the statements; that remains owner-run verification.
 */

const ACCOUNT_ID = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d'
const RECORD_ID = '2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e'
const OTHER_ID = '3c4d5e6f-7a8b-4c9d-8e0f-2a3b4c5d6e7f'
const THIRD_ID = '4d5e6f7a-8b9c-4d0e-9f1a-3b4c5d6e7f8a'
const T0 = new Date('2026-12-10T10:00:00.000Z')
const TODAY = { year: 2026, month: 12 }
const ACTIVE = [ACCOUNT_ID, 'active', 'Member One']
const LOCK = /from "upliftra"\."accounts" where "upliftra"\."accounts"\."id" = \$1 limit \$2 for no key update$/

const EDUCATION_ROW = [RECORD_ID, ACCOUNT_ID, 0, 'NED University', 'BE', null, 2018, 2022, false, null, T0, T0]
const EDUCATION = { institution: 'NED University', qualification: 'BE', fieldOfStudy: null, startYear: 2018, endYear: 2022, isCurrent: false, description: null }
const EXPERIENCE = { organization: 'Org', title: 'Engineer', location: null, startYear: 2022, startMonth: 9, endYear: null, endMonth: null, isCurrent: true, description: null }
const ACHIEVEMENT = { kind: 'award' as const, title: 'Prize', issuer: null, issuedYear: 2024, issuedMonth: null, description: null }

function harness() {
  const pool = new FakePool()
  const store = new DrizzleProfileStore(drizzle({ client: pool as unknown as Pool, schema }))
  return { pool, store }
}

describe('DrizzleProfileStore: loadProfile', () => {
  it('reads the head row and the four child lists by account id, ordered by position, outside any transaction', async () => {
    const { pool, store } = harness()
    pool.respond(/from "upliftra"\."profiles"/, { rows: [[ACCOUNT_ID, 'Engineer', null, 'Karachi', 'members', T0, T0]] })
    pool.respond(/from "upliftra"\."profile_skills"/, { rows: [[ACCOUNT_ID, 'sql', 'SQL', 'advanced', 1, T0], [ACCOUNT_ID, 'typescript', 'TypeScript', null, 0, T0]] })
    const aggregate = await store.loadProfile(ACCOUNT_ID)
    assert.deepEqual(aggregate.profile, { accountId: ACCOUNT_ID, headline: 'Engineer', about: null, location: 'Karachi', visibility: 'members', createdAt: T0, updatedAt: T0 })
    assert.deepEqual(aggregate.skills.map((s) => s.skillKey), ['sql', 'typescript'], 'rows come back as the database ordered them')
    assert.deepEqual([aggregate.education, aggregate.experience, aggregate.achievements], [[], [], []])
    const texts = pool.texts()
    assert.equal(texts.length, 5)
    assert.match(texts[0]!, /^select .* from "upliftra"\."profiles" where "upliftra"\."profiles"\."account_id" = \$1 limit \$2$/)
    for (const table of ['profile_education', 'profile_experience', 'profile_skills', 'profile_achievements']) {
      const text = texts.find((t) => t.includes(`from "upliftra"."${table}"`))
      assert.ok(text, table)
      assert.match(text, new RegExp(`where "upliftra"\\."${table}"\\."account_id" = \\$1 order by "upliftra"\\."${table}"\\."position" asc$`))
    }
    for (const query of pool.queries) {
      assert.equal(query.client, 'pool')
      assert.equal(query.values[0], ACCOUNT_ID)
    }
    auditPrivileges(pool.queries)
  })

  it('reports no head row as undefined and refuses a vocabulary value it does not know', async () => {
    const { pool, store } = harness()
    assert.equal((await store.loadProfile(ACCOUNT_ID)).profile, undefined)
    const bad = harness()
    bad.pool.respond(/from "upliftra"\."profiles"/, { rows: [[ACCOUNT_ID, null, null, null, 'public', T0, T0]] })
    await assert.rejects(bad.store.loadProfile(ACCOUNT_ID), /unexpected profile visibility/)
  })
})

describe('DrizzleProfileStore: updateProfile', () => {
  it('locks the account first, updates the display name on accounts, upserts the head and re-reads, all in one transaction', async () => {
    const { pool, store } = harness()
    pool.respond(LOCK, { rows: [ACTIVE] })
    pool.respond(/^update "upliftra"\."accounts"/, { rows: [['Member Renamed']] })
    pool.respond(/^select .* from "upliftra"\."profiles"/, { rows: [[ACCOUNT_ID, 'Engineer', null, null, 'private', T0, T0]] })
    const outcome = await store.updateProfile({ accountId: ACCOUNT_ID, patch: { displayName: 'Member Renamed', headline: 'Engineer' } })
    assert.equal(outcome.kind, 'updated')
    if (outcome.kind !== 'updated') return
    assert.equal(outcome.displayName, 'Member Renamed')
    assert.equal(outcome.aggregate.profile?.headline, 'Engineer')
    const texts = pool.texts()
    assert.equal(texts[0], 'begin')
    assert.match(texts[1]!, /^select "id", "status", "display_name" from "upliftra"\."accounts" where "upliftra"\."accounts"\."id" = \$1 limit \$2 for no key update$/)
    assert.match(texts[2]!, /^update "upliftra"\."accounts" set "display_name" = \$1, "updated_at" = now\(\) where "upliftra"\."accounts"\."id" = \$2 returning "display_name"$/)
    assert.deepEqual(pool.queries[2]!.values, ['Member Renamed', ACCOUNT_ID])
    assert.match(texts[3]!, /^insert into "upliftra"\."profiles" \("account_id", "headline", "about", "location", "visibility", "created_at", "updated_at"\) values \(\$1, \$2, default, default, default, default, default\) on conflict \("account_id"\) do update set "headline" = \$3, "updated_at" = now\(\)$/)
    assert.deepEqual(pool.queries[3]!.values, [ACCOUNT_ID, 'Engineer', 'Engineer'])
    assert.ok(texts.slice(4, 9).every((t) => t.startsWith('select')), 'the aggregate is re-read inside the transaction')
    assert.equal(texts.at(-1), 'commit')
    assertTransaction(pool, 'commit')
    auditPrivileges(pool.queries)
  })

  it('touches only what the patch names: no accounts update without a display name, no profiles row without a head field', async () => {
    const nameOnly = harness()
    nameOnly.pool.respond(LOCK, { rows: [ACTIVE] })
    nameOnly.pool.respond(/^update "upliftra"\."accounts"/, { rows: [['New Name']] })
    await nameOnly.store.updateProfile({ accountId: ACCOUNT_ID, patch: { displayName: 'New Name' } })
    assert.ok(!nameOnly.pool.texts().some((t) => t.startsWith('insert')), 'no profiles row is created for a name-only patch')
    const headOnly = harness()
    headOnly.pool.respond(LOCK, { rows: [ACTIVE] })
    const outcome = await headOnly.store.updateProfile({ accountId: ACCOUNT_ID, patch: { about: null, visibility: 'members' } })
    assert.equal(outcome.kind === 'updated' && outcome.displayName, 'Member One', 'the locked row supplies the unchanged name')
    const texts = headOnly.pool.texts()
    assert.ok(!texts.some((t) => t.startsWith('update "upliftra"."accounts"')))
    const insert = texts.find((t) => t.startsWith('insert'))!
    assert.match(insert, /do update set "about" = \$\d, "visibility" = \$\d, "updated_at" = now\(\)$/)
    assert.ok(!insert.includes('"headline" = $'), 'an absent field is never written')
    auditPrivileges(headOnly.pool.queries)
  })

  it('refuses a non-active or vanished account under the lock and rolls back without writing', async () => {
    const suspended = harness()
    suspended.pool.respond(LOCK, { rows: [[ACCOUNT_ID, 'suspended', 'Member One']] })
    assert.deepEqual(await suspended.store.updateProfile({ accountId: ACCOUNT_ID, patch: { displayName: 'x', headline: 'y' } }), { kind: 'account_inactive' })
    assert.equal(suspended.pool.texts().filter((t) => t.startsWith('update') || t.startsWith('insert')).length, 0)
    assertTransaction(suspended.pool, 'commit')
    const gone = harness()
    assert.deepEqual(await gone.store.updateProfile({ accountId: ACCOUNT_ID, patch: { headline: 'y' } }), { kind: 'account_inactive' })
  })

  it('rolls back and propagates when a statement fails mid-transaction', async () => {
    const { pool, store } = harness()
    pool.respond(LOCK, { rows: [ACTIVE] })
    pool.respond(/^update "upliftra"\."accounts"/, { rows: [['Renamed']] })
    pool.respond(/^insert into "upliftra"\."profiles"/, FakePool.pgError('23514', 'profiles_headline_check'))
    await assert.rejects(store.updateProfile({ accountId: ACCOUNT_ID, patch: { displayName: 'Renamed', headline: 'bad' } }), (error: { cause?: { code?: string } }) => error.cause?.code === '23514')
    assertTransaction(pool, 'rollback')
  })
})

describe('DrizzleProfileStore: adding child records', () => {
  it('locks, counts under the lock, inserts with the next position and returns the row', async () => {
    const { pool, store } = harness()
    pool.respond(LOCK, { rows: [ACTIVE] })
    pool.respond(/count\(\*\)::int/, { rows: [[2, 2]] })
    pool.respond(/^insert into "upliftra"\."profile_education"/, { rows: [[RECORD_ID, ACCOUNT_ID, 2, 'NED University', 'BE', null, 2018, 2022, false, null, T0, T0]] })
    const outcome = await store.addEducation({ accountId: ACCOUNT_ID, record: EDUCATION, limit: 20 })
    assert.equal(outcome.kind, 'created')
    if (outcome.kind === 'created') assert.deepEqual(outcome.record, { id: RECORD_ID, accountId: ACCOUNT_ID, position: 2, ...EDUCATION, createdAt: T0, updatedAt: T0 })
    const texts = pool.texts()
    assert.deepEqual(texts.map((t) => t.split(' ')[0]), ['begin', 'select', 'select', 'insert', 'commit'])
    assert.match(texts[2]!, /^select count\(\*\)::int, \(coalesce\(max\("position"\), -1\) \+ 1\)::int from "upliftra"\."profile_education" where "upliftra"\."profile_education"\."account_id" = \$1$/)
    assert.match(texts[3]!, /^insert into "upliftra"\."profile_education" \("id", "account_id", "position", "institution", "qualification", "field_of_study", "start_year", "end_year", "is_current", "description", "created_at", "updated_at"\) values \(default, \$1, \$2, \$3, \$4, \$5, \$6, \$7, \$8, \$9, default, default\) returning /)
    assert.deepEqual(pool.queries[3]!.values.slice(0, 3), [ACCOUNT_ID, 2, 'NED University'])
    assertTransaction(pool, 'commit')
    auditPrivileges(pool.queries)
  })

  it('refuses at the ceiling by count or by max position without inserting', async () => {
    for (const row of [
      [20, 20],
      [19, 20],
      [20, 7],
    ]) {
      const { pool, store } = harness()
      pool.respond(LOCK, { rows: [ACTIVE] })
      pool.respond(/count\(\*\)::int/, { rows: [row] })
      assert.deepEqual(await store.addEducation({ accountId: ACCOUNT_ID, record: EDUCATION, limit: 20 }), { kind: 'limit_reached' }, JSON.stringify(row))
      assert.ok(!pool.texts().some((t) => t.startsWith('insert')))
      assertTransaction(pool, 'commit')
    }
  })

  it('maps a position CHECK or unique violation on the insert to the ceiling, after rolling back', async () => {
    for (const constraint of ['profile_experience_position_check', 'profile_experience_position_key']) {
      const { pool, store } = harness()
      pool.respond(LOCK, { rows: [ACTIVE] })
      pool.respond(/count\(\*\)::int/, { rows: [[1, 1]] })
      pool.respond(/^insert into "upliftra"\."profile_experience"/, FakePool.pgError('23514', constraint))
      assert.deepEqual(await store.addExperience({ accountId: ACCOUNT_ID, record: EXPERIENCE, limit: 30 }), { kind: 'limit_reached' })
      assertTransaction(pool, 'rollback')
    }
    const other = harness()
    other.pool.respond(LOCK, { rows: [ACTIVE] })
    other.pool.respond(/count\(\*\)::int/, { rows: [[1, 1]] })
    other.pool.respond(/^insert into "upliftra"\."profile_achievements"/, FakePool.pgError('23514', 'profile_achievements_title_check'))
    await assert.rejects(other.store.addAchievement({ accountId: ACCOUNT_ID, record: ACHIEVEMENT, limit: 30 }), (error: { cause?: { constraint?: string } }) => error.cause?.constraint === 'profile_achievements_title_check')
    assertTransaction(other.pool, 'rollback')
  })

  it('refuses a non-active account before counting', async () => {
    const { pool, store } = harness()
    pool.respond(LOCK, { rows: [[ACCOUNT_ID, 'deactivated', 'Member One']] })
    assert.deepEqual(await store.addAchievement({ accountId: ACCOUNT_ID, record: ACHIEVEMENT, limit: 30 }), { kind: 'account_inactive' })
    assert.deepEqual(pool.texts().map((t) => t.split(' ')[0]), ['begin', 'select', 'commit'])
  })
})

describe('DrizzleProfileStore: updating child records', () => {
  it('selects the record by id and account, merges, re-validates and updates only named columns plus updated_at', async () => {
    const { pool, store } = harness()
    pool.respond(LOCK, { rows: [ACTIVE] })
    pool.respond(/^select .* from "upliftra"\."profile_education"/, { rows: [EDUCATION_ROW] })
    pool.respond(/^update "upliftra"\."profile_education"/, { rows: [[RECORD_ID, ACCOUNT_ID, 0, 'NED University', 'BE', 'Software', 2018, 2022, false, null, T0, T0]] })
    const outcome = await store.updateEducation({ accountId: ACCOUNT_ID, id: RECORD_ID, patch: { fieldOfStudy: 'Software' }, today: TODAY })
    assert.equal(outcome.kind, 'updated')
    if (outcome.kind === 'updated') assert.equal(outcome.record.fieldOfStudy, 'Software')
    const texts = pool.texts()
    assert.match(texts[2]!, /from "upliftra"\."profile_education" where \("upliftra"\."profile_education"\."id" = \$1 and "upliftra"\."profile_education"\."account_id" = \$2\) limit \$3$/)
    assert.deepEqual(pool.queries[2]!.values, [RECORD_ID, ACCOUNT_ID, 1])
    assert.match(texts[3]!, /^update "upliftra"\."profile_education" set "institution" = \$1, "qualification" = \$2, "field_of_study" = \$3, "start_year" = \$4, "end_year" = \$5, "is_current" = \$6, "description" = \$7, "updated_at" = now\(\) where \("upliftra"\."profile_education"\."id" = \$8 and "upliftra"\."profile_education"\."account_id" = \$9\) returning /)
    assert.ok(!/^update .* set .*"position" = .* where /.test(texts[3]!), 'a content update never moves the record')
    assert.deepEqual(pool.queries[3]!.values.slice(-2), [RECORD_ID, ACCOUNT_ID])
    assertTransaction(pool, 'commit')
    auditPrivileges(pool.queries)
  })

  it('answers not_found for a record of another account (the scoped select returns nothing) and never updates', async () => {
    const { pool, store } = harness()
    pool.respond(LOCK, { rows: [ACTIVE] })
    assert.deepEqual(await store.updateExperience({ accountId: ACCOUNT_ID, id: RECORD_ID, patch: { title: 'x' }, today: TODAY }), { kind: 'not_found' })
    assert.ok(!pool.texts().some((t) => t.startsWith('update')))
    assertTransaction(pool, 'commit')
  })

  it('answers invalid with the date details when the merged record breaks a rule, without updating', async () => {
    const { pool, store } = harness()
    pool.respond(LOCK, { rows: [ACTIVE] })
    pool.respond(/^select .* from "upliftra"\."profile_education"/, { rows: [EDUCATION_ROW] })
    const outcome = await store.updateEducation({ accountId: ACCOUNT_ID, id: RECORD_ID, patch: { startYear: 2023 }, today: TODAY })
    assert.deepEqual(outcome, { kind: 'invalid', details: [{ path: 'endYear', message: 'must not be before the start' }] })
    assert.ok(!pool.texts().some((t) => t.startsWith('update')))
    assertTransaction(pool, 'commit')
  })
})

describe('DrizzleProfileStore: deleting child records', () => {
  it('deletes by id and account, then renumbers each following record with its own single-row update in ascending order', async () => {
    const { pool, store } = harness()
    pool.respond(LOCK, { rows: [ACTIVE] })
    pool.respond(/^delete from "upliftra"\."profile_achievements"/, { rows: [[1]] })
    pool.respond(/^select "id" from "upliftra"\."profile_achievements"/, { rows: [[OTHER_ID], [THIRD_ID]] })
    assert.deepEqual(await store.deleteAchievement({ accountId: ACCOUNT_ID, id: RECORD_ID }), { kind: 'deleted' })
    const texts = pool.texts()
    assert.deepEqual(texts.map((t) => t.split(' ')[0]), ['begin', 'select', 'delete', 'select', 'update', 'update', 'commit'])
    assert.match(texts[2]!, /^delete from "upliftra"\."profile_achievements" where \("upliftra"\."profile_achievements"\."id" = \$1 and "upliftra"\."profile_achievements"\."account_id" = \$2\) returning "position"$/)
    assert.match(texts[3]!, /^select "id" from "upliftra"\."profile_achievements" where \("upliftra"\."profile_achievements"\."account_id" = \$1 and "upliftra"\."profile_achievements"\."position" > \$2\) order by "upliftra"\."profile_achievements"\."position" asc$/)
    assert.deepEqual(pool.queries[3]!.values, [ACCOUNT_ID, 1])
    for (const [index, id] of [
      [4, OTHER_ID],
      [5, THIRD_ID],
    ] as const) {
      assert.match(texts[index]!, /^update "upliftra"\."profile_achievements" set "position" = "upliftra"\."profile_achievements"\."position" - 1 where \("upliftra"\."profile_achievements"\."id" = \$1 and "upliftra"\."profile_achievements"\."account_id" = \$2\)$/)
      assert.deepEqual(pool.queries[index]!.values, [id, ACCOUNT_ID])
    }
    assert.ok(!texts.some((t) => t.includes('"updated_at"')), 'renumbering is not a content change')
    assertTransaction(pool, 'commit')
    auditPrivileges(pool.queries)
  })

  it('does nothing further when the last record is deleted and answers not_found when nothing was deleted', async () => {
    const last = harness()
    last.pool.respond(LOCK, { rows: [ACTIVE] })
    last.pool.respond(/^delete from/, { rows: [[4]] })
    assert.deepEqual(await last.store.deleteEducation({ accountId: ACCOUNT_ID, id: RECORD_ID }), { kind: 'deleted' })
    assert.deepEqual(last.pool.texts().map((t) => t.split(' ')[0]), ['begin', 'select', 'delete', 'select', 'commit'])
    const none = harness()
    none.pool.respond(LOCK, { rows: [ACTIVE] })
    assert.deepEqual(await none.store.deleteExperience({ accountId: ACCOUNT_ID, id: RECORD_ID }), { kind: 'not_found' })
    assert.deepEqual(none.pool.texts().map((t) => t.split(' ')[0]), ['begin', 'select', 'delete', 'commit'])
    assertTransaction(none.pool, 'commit')
  })

  it('rolls back the deletion when a renumbering update fails', async () => {
    const { pool, store } = harness()
    pool.respond(LOCK, { rows: [ACTIVE] })
    pool.respond(/^delete from/, { rows: [[0]] })
    pool.respond(/^select "id" from/, { rows: [[OTHER_ID]] })
    pool.respond(/^update "upliftra"\."profile_education"/, FakePool.pgError('23505', 'profile_education_position_key'))
    await assert.rejects(store.deleteEducation({ accountId: ACCOUNT_ID, id: RECORD_ID }))
    assertTransaction(pool, 'rollback')
  })
})

describe('DrizzleProfileStore: replaceSkills', () => {
  it('deletes the account’s skills and inserts the new list with positions 0..n-1 in one transaction', async () => {
    const { pool, store } = harness()
    pool.respond(LOCK, { rows: [ACTIVE] })
    pool.respond(/^insert into "upliftra"\."profile_skills"/, { rows: [[ACCOUNT_ID, 'sql', 'SQL', null, 1, T0], [ACCOUNT_ID, 'typescript', 'TypeScript', 'advanced', 0, T0]] })
    const outcome = await store.replaceSkills({
      accountId: ACCOUNT_ID,
      skills: [
        { skill: 'TypeScript', skillKey: 'typescript', level: 'advanced' },
        { skill: 'SQL', skillKey: 'sql', level: null },
      ],
    })
    assert.equal(outcome.kind, 'replaced')
    if (outcome.kind === 'replaced') assert.deepEqual(outcome.skills.map((s) => [s.skillKey, s.position]), [['typescript', 0], ['sql', 1]])
    const texts = pool.texts()
    assert.deepEqual(texts.map((t) => t.split(' ')[0]), ['begin', 'select', 'delete', 'insert', 'commit'])
    assert.match(texts[2]!, /^delete from "upliftra"\."profile_skills" where "upliftra"\."profile_skills"\."account_id" = \$1$/)
    assert.match(texts[3]!, /^insert into "upliftra"\."profile_skills" \("account_id", "skill_key", "skill", "level", "position", "created_at"\) values \(\$1, \$2, \$3, \$4, \$5, default\), \(\$6, \$7, \$8, \$9, \$10, default\) returning /)
    assert.deepEqual(pool.queries[3]!.values, [ACCOUNT_ID, 'typescript', 'TypeScript', 'advanced', 0, ACCOUNT_ID, 'sql', 'SQL', null, 1])
    assertTransaction(pool, 'commit')
    auditPrivileges(pool.queries)
  })

  it('an empty list only deletes; a failed insert rolls the deletion back', async () => {
    const empty = harness()
    empty.pool.respond(LOCK, { rows: [ACTIVE] })
    assert.deepEqual(await empty.store.replaceSkills({ accountId: ACCOUNT_ID, skills: [] }), { kind: 'replaced', skills: [] })
    assert.deepEqual(empty.pool.texts().map((t) => t.split(' ')[0]), ['begin', 'select', 'delete', 'commit'])
    const failing = harness()
    failing.pool.respond(LOCK, { rows: [ACTIVE] })
    failing.pool.respond(/^insert into "upliftra"\."profile_skills"/, FakePool.pgError('23505', 'profile_skills_pkey'))
    await assert.rejects(failing.store.replaceSkills({ accountId: ACCOUNT_ID, skills: [{ skill: 'x', skillKey: 'x', level: null }] }))
    assertTransaction(failing.pool, 'rollback')
    const inactive = harness()
    inactive.pool.respond(LOCK, { rows: [[ACCOUNT_ID, 'suspended', 'Member One']] })
    assert.deepEqual(await inactive.store.replaceSkills({ accountId: ACCOUNT_ID, skills: [] }), { kind: 'account_inactive' })
    assert.ok(!inactive.pool.texts().some((t) => t.startsWith('delete')))
  })

  it('retries a serialization failure once and otherwise propagates', async () => {
    const { pool, store } = harness()
    let attempts = 0
    pool.respond(LOCK, () => (attempts++ === 0 ? FakePool.pgError('40001') : { rows: [ACTIVE] }))
    assert.deepEqual(await store.replaceSkills({ accountId: ACCOUNT_ID, skills: [] }), { kind: 'replaced', skills: [] })
    assert.equal(pool.texts().filter((t) => t === 'begin').length, 2)
    assert.equal(pool.texts().filter((t) => t === 'rollback').length, 1)
    assert.equal(pool.texts().filter((t) => t === 'commit').length, 1)
    assert.ok(pool.clients.every((c) => c.released))
    const failing = harness()
    failing.pool.respond(LOCK, FakePool.pgError('42501'))
    await assert.rejects(failing.store.deleteEducation({ accountId: ACCOUNT_ID, id: RECORD_ID }), (error: { cause?: { code?: string } }) => error.cause?.code === '42501')
    assertTransaction(failing.pool, 'rollback')
  })
})

/* ------------------------------------------------------------------------ */
/* Picture (migration 0009)                                                   */
/* ------------------------------------------------------------------------ */

const VERSION = '0123456789abcdef0123456789abcdef'
const PREVIOUS_VERSION = 'fedcba9876543210fedcba9876543210'
const OBJECT_KEY = `${ACCOUNT_ID}/${VERSION}.jpg`
const PREVIOUS_KEY = `${ACCOUNT_ID}/${PREVIOUS_VERSION}.jpg`
/** As the driver returns it: bigint columns arrive as strings. */
const PICTURE_ROW = [ACCOUNT_ID, VERSION, OBJECT_KEY, 'image/jpeg', '12345', 256, 256, T0, T0]
const PICTURE_INPUT = { version: VERSION, objectKey: OBJECT_KEY, contentType: 'image/jpeg', byteSize: 12345, width: 256, height: 256 }
const PICTURE_RECORD = { accountId: ACCOUNT_ID, version: VERSION, objectKey: OBJECT_KEY, contentType: 'image/jpeg', byteSize: 12345, width: 256, height: 256, createdAt: T0, updatedAt: T0 }
const PICTURE_COLUMN_LIST = '"account_id", "version", "object_key", "content_type", "byte_size", "width", "height", "created_at", "updated_at"'
const CURRENT_KEY = /^select "object_key" from "upliftra"\."profile_pictures" where "upliftra"\."profile_pictures"\."account_id" = \$1 limit \$2$/

describe('DrizzleProfileStore: loadPicture', () => {
  it('reads the single row by account id outside any transaction and maps the bigint size to a number', async () => {
    const { pool, store } = harness()
    pool.respond(/from "upliftra"\."profile_pictures"/, { rows: [PICTURE_ROW] })
    assert.deepEqual(await store.loadPicture(ACCOUNT_ID), PICTURE_RECORD)
    const [text] = pool.texts()
    assert.equal(text, `select ${PICTURE_COLUMN_LIST} from "upliftra"."profile_pictures" where "upliftra"."profile_pictures"."account_id" = $1 limit $2`)
    assert.deepEqual(pool.queries[0]!.values, [ACCOUNT_ID, 1])
    assert.equal(pool.queries[0]!.client, 'pool')
    auditPrivileges(pool.queries)
    assert.equal(await harness().store.loadPicture(ACCOUNT_ID), undefined)
  })
})

describe('DrizzleProfileStore: replacePicture', () => {
  it('first picture: locks the account, finds no current row, inserts the row with the given content type, returns it, commits', async () => {
    const { pool, store } = harness()
    pool.respond(LOCK, { rows: [ACTIVE] })
    pool.respond(/^insert into "upliftra"\."profile_pictures"/, { rows: [PICTURE_ROW] })
    const outcome = await store.replacePicture({ accountId: ACCOUNT_ID, picture: PICTURE_INPUT })
    assert.deepEqual(outcome, { kind: 'replaced', record: PICTURE_RECORD, previousObjectKey: null })
    const texts = pool.texts()
    assert.equal(texts[0], 'begin')
    assert.match(texts[1]!, LOCK)
    assert.match(texts[2]!, CURRENT_KEY)
    assert.equal(
      texts[3],
      `insert into "upliftra"."profile_pictures" (${PICTURE_COLUMN_LIST}) values ($1, $2, $3, $4, $5, $6, $7, default, default) returning ${PICTURE_COLUMN_LIST}`,
    )
    assert.deepEqual(pool.queries[3]!.values, [ACCOUNT_ID, VERSION, OBJECT_KEY, 'image/jpeg', 12345, 256, 256])
    assert.equal(texts[4], 'commit')
    assert.equal(texts.length, 5)
    assertTransaction(pool, 'commit')
    auditPrivileges(pool.queries)
  })

  it('replacement: updates version, key, facts and updated_at on the existing row (never content_type, account_id or created_at) and reports the previous key', async () => {
    const { pool, store } = harness()
    pool.respond(LOCK, { rows: [ACTIVE] })
    pool.respond(CURRENT_KEY, { rows: [[PREVIOUS_KEY]] })
    pool.respond(/^update "upliftra"\."profile_pictures"/, { rows: [PICTURE_ROW] })
    const outcome = await store.replacePicture({ accountId: ACCOUNT_ID, picture: PICTURE_INPUT })
    assert.deepEqual(outcome, { kind: 'replaced', record: PICTURE_RECORD, previousObjectKey: PREVIOUS_KEY })
    const texts = pool.texts()
    assert.equal(
      texts[3],
      `update "upliftra"."profile_pictures" set "version" = $1, "object_key" = $2, "byte_size" = $3, "width" = $4, "height" = $5, "updated_at" = now() where "upliftra"."profile_pictures"."account_id" = $6 returning ${PICTURE_COLUMN_LIST}`,
    )
    assert.deepEqual(pool.queries[3]!.values, [VERSION, OBJECT_KEY, 12345, 256, 256, ACCOUNT_ID])
    assert.ok(!texts.some((t) => t.startsWith('insert')))
    assert.equal(texts.at(-1), 'commit')
    assertTransaction(pool, 'commit')
    auditPrivileges(pool.queries)
  })

  it('refuses a non-active or vanished account under the lock without reading or writing the picture row', async () => {
    const suspended = harness()
    suspended.pool.respond(LOCK, { rows: [[ACCOUNT_ID, 'suspended', 'Member One']] })
    assert.deepEqual(await suspended.store.replacePicture({ accountId: ACCOUNT_ID, picture: PICTURE_INPUT }), { kind: 'account_inactive' })
    assert.equal(suspended.pool.texts().filter((t) => t.includes('profile_pictures')).length, 0)
    assertTransaction(suspended.pool, 'commit')
    const gone = harness()
    assert.deepEqual(await gone.store.replacePicture({ accountId: ACCOUNT_ID, picture: PICTURE_INPUT }), { kind: 'account_inactive' })
    const deleting = harness()
    deleting.pool.respond(LOCK, { rows: [[ACCOUNT_ID, 'deleting', 'Member One']] })
    assert.deepEqual(await deleting.store.replacePicture({ accountId: ACCOUNT_ID, picture: PICTURE_INPUT }), { kind: 'account_inactive' })
  })

  it('a failure before the commit (a unique violation on the object key, say) propagates as itself: a definite rollback', async () => {
    const { pool, store } = harness()
    pool.respond(LOCK, { rows: [ACTIVE] })
    pool.respond(/^insert into "upliftra"\."profile_pictures"/, FakePool.pgError('23505', 'profile_pictures_object_key_key'))
    await assert.rejects(
      store.replacePicture({ accountId: ACCOUNT_ID, picture: PICTURE_INPUT }),
      (error: unknown) => !(error instanceof StoreCommitUncertainError) && error instanceof Error,
    )
    assertTransaction(pool, 'rollback')
    assert.equal(pool.texts().filter((t) => t === 'begin').length, 1, 'a unique violation is not retried')
  })

  it('a failure at COMMIT is reported as StoreCommitUncertainError with the driver failure as its cause', async () => {
    const { pool, store } = harness()
    pool.respond(LOCK, { rows: [ACTIVE] })
    pool.respond(/^insert into "upliftra"\."profile_pictures"/, { rows: [PICTURE_ROW] })
    const lostConnection = FakePool.pgError('08006')
    pool.respond(/^commit$/, lostConnection)
    await assert.rejects(store.replacePicture({ accountId: ACCOUNT_ID, picture: PICTURE_INPUT }), (error: unknown) => {
      assert.ok(error instanceof StoreCommitUncertainError)
      assert.equal(error.name, 'StoreCommitUncertainError')
      let cause: unknown = error.cause
      for (let depth = 0; depth < 5 && cause !== lostConnection && typeof cause === 'object' && cause !== null; depth += 1) cause = (cause as { cause?: unknown }).cause
      assert.equal(cause, lostConnection, 'the driver failure is kept as the cause')
      return true
    })
    assert.equal(pool.texts().filter((t) => t === 'begin').length, 1, 'an uncertain commit is never retried blindly')
    assert.ok(pool.texts().includes('commit'))
    const plain = harness()
    plain.pool.respond(LOCK, { rows: [ACTIVE] })
    plain.pool.respond(/^insert into "upliftra"\."profile_pictures"/, { rows: [PICTURE_ROW] })
    plain.pool.respond(/^commit$/, new Error('socket hang up'))
    await assert.rejects(plain.store.replacePicture({ accountId: ACCOUNT_ID, picture: PICTURE_INPUT }), (error: unknown) => error instanceof StoreCommitUncertainError)
  })

  it('a serialization failure at COMMIT, which PostgreSQL only reports for a rolled-back transaction, is retried once like any other', async () => {
    const { pool, store } = harness()
    pool.respond(LOCK, { rows: [ACTIVE] })
    pool.respond(/^insert into "upliftra"\."profile_pictures"/, { rows: [PICTURE_ROW] })
    let commits = 0
    pool.respond(/^commit$/, () => (commits++ === 0 ? FakePool.pgError('40001') : { rows: [] }))
    const outcome = await store.replacePicture({ accountId: ACCOUNT_ID, picture: PICTURE_INPUT })
    assert.equal(outcome.kind, 'replaced')
    assert.equal(pool.texts().filter((t) => t === 'begin').length, 2)
    assert.equal(commits, 2)
    auditPrivileges(pool.queries)
  })
})

describe('DrizzleProfileStore: deletePicture', () => {
  it('locks the account, deletes the row and reports the object key it referenced, in one committed transaction', async () => {
    const { pool, store } = harness()
    pool.respond(LOCK, { rows: [ACTIVE] })
    pool.respond(/^delete from "upliftra"\."profile_pictures"/, { rows: [[OBJECT_KEY]] })
    assert.deepEqual(await store.deletePicture({ accountId: ACCOUNT_ID }), { kind: 'deleted', objectKey: OBJECT_KEY })
    const texts = pool.texts()
    assert.deepEqual([texts[0], texts.at(-1)], ['begin', 'commit'])
    assert.match(texts[1]!, LOCK)
    assert.equal(texts[2], 'delete from "upliftra"."profile_pictures" where "upliftra"."profile_pictures"."account_id" = $1 returning "object_key"')
    assert.deepEqual(pool.queries[2]!.values, [ACCOUNT_ID])
    assertTransaction(pool, 'commit')
    auditPrivileges(pool.queries)
  })

  it('reports not_found when there is no row, refuses an inactive account, and wraps a commit failure as uncertain', async () => {
    const none = harness()
    none.pool.respond(LOCK, { rows: [ACTIVE] })
    assert.deepEqual(await none.store.deletePicture({ accountId: ACCOUNT_ID }), { kind: 'not_found' })
    const inactive = harness()
    inactive.pool.respond(LOCK, { rows: [[ACCOUNT_ID, 'suspended', 'Member One']] })
    assert.deepEqual(await inactive.store.deletePicture({ accountId: ACCOUNT_ID }), { kind: 'account_inactive' })
    assert.ok(!inactive.pool.texts().some((t) => t.startsWith('delete')))
    const uncertain = harness()
    uncertain.pool.respond(LOCK, { rows: [ACTIVE] })
    uncertain.pool.respond(/^delete from "upliftra"\."profile_pictures"/, { rows: [[OBJECT_KEY]] })
    uncertain.pool.respond(/^commit$/, FakePool.pgError('57P01'))
    await assert.rejects(uncertain.store.deletePicture({ accountId: ACCOUNT_ID }), (error: unknown) => error instanceof StoreCommitUncertainError)
  })
})
