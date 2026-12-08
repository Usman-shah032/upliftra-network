import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { is, SQL } from 'drizzle-orm'
import { getTableConfig, PgDialect, type PgTable } from 'drizzle-orm/pg-core'
import type { Pool } from 'pg'
import {
  ACCOUNT_CATEGORIES,
  ACCOUNT_EVENT_TYPES,
  ACCOUNT_ROLE_NAMES,
  ACCOUNT_ROLE_STATUSES,
  ACCOUNT_STATUSES,
  ACCOUNT_TABLE_NAMES,
  ADMIN_ROLE_NAMES,
  DATABASE_SCHEMA,
  KNOWN_CONSTRAINTS,
  REGISTRATION_INTENT_POLICY,
  RUNTIME_TABLE_GRANTS,
  SESSION_REVOKED_REASONS,
  TOKEN_LIFETIMES,
  TOKEN_PURPOSES,
  type AccountTableName,
} from '../src/db/constants.js'
import { createDatabase } from '../src/db/pool.js'
import { schema, upliftra } from '../src/db/schema/index.js'
import { captureLogs, createFakePool, offlineGuard, testDatabaseConfig } from './helpers.js'

/**
 * OFFLINE: the Drizzle mirror is inspected as data. Nothing here connects,
 * and nothing here proves what PostgreSQL would actually create; the SQL
 * files are authoritative (see db-migrations.test.ts for the SQL-versus-
 * mirror comparison) and the owner-run verification proves the catalog.
 */

const dialect = new PgDialect()

function render(value: unknown): string {
  if (is(value, SQL)) return dialect.sqlToQuery(value).sql
  if (typeof value === 'string') return `'${value}'`
  if (typeof value === 'boolean' || typeof value === 'number') return String(value)
  return String(value)
}

interface ExpectedColumn {
  readonly type: string
  readonly notNull: boolean
  readonly default?: string
  readonly identity?: 'always'
}

/**
 * The revised data dictionary (report of 7 December 2026, approved on
 * 8 December 2026, plus the email-first registration correction approved the
 * same day: `registration_intents`, `email_verified_at NOT NULL`, password-reset-only tokens).
 */
const DICTIONARY: Readonly<Record<AccountTableName, Readonly<Record<string, ExpectedColumn>>>> = {
  schema_migrations: {
    version: { type: 'text', notNull: true },
    name: { type: 'text', notNull: true },
    checksum: { type: 'text', notNull: true },
    applied_at: { type: 'timestamp with time zone', notNull: true, default: 'now()' },
    applied_by: { type: 'text', notNull: true, default: 'current_user' },
  },
  accounts: {
    id: { type: 'uuid', notNull: true, default: 'gen_random_uuid()' },
    email: { type: 'text', notNull: true },
    display_name: { type: 'text', notNull: true },
    category: { type: 'text', notNull: true },
    status: { type: 'text', notNull: true, default: "'active'" },
    status_changed_at: { type: 'timestamp with time zone', notNull: true, default: 'now()' },
    email_verified_at: { type: 'timestamp with time zone', notNull: true },
    terms_version: { type: 'text', notNull: true },
    terms_accepted_at: { type: 'timestamp with time zone', notNull: true },
    privacy_version: { type: 'text', notNull: true },
    privacy_acknowledged_at: { type: 'timestamp with time zone', notNull: true },
    deletion_requested_at: { type: 'timestamp with time zone', notNull: false },
    created_at: { type: 'timestamp with time zone', notNull: true, default: 'now()' },
    updated_at: { type: 'timestamp with time zone', notNull: true, default: 'now()' },
  },
  account_passwords: {
    account_id: { type: 'uuid', notNull: true },
    password_hash: { type: 'text', notNull: true },
    updated_at: { type: 'timestamp with time zone', notNull: true, default: 'now()' },
  },
  account_roles: {
    account_id: { type: 'uuid', notNull: true },
    role: { type: 'text', notNull: true },
    status: { type: 'text', notNull: true, default: "'pending'" },
    requested_at: { type: 'timestamp with time zone', notNull: true, default: 'now()' },
    decided_at: { type: 'timestamp with time zone', notNull: false },
    decided_by: { type: 'uuid', notNull: false },
  },
  admin_roles: {
    account_id: { type: 'uuid', notNull: true },
    role: { type: 'text', notNull: true },
    granted_at: { type: 'timestamp with time zone', notNull: true, default: 'now()' },
    revoked_at: { type: 'timestamp with time zone', notNull: false },
  },
  sessions: {
    id: { type: 'uuid', notNull: true, default: 'gen_random_uuid()' },
    account_id: { type: 'uuid', notNull: true },
    token_hash: { type: 'bytea', notNull: true },
    remembered: { type: 'boolean', notNull: true, default: 'false' },
    created_at: { type: 'timestamp with time zone', notNull: true, default: 'now()' },
    last_seen_at: { type: 'timestamp with time zone', notNull: true, default: 'now()' },
    expires_at: { type: 'timestamp with time zone', notNull: true },
    revoked_at: { type: 'timestamp with time zone', notNull: false },
    revoked_reason: { type: 'text', notNull: false },
    user_agent: { type: 'text', notNull: false },
  },
  account_tokens: {
    id: { type: 'uuid', notNull: true, default: 'gen_random_uuid()' },
    account_id: { type: 'uuid', notNull: true },
    purpose: { type: 'text', notNull: true },
    token_hash: { type: 'bytea', notNull: true },
    email: { type: 'text', notNull: true },
    created_at: { type: 'timestamp with time zone', notNull: true, default: 'now()' },
    expires_at: { type: 'timestamp with time zone', notNull: true },
    consumed_at: { type: 'timestamp with time zone', notNull: false },
    superseded_at: { type: 'timestamp with time zone', notNull: false },
  },
  account_events: {
    id: { type: 'bigint', notNull: true, identity: 'always' },
    account_id: { type: 'uuid', notNull: false },
    actor_account_id: { type: 'uuid', notNull: false },
    event_type: { type: 'text', notNull: true },
    ip: { type: 'inet', notNull: false },
    occurred_at: { type: 'timestamp with time zone', notNull: true, default: 'now()' },
  },
  registration_intents: {
    id: { type: 'uuid', notNull: true, default: 'gen_random_uuid()' },
    email: { type: 'text', notNull: true },
    token_hash: { type: 'bytea', notNull: true },
    created_at: { type: 'timestamp with time zone', notNull: true, default: 'now()' },
    issued_at: { type: 'timestamp with time zone', notNull: true, default: 'now()' },
    expires_at: { type: 'timestamp with time zone', notNull: true },
    issue_count: { type: 'smallint', notNull: true, default: '1' },
  },
}

interface ExpectedKeys {
  readonly primaryKey: readonly string[]
  readonly unique?: Readonly<Record<string, readonly string[]>>
  readonly foreignKeys?: Readonly<Record<string, { columns: readonly string[]; references: AccountTableName; onDelete: 'cascade' | 'set null' }>>
  readonly indexes: Readonly<Record<string, { columns: readonly string[]; unique?: boolean; where?: string }>>
}

const KEYS: Readonly<Record<AccountTableName, ExpectedKeys>> = {
  schema_migrations: { primaryKey: ['version'], indexes: {} },
  accounts: {
    primaryKey: ['id'],
    unique: { accounts_email_key: ['email'] },
    indexes: { idx_accounts_deletion_due: { columns: ['deletion_requested_at'], where: 'deletion_requested_at IS NOT NULL' } },
  },
  account_passwords: {
    primaryKey: ['account_id'],
    foreignKeys: { account_passwords_account_id_fkey: { columns: ['account_id'], references: 'accounts', onDelete: 'cascade' } },
    indexes: {},
  },
  account_roles: {
    primaryKey: ['account_id', 'role'],
    foreignKeys: {
      account_roles_account_id_fkey: { columns: ['account_id'], references: 'accounts', onDelete: 'cascade' },
      account_roles_decided_by_fkey: { columns: ['decided_by'], references: 'accounts', onDelete: 'set null' },
    },
    indexes: { idx_account_roles_decided_by: { columns: ['decided_by'] } },
  },
  admin_roles: {
    primaryKey: ['account_id', 'role'],
    foreignKeys: { admin_roles_account_id_fkey: { columns: ['account_id'], references: 'accounts', onDelete: 'cascade' } },
    indexes: {},
  },
  sessions: {
    primaryKey: ['id'],
    unique: { sessions_token_hash_key: ['token_hash'] },
    foreignKeys: { sessions_account_id_fkey: { columns: ['account_id'], references: 'accounts', onDelete: 'cascade' } },
    indexes: { idx_sessions_account_id: { columns: ['account_id'] }, idx_sessions_expires_at: { columns: ['expires_at'] } },
  },
  account_tokens: {
    primaryKey: ['id'],
    unique: { account_tokens_token_hash_key: ['token_hash'] },
    foreignKeys: { account_tokens_account_id_fkey: { columns: ['account_id'], references: 'accounts', onDelete: 'cascade' } },
    indexes: {
      idx_account_tokens_account_id: { columns: ['account_id'] },
      account_tokens_one_live_per_purpose: {
        columns: ['account_id', 'purpose'],
        unique: true,
        where: 'consumed_at IS NULL AND superseded_at IS NULL',
      },
    },
  },
  account_events: {
    primaryKey: ['id'],
    indexes: { idx_account_events_account_time: { columns: ['account_id', 'occurred_at DESC'] } },
  },
  registration_intents: {
    primaryKey: ['id'],
    unique: { registration_intents_email_key: ['email'], registration_intents_token_hash_key: ['token_hash'] },
    indexes: {},
  },
}

const TABLES: Readonly<Record<AccountTableName, PgTable>> = {
  schema_migrations: schema.schemaMigrations,
  accounts: schema.accounts,
  account_passwords: schema.accountPasswords,
  account_roles: schema.accountRoles,
  admin_roles: schema.adminRoles,
  sessions: schema.sessions,
  account_tokens: schema.accountTokens,
  account_events: schema.accountEvents,
  registration_intents: schema.registrationIntents,
}

function indexColumnText(column: unknown): string {
  if (is(column, SQL)) return dialect.sqlToQuery(column).sql
  const indexed = column as { name?: string; indexConfig?: { order?: string } }
  const order = indexed.indexConfig?.order === 'desc' ? ' DESC' : ''
  return `${indexed.name ?? '?'}${order}`
}

function checkExpressions(table: PgTable): Map<string, string> {
  const out = new Map<string, string>()
  for (const check of getTableConfig(table).checks) out.set(check.name, dialect.sqlToQuery(check.value).sql)
  return out
}

function quotedList(values: readonly string[]): string {
  return values.map((v) => `'${v}'`).join(', ')
}

describe('account schema mirror (offline, Drizzle definitions only)', () => {
  it('runs under the offline network guard', () => {
    assert.equal(offlineGuard().installed, true)
  })

  it('declares exactly the nine approved tables in schema upliftra', () => {
    assert.equal(upliftra.schemaName, DATABASE_SCHEMA)
    const names = Object.values(schema).map((t) => getTableConfig(t).name).sort()
    assert.deepEqual(names, [...ACCOUNT_TABLE_NAMES].sort())
    for (const table of Object.values(schema)) assert.equal(getTableConfig(table).schema, DATABASE_SCHEMA)
  })

  for (const tableName of ACCOUNT_TABLE_NAMES) {
    describe(tableName, () => {
      const config = getTableConfig(TABLES[tableName])
      const expected = DICTIONARY[tableName]
      const keys = KEYS[tableName]

      it('has exactly the dictionary columns, in order, with the dictionary types, nullability and defaults', () => {
        assert.deepEqual(
          config.columns.map((c) => c.name),
          Object.keys(expected),
        )
        for (const column of config.columns) {
          const want = expected[column.name]
          assert.ok(want, `unexpected column ${column.name}`)
          assert.equal(column.getSQLType(), want.type, `${tableName}.${column.name} type`)
          assert.equal(column.notNull, want.notNull, `${tableName}.${column.name} nullability`)
          if (want.default === undefined) {
            // Drizzle reports an identity column as having a default (the server-generated value).
            assert.equal(column.hasDefault, want.identity !== undefined, `${tableName}.${column.name} must have no default`)
          } else {
            assert.equal(column.hasDefault, true, `${tableName}.${column.name} must have a default`)
            assert.equal(render(column.default), want.default, `${tableName}.${column.name} default`)
          }
          if (want.identity) {
            assert.equal(column.generatedIdentity?.type, want.identity, `${tableName}.${column.name} identity`)
          } else {
            assert.equal(column.generatedIdentity, undefined)
          }
          assert.equal((column as { primary?: boolean }).primary, false, 'primary keys are declared by name in the extra config')
        }
      })

      it('declares the named primary key', () => {
        assert.equal(config.primaryKeys.length, 1)
        const pk = config.primaryKeys[0]!
        assert.equal(pk.getName(), `${tableName}_pkey`)
        assert.deepEqual(
          pk.columns.map((c) => c.name),
          keys.primaryKey,
        )
      })

      it('declares the named unique constraints', () => {
        const actual = Object.fromEntries(config.uniqueConstraints.map((u) => [u.getName(), u.columns.map((c) => c.name)]))
        assert.deepEqual(actual, keys.unique ?? {})
      })

      it('declares the named foreign keys with the approved delete actions', () => {
        const actual = Object.fromEntries(
          config.foreignKeys.map((fk) => {
            const ref = fk.reference()
            return [
              fk.getName(),
              {
                columns: ref.columns.map((c) => c.name),
                references: getTableConfig(ref.foreignTable).name,
                onDelete: fk.onDelete,
              },
            ]
          }),
        )
        assert.deepEqual(actual, keys.foreignKeys ?? {})
        for (const fk of config.foreignKeys) assert.equal(fk.onUpdate, 'no action', 'no ON UPDATE clause (PostgreSQL default NO ACTION)')
      })

      it('declares the named indexes (including the partial unique index) and nothing else', () => {
        const actual = Object.fromEntries(
          config.indexes.map((index) => [
            index.config.name,
            {
              columns: index.config.columns.map(indexColumnText),
              ...(index.config.unique ? { unique: true } : {}),
              ...(index.config.where ? { where: dialect.sqlToQuery(index.config.where).sql } : {}),
            },
          ]),
        )
        assert.deepEqual(actual, keys.indexes)
        for (const index of config.indexes) {
          assert.equal(index.config.concurrently, undefined, 'CONCURRENTLY is non-transactional and forbidden')
          assert.equal(index.config.method, 'btree', 'btree only')
        }
      })

      it('names every CHECK constraint in the shared registry, and the registry names nothing it lacks', () => {
        const checks = checkExpressions(TABLES[tableName])
        const registered = Object.entries(KNOWN_CONSTRAINTS)
          .filter(([, c]) => c.table === tableName && c.kind === 'check')
          .map(([name]) => name)
          .sort()
        assert.deepEqual([...checks.keys()].sort(), registered)
        for (const name of checks.keys()) assert.ok(name.startsWith(`${tableName}_`), `${name} must be prefixed with the table name`)
      })

      it('registers its primary key, unique constraints and foreign keys under the right kinds', () => {
        const registry = Object.entries(KNOWN_CONSTRAINTS).filter(([, c]) => c.table === tableName)
        const byKind = (kind: string) =>
          registry
            .filter(([, c]) => c.kind === kind)
            .map(([name]) => name)
            .sort()
        assert.deepEqual(byKind('primary_key'), [`${tableName}_pkey`])
        assert.deepEqual(byKind('foreign_key'), Object.keys(keys.foreignKeys ?? {}).sort())
        const uniqueIndexes = Object.entries(keys.indexes)
          .filter(([, i]) => i.unique)
          .map(([name]) => name)
        assert.deepEqual(byKind('unique'), [...Object.keys(keys.unique ?? {}), ...uniqueIndexes].sort())
      })
    })
  }

  it('encodes the approved vocabularies in the CHECK constraints exactly', () => {
    const accounts = checkExpressions(schema.accounts)
    assert.equal(accounts.get('accounts_category_check'), `category IN (${quotedList(ACCOUNT_CATEGORIES)})`)
    assert.equal(accounts.get('accounts_status_check'), `status IN (${quotedList(ACCOUNT_STATUSES)})`)
    const roles = checkExpressions(schema.accountRoles)
    assert.equal(roles.get('account_roles_role_check'), `role IN (${quotedList(ACCOUNT_ROLE_NAMES)})`)
    assert.equal(roles.get('account_roles_status_check'), `status IN (${quotedList(ACCOUNT_ROLE_STATUSES)})`)
    const admin = checkExpressions(schema.adminRoles)
    assert.equal(admin.get('admin_roles_role_check'), `role IN (${quotedList(ADMIN_ROLE_NAMES)})`)
    const sessions = checkExpressions(schema.sessions)
    assert.equal(
      sessions.get('sessions_revoked_reason_check'),
      `revoked_reason IS NULL OR revoked_reason IN (${quotedList(SESSION_REVOKED_REASONS)})`,
    )
    const tokens = checkExpressions(schema.accountTokens)
    assert.equal(tokens.get('account_tokens_purpose_check'), `purpose IN (${quotedList(TOKEN_PURPOSES)})`)
    const events = checkExpressions(schema.accountEvents)
    assert.equal(events.get('account_events_event_type_check'), `event_type IN (${quotedList(ACCOUNT_EVENT_TYPES)})`)
  })

  it('is email-first: no unverified account state, no email-verification token purpose, registration events exist', () => {
    const accounts = getTableConfig(schema.accounts)
    assert.equal(accounts.columns.find((c) => c.name === 'email_verified_at')!.notNull, true)
    assert.equal(checkExpressions(schema.accounts).get('accounts_email_verified_at_check'), 'email_verified_at <= created_at')
    assert.deepEqual([...TOKEN_PURPOSES], ['password_reset'])
    assert.deepEqual(Object.keys(TOKEN_LIFETIMES), ['password_reset'])
    assert.equal(
      checkExpressions(schema.accountTokens).get('account_tokens_lifetime_check'),
      "purpose = 'password_reset' AND expires_at - created_at <= interval '30 minutes'",
    )
    assert.equal(checkExpressions(schema.accountTokens).get('account_tokens_consumed_before_expiry_check'), 'consumed_at IS NULL OR consumed_at <= expires_at')
    assert.deepEqual(KNOWN_CONSTRAINTS.account_tokens_consumed_before_expiry_check, { table: 'account_tokens', kind: 'check' })
    for (const gone of ['email_verification_sent', 'email_verified']) assert.ok(!(ACCOUNT_EVENT_TYPES as readonly string[]).includes(gone), gone)
    for (const added of ['registration_started', 'registration_resent', 'registration_rejected', 'registration_duplicate', 'registered']) {
      assert.ok((ACCOUNT_EVENT_TYPES as readonly string[]).includes(added), added)
    }
    const intents = getTableConfig(schema.registrationIntents)
    assert.deepEqual(intents.foreignKeys, [], 'no account exists yet, so no foreign key')
    assert.deepEqual(
      intents.columns.map((c) => c.name),
      ['id', 'email', 'token_hash', 'created_at', 'issued_at', 'expires_at', 'issue_count'],
      'only the address, the token hash and timing: no password, profile, role, legal or IP data',
    )
    const checks = checkExpressions(schema.registrationIntents)
    assert.equal(checks.get('registration_intents_lifetime_check'), `expires_at - issued_at <= interval '${REGISTRATION_INTENT_POLICY.lifetimeCeilingMs / 3_600_000} hours'`)
    assert.equal(checks.get('registration_intents_issue_count_check'), `issue_count BETWEEN 1 AND ${REGISTRATION_INTENT_POLICY.maxIssues}`)
    assert.ok(REGISTRATION_INTENT_POLICY.lifetimeMs <= REGISTRATION_INTENT_POLICY.lifetimeCeilingMs)
    assert.ok(REGISTRATION_INTENT_POLICY.resendCooldownMs > 0 && REGISTRATION_INTENT_POLICY.resendCooldownMs < REGISTRATION_INTENT_POLICY.lifetimeMs)
  })

  it('keeps administrative authority out of account_roles and out of public reach', () => {
    assert.deepEqual([...ACCOUNT_ROLE_NAMES], ['mentor', 'recruiter'])
    assert.deepEqual([...ADMIN_ROLE_NAMES], ['admin', 'moderator'])
    assert.ok(!(ACCOUNT_ROLE_NAMES as readonly string[]).some((r) => (ADMIN_ROLE_NAMES as readonly string[]).includes(r)))
    assert.deepEqual(RUNTIME_TABLE_GRANTS.admin_roles, { select: true, insert: false, update: false, delete: false })
    assert.deepEqual(RUNTIME_TABLE_GRANTS.account_roles, { select: true, insert: ['account_id', 'role'], update: false, delete: false })
    const roles = getTableConfig(schema.accountRoles)
    const status = roles.columns.find((c) => c.name === 'status')!
    assert.equal(render(status.default), "'pending'", 'runtime inserts cannot name status, so the default must be pending')
  })

  it('declares the exact least-privilege matrix for the runtime role', () => {
    assert.deepEqual(RUNTIME_TABLE_GRANTS.schema_migrations, { select: false, insert: false, update: false, delete: false })
    assert.deepEqual(RUNTIME_TABLE_GRANTS.accounts, {
      select: true,
      insert: 'all',
      update: ['display_name', 'status', 'status_changed_at', 'deletion_requested_at', 'updated_at'],
      delete: false,
    })
    assert.deepEqual(RUNTIME_TABLE_GRANTS.account_passwords, { select: true, insert: 'all', update: ['password_hash', 'updated_at'], delete: false })
    assert.deepEqual(RUNTIME_TABLE_GRANTS.sessions, { select: true, insert: 'all', update: ['last_seen_at', 'revoked_at', 'revoked_reason'], delete: true })
    assert.deepEqual(RUNTIME_TABLE_GRANTS.account_tokens, { select: true, insert: 'all', update: ['consumed_at', 'superseded_at'], delete: true })
    assert.deepEqual(RUNTIME_TABLE_GRANTS.account_events, { select: false, insert: 'all', update: false, delete: false })
    assert.deepEqual(RUNTIME_TABLE_GRANTS.registration_intents, {
      select: true,
      insert: 'all',
      update: ['token_hash', 'issued_at', 'expires_at', 'issue_count'],
      delete: true,
    })
    for (const grant of Object.values(RUNTIME_TABLE_GRANTS)) {
      if (Array.isArray(grant.update)) assert.ok(!grant.update.includes('email') && !grant.update.includes('email_verified_at'), 'no runtime path may change an address or its verification')
    }
    for (const [table, grant] of Object.entries(RUNTIME_TABLE_GRANTS)) {
      const columns = Object.keys(DICTIONARY[table as AccountTableName])
      for (const list of [grant.insert, grant.update]) {
        if (Array.isArray(list)) for (const column of list) assert.ok(columns.includes(column), `${table}.${column} granted but not a column`)
      }
    }
  })

  it('types the Drizzle handle with the schema without connecting', () => {
    const fake = createFakePool()
    const database = createDatabase({
      config: testDatabaseConfig(),
      logger: captureLogs().logger,
      createPool: () => fake.pool as unknown as Pool,
    })
    assert.deepEqual(Object.keys(database.orm.query).sort(), Object.keys(schema).sort())
    assert.equal(fake.connects(), 0)
  })
})
