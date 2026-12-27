import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { drizzle } from 'drizzle-orm/node-postgres'
import type { Pool } from 'pg'
import { schema } from '../src/db/schema/index.js'
import { DrizzleMembersStore } from '../src/members/store.drizzle.js'
import { FakePool } from './support/fake-pg.js'
import { auditPrivileges } from './support/sql-audit.js'

/**
 * What SQL the members store sends, recorded by the fake pool: plain
 * SELECTs outside any transaction, every one inside the runtime privilege
 * matrix, with the visibility policy in the predicates. Nothing here proves
 * what PostgreSQL does with the statements; that remains owner-run
 * verification.
 */

const ACCOUNT_ID = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d'
const OTHER_ID = '3c4d5e6f-7a8b-4c9d-8e0f-2a3b4c5d6e7f'
const T0 = new Date('2026-12-10T10:00:00.000Z')
const V1 = 'a'.repeat(32)

function harness() {
  const pool = new FakePool()
  const store = new DrizzleMembersStore(drizzle({ client: pool as unknown as Pool, schema }))
  return { pool, store }
}

describe('DrizzleMembersStore: findMemberHead', () => {
  it('reads the account with its profile head left-joined, then the approved roles, by account id and outside any transaction', async () => {
    const { pool, store } = harness()
    pool.respond(/from "upliftra"\."accounts"/, { rows: [[ACCOUNT_ID, 'Member One', 'active', 'members']] })
    pool.respond(/from "upliftra"\."account_roles"/, { rows: [['recruiter'], ['mentor'], ['unknown-role']] })
    const head = await store.findMemberHead(ACCOUNT_ID)
    assert.deepEqual(head, { accountId: ACCOUNT_ID, displayName: 'Member One', status: 'active', visibility: 'members', approvedRoles: ['mentor', 'recruiter'] })
    const texts = pool.texts()
    assert.equal(texts.length, 2)
    assert.match(texts[0]!, /^select .* from "upliftra"\."accounts" left join "upliftra"\."profiles" on "upliftra"\."profiles"\."account_id" = "upliftra"\."accounts"\."id" where "upliftra"\."accounts"\."id" = \$1 limit \$2$/)
    assert.match(texts[1]!, /^select "role" from "upliftra"\."account_roles" where \("upliftra"\."account_roles"\."account_id" = \$1 and "upliftra"\."account_roles"\."status" = \$2\)$/)
    assert.deepEqual(pool.queries[1]!.values, [ACCOUNT_ID, 'approved'])
    for (const query of pool.queries) assert.equal(query.client, 'pool')
    auditPrivileges(pool.queries)
  })

  it('reports no profile row as an undefined visibility, no account as undefined, and refuses vocabulary drift', async () => {
    const { pool, store } = harness()
    pool.respond(/from "upliftra"\."accounts"/, { rows: [[ACCOUNT_ID, 'Member One', 'active', null]] })
    const head = await store.findMemberHead(ACCOUNT_ID)
    assert.equal(head?.visibility, undefined)
    assert.deepEqual(head?.approvedRoles, [])
    assert.equal(await harness().store.findMemberHead(ACCOUNT_ID), undefined)
    const drift = harness()
    drift.pool.respond(/from "upliftra"\."accounts"/, { rows: [[ACCOUNT_ID, 'Member One', 'archived', 'members']] })
    await assert.rejects(drift.store.findMemberHead(ACCOUNT_ID), /unexpected account status/)
  })
})

describe('DrizzleMembersStore: listMentors', () => {
  const COLUMNS = (id: string, name: string, picture = false) => [id, name, 'Engineer', 'Karachi', ...(picture ? [V1, `${id}/${V1}.jpg`, 'image/jpeg', 10, 256, 256, T0, T0] : [null, null, null, null, null, null, null, null])]

  it('encodes the whole visibility policy in one SELECT, ordered by display name in the "C" collation then id, limit + 1, then the skills of the page', async () => {
    const { pool, store } = harness()
    pool.respond(/from "upliftra"\."accounts"/, { rows: [COLUMNS(ACCOUNT_ID, 'Ali', true), COLUMNS(OTHER_ID, 'Zara')] })
    pool.respond(/from "upliftra"\."profile_skills"/, { rows: [[OTHER_ID, 'sql', 'SQL', 'advanced', 0, T0], [OTHER_ID, 'python', 'Python', null, 1, T0], [OTHER_ID, 'go', 'Go', null, 2, T0]] })
    const page = await store.listMentors({ after: undefined, limit: 20, skillsPerMember: 2 })
    assert.equal(page.hasMore, false)
    assert.equal(page.items.length, 2)
    assert.deepEqual(page.items[0]!.picture, { accountId: ACCOUNT_ID, version: V1, objectKey: `${ACCOUNT_ID}/${V1}.jpg`, contentType: 'image/jpeg', byteSize: 10, width: 256, height: 256, createdAt: T0, updatedAt: T0 })
    assert.equal(page.items[1]!.picture, undefined)
    assert.deepEqual(page.items[1]!.skills.map((s) => s.skillKey), ['sql', 'python'], 'capped per member, in position order')
    assert.deepEqual(page.items[0]!.skills, [])

    const texts = pool.texts()
    assert.equal(texts.length, 2)
    const directory = texts[0]!
    assert.match(directory, /^select .* from "upliftra"\."accounts" inner join "upliftra"\."profiles" on "upliftra"\."profiles"\."account_id" = "upliftra"\."accounts"\."id" inner join "upliftra"\."account_roles" on \("upliftra"\."account_roles"\."account_id" = "upliftra"\."accounts"\."id" and "upliftra"\."account_roles"\."role" = \$1 and "upliftra"\."account_roles"\."status" = \$2\) left join "upliftra"\."profile_pictures" on "upliftra"\."profile_pictures"\."account_id" = "upliftra"\."accounts"\."id" where \("upliftra"\."accounts"\."status" = \$3 and "upliftra"\."profiles"\."visibility" = \$4\) order by "upliftra"\."accounts"\."display_name" collate "c", "upliftra"\."accounts"\."id" asc limit \$5$/)
    // `texts()` folds case; the collation name is case-sensitive in PostgreSQL, so it is checked on the raw statement.
    assert.ok(pool.queries[0]!.text.includes('collate "C"'), 'the "C" collation, spelled in upper case')
    assert.deepEqual(pool.queries[0]!.values, ['mentor', 'approved', 'active', 'members', 21])
    assert.match(texts[1]!, /^select .* from "upliftra"\."profile_skills" where "upliftra"\."profile_skills"\."account_id" in \(\$1, \$2\) order by "upliftra"\."profile_skills"\."account_id" asc, "upliftra"\."profile_skills"\."position" asc$/)
    assert.deepEqual(pool.queries[1]!.values, [ACCOUNT_ID, OTHER_ID])
    for (const query of pool.queries) assert.equal(query.client, 'pool')
    auditPrivileges(pool.queries)
  })

  it('adds the keyset predicate after a cursor and reports hasMore from the extra row, which is not returned and whose skills are not read', async () => {
    const { pool, store } = harness()
    pool.respond(/from "upliftra"\."accounts"/, { rows: [COLUMNS(ACCOUNT_ID, 'Ali'), COLUMNS(OTHER_ID, 'Bilal')] })
    const page = await store.listMentors({ after: { displayName: 'Aamir', accountId: OTHER_ID }, limit: 1, skillsPerMember: 8 })
    assert.equal(page.hasMore, true)
    assert.deepEqual(page.items.map((i) => i.accountId), [ACCOUNT_ID])
    const directory = pool.texts()[0]!
    assert.match(directory, / where \("upliftra"\."accounts"\."status" = \$3 and "upliftra"\."profiles"\."visibility" = \$4 and \("upliftra"\."accounts"\."display_name" collate "c" > \$5 or \("upliftra"\."accounts"\."display_name" collate "c" = \$6 and "upliftra"\."accounts"\."id" > \$7\)\)\) order by /)
    assert.deepEqual(pool.queries[0]!.values, ['mentor', 'approved', 'active', 'members', 'Aamir', 'Aamir', OTHER_ID, 2])
    assert.deepEqual(pool.queries[1]!.values, [ACCOUNT_ID], 'only the returned page is looked up')
    auditPrivileges(pool.queries)
  })

  it('sends no skills query for an empty page and refuses an inconsistent picture row', async () => {
    const empty = harness()
    assert.deepEqual(await empty.store.listMentors({ after: undefined, limit: 5, skillsPerMember: 8 }), { items: [], hasMore: false })
    assert.equal(empty.pool.texts().length, 1)
    const broken = harness()
    broken.pool.respond(/from "upliftra"\."accounts"/, { rows: [[ACCOUNT_ID, 'Ali', null, null, V1, null, null, null, null, null, null, null]] })
    await assert.rejects(broken.store.listMentors({ after: undefined, limit: 5, skillsPerMember: 8 }), /inconsistent profile picture row/)
  })
})
