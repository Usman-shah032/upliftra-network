import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { drizzle } from 'drizzle-orm/node-postgres'
import type { Pool } from 'pg'
import { DrizzleAuthStore } from '../src/auth/store.drizzle.js'
import { generateToken } from '../src/auth/tokens.js'
import { ACCOUNT_TABLE_NAMES, RUNTIME_TABLE_GRANTS, type AccountTableName } from '../src/db/constants.js'
import { schema } from '../src/db/schema/index.js'
import { FakePool, type RecordedQuery } from './support/fake-pg.js'

/**
 * These tests prove what SQL the store sends and how it drives the
 * transaction (begin / commit / rollback, one client per transaction,
 * release). They do not prove what PostgreSQL does with that SQL; the
 * owner-run live verification does.
 */

const ID = '0f5b7a1e-2c3d-4e5f-8a9b-0c1d2e3f4a5b'
const ACCOUNT_ID = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d'
const SESSION_ID = '2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e'
const TOKEN_ID = '3c4d5e6f-7a8b-4c9d-8e0f-2a3b4c5d6e7f'
const EMAIL = 'member@example.test'
const T0 = '2026-12-10T10:00:00.000Z'
const T1 = '2026-12-11T10:00:00.000Z'
const IP = '203.0.113.7'
const { hash: HASH } = generateToken()
const ACCOUNT_ROW = [ACCOUNT_ID, EMAIL, 'Member One', 'student', 'active', T0]

function harness() {
  const pool = new FakePool()
  const store = new DrizzleAuthStore(drizzle({ client: pool as unknown as Pool, schema }))
  return { pool, store }
}

/** Table and operation of a statement, for the privilege audit. */
function describeStatement(text: string): { operation: 'select' | 'insert' | 'update' | 'delete' | 'control'; table?: AccountTableName; columns: string[] } {
  const lower = text.replace(/\s+/g, ' ').trim().toLowerCase()
  if (/^(begin|commit|rollback)\b/.test(lower)) return { operation: 'control', columns: [] }
  const table = (pattern: RegExp): AccountTableName | undefined => {
    const match = pattern.exec(lower)
    const name = match?.[1]
    return name && (ACCOUNT_TABLE_NAMES as readonly string[]).includes(name) ? (name as AccountTableName) : undefined
  }
  if (lower.startsWith('insert into')) {
    const columns = /^insert into "upliftra"\."[a-z_]+" \(([^)]*)\)/.exec(lower)?.[1]?.split(',').map((c) => c.trim().replace(/"/g, '')) ?? []
    return { operation: 'insert', table: table(/^insert into "upliftra"\."([a-z_]+)"/), columns }
  }
  if (lower.startsWith('update')) {
    const set = /^update "upliftra"\."[a-z_]+" set (.*?) where /.exec(lower)?.[1] ?? ''
    const columns = [...set.matchAll(/(?:^|, )"([a-z_]+)" =/g)].map((m) => m[1]!)
    return { operation: 'update', table: table(/^update "upliftra"\."([a-z_]+)"/), columns }
  }
  if (lower.startsWith('delete from')) return { operation: 'delete', table: table(/^delete from "upliftra"\."([a-z_]+)"/), columns: [] }
  if (lower.startsWith('select')) {
    return { operation: 'select', table: table(/ from "upliftra"\."([a-z_]+)"/), columns: [] }
  }
  throw new Error(`unrecognised statement: ${lower.slice(0, 80)}`)
}

/** Asserts every recorded statement stays inside the runtime privilege matrix. */
function auditPrivileges(queries: readonly RecordedQuery[]): void {
  for (const query of queries) {
    const { operation, table, columns } = describeStatement(query.text)
    if (operation === 'control') continue
    assert.ok(table, `statement names an unknown table: ${query.text}`)
    const grant = RUNTIME_TABLE_GRANTS[table]
    const lower = query.text.toLowerCase()
    switch (operation) {
      case 'select':
        assert.ok(grant.select, `SELECT not granted on ${table}`)
        for (const joined of lower.matchAll(/join "upliftra"\."([a-z_]+)"/g)) {
          assert.ok(RUNTIME_TABLE_GRANTS[joined[1] as AccountTableName]?.select, `SELECT not granted on joined ${joined[1]}`)
        }
        break
      case 'insert':
        assert.notEqual(grant.insert, false, `INSERT not granted on ${table}`)
        if (Array.isArray(grant.insert)) {
          for (const column of columns) assert.ok(grant.insert.includes(column), `INSERT on ${table}.${column} not granted`)
        }
        if (!grant.select) assert.ok(!lower.includes('returning'), `RETURNING on ${table} needs SELECT`)
        break
      case 'update':
        assert.notEqual(grant.update, false, `UPDATE not granted on ${table}`)
        assert.ok(columns.length > 0, `could not read SET columns: ${query.text}`)
        for (const column of columns) assert.ok((grant.update as readonly string[]).includes(column), `UPDATE on ${table}.${column} not granted`)
        break
      case 'delete':
        assert.ok(grant.delete, `DELETE not granted on ${table}`)
        break
    }
  }
}

function assertTransaction(pool: FakePool, expectedEnd: 'commit' | 'rollback', client = 1): void {
  const inTx = pool.queries.filter((q) => q.client === client)
  assert.ok(inTx.length >= 2, 'statements ran on the client')
  assert.equal(inTx[0]!.text.toLowerCase(), 'begin')
  assert.equal(inTx.at(-1)!.text.toLowerCase(), expectedEnd)
  assert.equal(pool.queries.filter((q) => q.client === 'pool').length, 0, 'nothing bypassed the transaction')
  assert.equal(pool.clients[client - 1]!.released, true, 'client released')
}

describe('DrizzleAuthStore: single-statement reads and the event insert', () => {
  it('reads an account by canonical e-mail with the two needed columns', async () => {
    const { pool, store } = harness()
    pool.respond(/from "upliftra"\."accounts"/, { rows: [[ACCOUNT_ID, 'suspended']] })
    assert.deepEqual(await store.findAccountByEmail(EMAIL), { id: ACCOUNT_ID, status: 'suspended' })
    const [query] = pool.queries
    assert.match(query!.text, /^select "id", "status" from "upliftra"\."accounts" where "upliftra"\."accounts"\."email" = \$1 limit \$2$/)
    assert.deepEqual(query!.values, [EMAIL, 1])
    assert.equal(query!.client, 'pool')
    auditPrivileges(pool.queries)
    const empty = harness()
    assert.equal(await empty.store.findAccountByEmail('x@example.test'), undefined)
  })

  it('joins the password row for credentials and tolerates an account without one', async () => {
    const { pool, store } = harness()
    pool.respond(/left join "upliftra"\."account_passwords"/, { rows: [[ACCOUNT_ID, 'active', null]] })
    assert.deepEqual(await store.findCredentialsByEmail(EMAIL), { accountId: ACCOUNT_ID, status: 'active', passwordHash: null })
    assert.match(pool.queries[0]!.text, /left join "upliftra"\."account_passwords" on "upliftra"\."account_passwords"\."account_id" = "upliftra"\."accounts"\."id"/)
    auditPrivileges(pool.queries)
  })

  it('inserts events with INSERT only: no RETURNING, no SELECT, outside any transaction', async () => {
    const { pool, store } = harness()
    await store.recordEvent({ accountId: ACCOUNT_ID, actorAccountId: null, eventType: 'login_failed', ip: IP })
    const [query] = pool.queries
    assert.match(query!.text, /^insert into "upliftra"\."account_events" \("id", "account_id", "actor_account_id", "event_type", "ip", "occurred_at"\) values \(default, \$1, \$2, \$3, \$4, default\)$/)
    assert.deepEqual(query!.values, [ACCOUNT_ID, null, 'login_failed', IP])
    assert.equal(query!.client, 'pool')
    assert.equal(query!.arrayRows, false)
    auditPrivileges(pool.queries)
  })

  it('reads member and administrative role rows by account id with SELECT only, dropping values outside the vocabularies', async () => {
    const { pool, store } = harness()
    pool.respond(/from "upliftra"\."account_roles"/, { rows: [['mentor', 'approved', T0, T1], ['recruiter', 'pending', T0, null], ['owner', 'approved', T0, T1], ['mentor', 'granted', T0, T1]] })
    pool.respond(/from "upliftra"\."admin_roles"/, { rows: [['moderator', T0, null], ['admin', T0, T1], ['superuser', T0, null]] })
    const found = await store.findAuthorization(ACCOUNT_ID)
    assert.deepEqual(found, {
      memberRoles: [
        { role: 'mentor', status: 'approved', requestedAt: new Date(T0), decidedAt: new Date(T1) },
        { role: 'recruiter', status: 'pending', requestedAt: new Date(T0), decidedAt: null },
      ],
      adminRoles: [
        { role: 'moderator', grantedAt: new Date(T0), revokedAt: null },
        { role: 'admin', grantedAt: new Date(T0), revokedAt: new Date(T1) },
      ],
    })
    assert.equal(pool.queries.length, 2)
    assert.match(pool.queries[0]!.text, /^select "role", "status", "requested_at", "decided_at" from "upliftra"\."account_roles" where "upliftra"\."account_roles"\."account_id" = \$1$/)
    assert.match(pool.queries[1]!.text, /^select "role", "granted_at", "revoked_at" from "upliftra"\."admin_roles" where "upliftra"\."admin_roles"\."account_id" = \$1$/)
    assert.deepEqual(pool.queries[0]!.values, [ACCOUNT_ID])
    assert.deepEqual(pool.queries[1]!.values, [ACCOUNT_ID])
    for (const query of pool.queries) assert.equal(query.client, 'pool', 'no transaction for a read')
    assert.ok(!pool.queries.some((q) => /decided_by/.test(q.text)), 'the reviewer column is never read')
    auditPrivileges(pool.queries)
    const empty = harness()
    assert.deepEqual(await empty.store.findAuthorization(ACCOUNT_ID), { memberRoles: [], adminRoles: [] })
  })

  it('looks up a registration intent and a reset token by hash', async () => {
    const { pool, store } = harness()
    pool.respond(/from "upliftra"\."registration_intents"/, { rows: [[EMAIL, T1]] })
    const intent = await store.findRegistrationIntent(HASH)
    assert.deepEqual(intent, { email: EMAIL, expiresAt: new Date(T1) })
    assert.deepEqual(pool.queries[0]!.values, [HASH, 1])
    pool.respond(/from "upliftra"\."account_tokens"/, { rows: [[TOKEN_ID, ACCOUNT_ID, EMAIL, T1, null, T0]] })
    const token = await store.findPasswordResetToken(HASH)
    assert.deepEqual(token, { id: TOKEN_ID, accountId: ACCOUNT_ID, email: EMAIL, expiresAt: new Date(T1), consumedAt: null, supersededAt: new Date(T0) })
    assert.match(pool.queries[1]!.text, /"purpose" = \$2/)
    assert.deepEqual(pool.queries[1]!.values, [HASH, 'password_reset', 1])
    auditPrivileges(pool.queries)
  })
})

describe('DrizzleAuthStore: registration start', () => {
  const input = { email: EMAIL, tokenHash: HASH, lifetimeMs: 3_600_000, cooldownMs: 60_000, maxIssues: 5, ip: IP }

  it('inserts a fresh intent in one transaction with the row lock taken first', async () => {
    const { pool, store } = harness()
    assert.equal(await store.startRegistration(input), 'started')
    const texts = pool.texts()
    assert.deepEqual(
      texts.map((t) => t.split(' ').slice(0, 2).join(' ')),
      ['begin', 'select "id"', 'select "id",', 'insert into', 'insert into', 'commit'],
    )
    assert.match(texts[2]!, /from "upliftra"\."registration_intents" where "upliftra"\."registration_intents"\."email" = \$2 limit \$3 for update$/)
    assert.match(texts[2]!, /"expires_at" <= now\(\)/)
    assert.match(texts[2]!, /"issued_at" \+ \(\$1::double precision \* interval '1 millisecond'\) > now\(\)/)
    assert.deepEqual(pool.queries[2]!.values, [60_000, EMAIL, 1])
    assert.match(texts[3]!, /^insert into "upliftra"\."registration_intents" \("id", "email", "token_hash", "created_at", "issued_at", "expires_at", "issue_count"\) values \(default, \$1, \$2, default, default, now\(\) \+ \(\$3::double precision \* interval '1 millisecond'\), default\)$/)
    assert.deepEqual(pool.queries[3]!.values, [EMAIL, HASH, 3_600_000])
    assert.match(texts[4]!, /^insert into "upliftra"\."account_events"/)
    assert.deepEqual(pool.queries[4]!.values, [null, null, 'registration_started', IP])
    assertTransaction(pool, 'commit')
    auditPrivileges(pool.queries)
  })

  it('records a duplicate for an existing account and touches no intent', async () => {
    const { pool, store } = harness()
    pool.respond(/from "upliftra"\."accounts"/, { rows: [[ACCOUNT_ID]] })
    assert.equal(await store.startRegistration(input), 'duplicate')
    const texts = pool.texts()
    assert.equal(texts.length, 4)
    assert.ok(!texts.some((t) => t.includes('registration_intents')))
    assert.deepEqual(pool.queries[2]!.values, [ACCOUNT_ID, null, 'registration_duplicate', IP])
    assertTransaction(pool, 'commit')
  })

  it('resends in place, or rejects for budget or cooldown, or replaces an expired row', async () => {
    const resend =
      'update "upliftra"."registration_intents" set "token_hash" = $1, "issued_at" = now(), "expires_at" = now() + ($2::double precision * interval \'1 millisecond\'), "issue_count" = "upliftra"."registration_intents"."issue_count" + 1 where "upliftra"."registration_intents"."id" = $3'
    const cases: Array<{ row: unknown[]; outcome: string; writes: string[] }> = [
      { row: [ID, 2, false, false], outcome: 'resent', writes: [resend] },
      { row: [ID, 5, false, false], outcome: 'rejected_budget', writes: [] },
      { row: [ID, 2, false, true], outcome: 'rejected_cooldown', writes: [] },
      {
        row: [ID, 5, true, false],
        outcome: 'started',
        writes: ['delete from "upliftra"."registration_intents" where "upliftra"."registration_intents"."id" = $1', 'insert into "upliftra"."registration_intents"'],
      },
    ]
    for (const { row, outcome, writes } of cases) {
      const { pool, store } = harness()
      pool.respond(/for update$/, { rows: [row] })
      assert.equal(await store.startRegistration(input), outcome)
      const texts = pool.texts()
      const written = texts.filter((t) => /^(update|delete|insert into "upliftra"\."registration_intents")/.test(t))
      assert.equal(written.length, writes.length, outcome)
      writes.forEach((expected, i) => assert.ok(written[i]!.startsWith(expected), `${outcome}: ${written[i]}`))
      assert.equal(texts.filter((t) => t.startsWith('insert into "upliftra"."account_events"')).length, 1)
      assertTransaction(pool, 'commit')
      auditPrivileges(pool.queries)
    }
  })

  it('maps a concurrent insert (23505 on the e-mail key) to "concurrent" after rolling back', async () => {
    const { pool, store } = harness()
    pool.respond(/^insert into "upliftra"\."registration_intents"/, FakePool.pgError('23505', 'registration_intents_email_key'))
    assert.equal(await store.startRegistration(input), 'concurrent')
    assertTransaction(pool, 'rollback')
  })

  it('retries once on a serialization failure and otherwise propagates', async () => {
    const { pool, store } = harness()
    let attempts = 0
    pool.respond(/for update$/, () => (attempts++ === 0 ? FakePool.pgError('40001') : { rows: [] }))
    assert.equal(await store.startRegistration(input), 'started')
    assert.equal(pool.texts().filter((t) => t === 'begin').length, 2)
    assert.equal(pool.texts().filter((t) => t === 'rollback').length, 1)
    assert.equal(pool.texts().filter((t) => t === 'commit').length, 1)
    assert.ok(pool.clients.every((c) => c.released))

    const failing = harness()
    failing.pool.respond(/for update$/, FakePool.pgError('42501'))
    await assert.rejects(failing.store.startRegistration(input), (error: { cause?: { code?: string } }) => error.cause?.code === '42501')
    assertTransaction(failing.pool, 'rollback')
  })
})

describe('DrizzleAuthStore: registration completion', () => {
  const input = {
    tokenHash: HASH,
    displayName: 'Member One',
    category: 'mentor' as const,
    passwordHash: '$scrypt$ln=17,r=8,p=1$c$h',
    termsVersion: '2026-12-draft',
    privacyVersion: '2026-12-draft',
    ip: IP,
  }

  it('consumes the proof, inserts the account, password, role (two columns only) and events', async () => {
    const { pool, store } = harness()
    pool.respond(/^delete from "upliftra"\."registration_intents"/, { rows: [[EMAIL]] })
    pool.respond(/^insert into "upliftra"\."accounts"/, { rows: [[ACCOUNT_ID, EMAIL, 'Member One', 'mentor', 'active', T0]] })
    const outcome = await store.completeRegistration(input)
    assert.deepEqual(outcome, {
      kind: 'created',
      account: { id: ACCOUNT_ID, email: EMAIL, displayName: 'Member One', category: 'mentor', status: 'active', createdAt: new Date(T0) },
    })
    const texts = pool.texts()
    assert.match(
      texts[1]!,
      /^delete from "upliftra"\."registration_intents" where \("upliftra"\."registration_intents"\."token_hash" = \$1 and "upliftra"\."registration_intents"\."expires_at" > now\(\)\) returning "email"$/,
    )
    assert.match(
      texts[2]!,
      /^insert into "upliftra"\."accounts" \("id", "email", "display_name", "category", "status", "status_changed_at", "email_verified_at", "terms_version", "terms_accepted_at", "privacy_version", "privacy_acknowledged_at", "deletion_requested_at", "created_at", "updated_at"\) values \(default, \$1, \$2, \$3, default, default, now\(\), \$4, now\(\), \$5, now\(\), default, default, default\) returning "id", "email", "display_name", "category", "status", "created_at"$/,
    )
    assert.deepEqual(pool.queries[2]!.values, [EMAIL, 'Member One', 'mentor', '2026-12-draft', '2026-12-draft'])
    assert.match(texts[3]!, /^insert into "upliftra"\."account_passwords" \("account_id", "password_hash", "updated_at"\) values \(\$1, \$2, default\)$/)
    assert.equal(texts[4], 'insert into "upliftra"."account_roles" ("account_id", "role") values ($1, $2)')
    assert.deepEqual(pool.queries[4]!.values, [ACCOUNT_ID, 'mentor'])
    assert.deepEqual(pool.queries[5]!.values, [ACCOUNT_ID, ACCOUNT_ID, 'registered', IP])
    assert.deepEqual(pool.queries[6]!.values, [ACCOUNT_ID, ACCOUNT_ID, 'role_requested', IP])
    assert.equal(texts[7], 'commit')
    assertTransaction(pool, 'commit')
    auditPrivileges(pool.queries)
  })

  it('stops after the conditional DELETE when no live proof matched', async () => {
    const { pool, store } = harness()
    assert.deepEqual(await store.completeRegistration({ ...input, category: 'student' }), { kind: 'invalid_token' })
    assert.deepEqual(
      pool.texts().map((t) => t.split(' ')[0]),
      ['begin', 'delete', 'commit'],
    )
  })

  it('rolls back and reports email_taken on the accounts unique key, so the proof survives', async () => {
    const { pool, store } = harness()
    pool.respond(/^delete from "upliftra"\."registration_intents"/, { rows: [[EMAIL]] })
    pool.respond(/^insert into "upliftra"\."accounts"/, FakePool.pgError('23505', 'accounts_email_key'))
    assert.deepEqual(await store.completeRegistration(input), { kind: 'email_taken' })
    assertTransaction(pool, 'rollback')
  })

  it('propagates any other failure after rolling back', async () => {
    const { pool, store } = harness()
    pool.respond(/^delete from "upliftra"\."registration_intents"/, { rows: [[EMAIL]] })
    pool.respond(/^insert into "upliftra"\."accounts"/, { rows: [[ACCOUNT_ID, EMAIL, 'Member One', 'mentor', 'active', T0]] })
    pool.respond(/^insert into "upliftra"\."account_passwords"/, new Error('disk on fire'))
    await assert.rejects(store.completeRegistration(input), (error: Error & { cause?: Error }) => /disk on fire/.test(error.cause?.message ?? error.message))
    assertTransaction(pool, 'rollback')
  })
})

describe('DrizzleAuthStore: sessions', () => {
  const input = {
    accountId: ACCOUNT_ID,
    tokenHash: HASH,
    remembered: true,
    absoluteMs: 2_592_000_000,
    userAgent: 'UA',
    expectedPasswordHash: '$scrypt$x',
    ip: IP,
  }

  it('locks the account, re-reads status and hash, inserts the session and the event', async () => {
    const { pool, store } = harness()
    pool.respond(/for no key update$/, { rows: [ACCOUNT_ROW] })
    pool.respond(/from "upliftra"\."account_passwords"/, { rows: [['$scrypt$x']] })
    pool.respond(/^insert into "upliftra"\."sessions"/, { rows: [[SESSION_ID, ACCOUNT_ID, true, T0, T0, T1, null]] })
    const outcome = await store.createSession(input)
    assert.ok(outcome.kind === 'created')
    assert.deepEqual(outcome.session, {
      id: SESSION_ID,
      accountId: ACCOUNT_ID,
      remembered: true,
      createdAt: new Date(T0),
      lastSeenAt: new Date(T0),
      expiresAt: new Date(T1),
      revokedAt: null,
    })
    assert.equal(outcome.account.email, EMAIL)
    const texts = pool.texts()
    assert.match(texts[1]!, /^select .* from "upliftra"\."accounts" where "upliftra"\."accounts"\."id" = \$1 limit \$2 for no key update$/)
    assert.match(texts[2]!, /^select "password_hash" from "upliftra"\."account_passwords"/)
    assert.match(
      texts[3]!,
      /^insert into "upliftra"\."sessions" \("id", "account_id", "token_hash", "remembered", "created_at", "last_seen_at", "expires_at", "revoked_at", "revoked_reason", "user_agent"\) values \(default, \$1, \$2, \$3, default, default, now\(\) \+ \(\$4::double precision \* interval '1 millisecond'\), default, default, \$5\) returning/,
    )
    assert.deepEqual(pool.queries[3]!.values, [ACCOUNT_ID, HASH, true, 2_592_000_000, 'UA'])
    assert.deepEqual(pool.queries[4]!.values, [ACCOUNT_ID, ACCOUNT_ID, 'login_succeeded', IP])
    assertTransaction(pool, 'commit')
    auditPrivileges(pool.queries)
  })

  it('refuses when the hash changed or the account is not active, without inserting', async () => {
    const changed = harness()
    changed.pool.respond(/for no key update$/, { rows: [ACCOUNT_ROW] })
    changed.pool.respond(/from "upliftra"\."account_passwords"/, { rows: [['$scrypt$other']] })
    assert.deepEqual(await changed.store.createSession(input), { kind: 'credentials_changed' })
    assert.ok(!changed.pool.texts().some((t) => t.startsWith('insert')))
    const inactive = harness()
    inactive.pool.respond(/for no key update$/, { rows: [[ACCOUNT_ID, EMAIL, 'Member One', 'student', 'suspended', T0]] })
    assert.deepEqual(await inactive.store.createSession(input), { kind: 'account_inactive' })
    assert.equal(inactive.pool.texts().length, 3)
  })

  it('finds a session with its account in one join and touches or revokes with the permitted columns', async () => {
    const { pool, store } = harness()
    pool.respond(/inner join "upliftra"\."accounts"/, { rows: [[SESSION_ID, ACCOUNT_ID, false, T0, T0, T1, null, EMAIL, 'Member One', 'student', 'active', T0]] })
    const found = await store.findSessionByTokenHash(HASH)
    assert.deepEqual(found?.account, { id: ACCOUNT_ID, email: EMAIL, displayName: 'Member One', category: 'student', status: 'active', createdAt: new Date(T0) })
    assert.equal(found?.session.id, SESSION_ID)
    assert.match(pool.queries[0]!.text, /where "upliftra"\."sessions"\."token_hash" = \$1 limit \$2$/)

    await store.touchSession(SESSION_ID)
    assert.equal(
      pool.texts()[1],
      'update "upliftra"."sessions" set "last_seen_at" = now() where ("upliftra"."sessions"."id" = $1 and "upliftra"."sessions"."revoked_at" is null and "upliftra"."sessions"."expires_at" > now())',
    )

    await store.revokeSession({ sessionId: SESSION_ID, accountId: ACCOUNT_ID, reason: 'logout', ip: IP })
    const revoke = pool.texts().slice(2)
    assert.equal(revoke[0], 'begin')
    assert.equal(
      revoke[1],
      'update "upliftra"."sessions" set "revoked_at" = now(), "revoked_reason" = $1 where ("upliftra"."sessions"."id" = $2 and "upliftra"."sessions"."account_id" = $3 and "upliftra"."sessions"."revoked_at" is null)',
    )
    assert.match(revoke[2]!, /^insert into "upliftra"\."account_events"/)
    assert.equal(revoke[3], 'commit')

    pool.respond(/^update "upliftra"\."sessions" set "revoked_at" = now\(\), "revoked_reason" = \$1 where \("upliftra"\."sessions"\."account_id"/, { rows: [[SESSION_ID], [ID]] })
    assert.equal(await store.revokeAllSessions({ accountId: ACCOUNT_ID, reason: 'logout_all', ip: IP }), 2)
    assert.match(pool.texts().at(-3)!, /returning "id"$/)
    auditPrivileges(pool.queries)
  })
})

describe('DrizzleAuthStore: password reset', () => {
  const issue = { accountId: ACCOUNT_ID, email: EMAIL, tokenHash: HASH, lifetimeMs: 1_800_000, ip: IP }
  const complete = { tokenHash: HASH, passwordHash: '$scrypt$new', ip: IP }

  it('issues under the account lock: supersede live tokens, insert, event', async () => {
    const { pool, store } = harness()
    pool.respond(/for no key update$/, { rows: [[ACCOUNT_ID, 'active']] })
    assert.equal(await store.issuePasswordReset(issue), 'issued')
    const texts = pool.texts()
    assert.equal(
      texts[2],
      'update "upliftra"."account_tokens" set "superseded_at" = now() where ("upliftra"."account_tokens"."account_id" = $1 and "upliftra"."account_tokens"."purpose" = $2 and "upliftra"."account_tokens"."consumed_at" is null and "upliftra"."account_tokens"."superseded_at" is null)',
    )
    assert.match(
      texts[3]!,
      /^insert into "upliftra"\."account_tokens" \("id", "account_id", "purpose", "token_hash", "email", "created_at", "expires_at", "consumed_at", "superseded_at"\) values \(default, \$1, \$2, \$3, \$4, default, now\(\) \+ \(\$5::double precision \* interval '1 millisecond'\), default, default\)$/,
    )
    assert.deepEqual(pool.queries[3]!.values, [ACCOUNT_ID, 'password_reset', HASH, EMAIL, 1_800_000])
    assert.deepEqual(pool.queries[4]!.values, [ACCOUNT_ID, null, 'password_reset_requested', IP])
    assertTransaction(pool, 'commit')
    auditPrivileges(pool.queries)

    const inactive = harness()
    inactive.pool.respond(/for no key update$/, { rows: [[ACCOUNT_ID, 'deactivated']] })
    assert.equal(await inactive.store.issuePasswordReset(issue), 'account_inactive')
    assert.deepEqual(
      inactive.pool.texts().map((t) => t.split(' ').slice(0, 3).join(' ')),
      ['begin', 'select "id", "status"', 'insert into "upliftra"."account_events"', 'commit'],
      'no token is issued but the request is audited',
    )
    assert.deepEqual(inactive.pool.queries[2]!.values, [ACCOUNT_ID, null, 'password_reset_requested', IP])
  })

  it('completes atomically: lock, replace hash, revoke sessions, consume conditionally, event', async () => {
    const { pool, store } = harness()
    pool.respond(/^select "id", "account_id" from "upliftra"\."account_tokens"/, { rows: [[TOKEN_ID, ACCOUNT_ID]] })
    pool.respond(/for no key update$/, { rows: [[ACCOUNT_ID, 'active']] })
    pool.respond(/^update "upliftra"\."account_passwords"/, { rows: [[ACCOUNT_ID]] })
    pool.respond(/^update "upliftra"\."account_tokens" set "consumed_at"/, { rows: [[TOKEN_ID]] })
    assert.equal(await store.completePasswordReset(complete), 'completed')
    const texts = pool.texts()
    assert.deepEqual(
      texts.map((t) => t.split(' ').slice(0, 3).join(' ')),
      [
        'begin',
        'select "id", "account_id"',
        'select "id", "status"',
        'update "upliftra"."account_passwords" set',
        'update "upliftra"."sessions" set',
        'update "upliftra"."account_tokens" set',
        'insert into "upliftra"."account_events"',
        'commit',
      ],
    )
    assert.equal(
      texts[3],
      'update "upliftra"."account_passwords" set "password_hash" = $1, "updated_at" = now() where "upliftra"."account_passwords"."account_id" = $2 returning "account_id"',
    )
    assert.equal(
      texts[4],
      'update "upliftra"."sessions" set "revoked_at" = now(), "revoked_reason" = $1 where ("upliftra"."sessions"."account_id" = $2 and "upliftra"."sessions"."revoked_at" is null)',
    )
    assert.deepEqual(pool.queries[4]!.values, ['password_reset', ACCOUNT_ID])
    assert.equal(
      texts[5],
      'update "upliftra"."account_tokens" set "consumed_at" = now() where ("upliftra"."account_tokens"."id" = $1 and "upliftra"."account_tokens"."consumed_at" is null and "upliftra"."account_tokens"."superseded_at" is null and "upliftra"."account_tokens"."expires_at" > now()) returning "id"',
    )
    assertTransaction(pool, 'commit')
    auditPrivileges(pool.queries)
  })

  it('rolls back the password change when the conditional consume matches no row', async () => {
    const { pool, store } = harness()
    pool.respond(/^select "id", "account_id" from "upliftra"\."account_tokens"/, { rows: [[TOKEN_ID, ACCOUNT_ID]] })
    pool.respond(/for no key update$/, { rows: [[ACCOUNT_ID, 'active']] })
    pool.respond(/^update "upliftra"\."account_passwords"/, { rows: [[ACCOUNT_ID]] })
    assert.equal(await store.completePasswordReset(complete), 'invalid_token')
    const texts = pool.texts()
    assert.ok(texts.some((t) => t.startsWith('update "upliftra"."account_passwords"')), 'the change was attempted')
    assert.ok(!texts.some((t) => t.startsWith('insert into "upliftra"."account_events"')), 'no event for a failed reset')
    assertTransaction(pool, 'rollback')
  })

  it('inserts the password row when none existed, and refuses inactive or unknown tokens early', async () => {
    const { pool, store } = harness()
    pool.respond(/^select "id", "account_id" from "upliftra"\."account_tokens"/, { rows: [[TOKEN_ID, ACCOUNT_ID]] })
    pool.respond(/for no key update$/, { rows: [[ACCOUNT_ID, 'active']] })
    pool.respond(/^update "upliftra"\."account_tokens" set "consumed_at"/, { rows: [[TOKEN_ID]] })
    assert.equal(await store.completePasswordReset(complete), 'completed')
    assert.ok(pool.texts().some((t) => t.startsWith('insert into "upliftra"."account_passwords"')))
    auditPrivileges(pool.queries)

    const unknown = harness()
    assert.equal(await unknown.store.completePasswordReset(complete), 'invalid_token')
    assert.deepEqual(
      unknown.pool.texts().map((t) => t.split(' ')[0]),
      ['begin', 'select', 'commit'],
    )

    const inactive = harness()
    inactive.pool.respond(/^select "id", "account_id" from "upliftra"\."account_tokens"/, { rows: [[TOKEN_ID, ACCOUNT_ID]] })
    inactive.pool.respond(/for no key update$/, { rows: [[ACCOUNT_ID, 'suspended']] })
    assert.equal(await inactive.store.completePasswordReset(complete), 'account_inactive')
    assert.ok(!inactive.pool.texts().some((t) => t.startsWith('update')))
  })
})
