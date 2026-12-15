import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { drizzle } from 'drizzle-orm/node-postgres'
import type { Pool } from 'pg'
import { schema } from '../src/db/schema/index.js'
import { DrizzleProfileStore } from '../src/profile/store.drizzle.js'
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
