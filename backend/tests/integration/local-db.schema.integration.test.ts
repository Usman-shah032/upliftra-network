import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, it } from 'node:test'
import { parse as parseDotenv } from 'dotenv'
import { getTableConfig, type PgTable } from 'drizzle-orm/pg-core'
import type { PoolClient, QueryResultRow } from 'pg'
import { parseEnv, type EnvSource } from '../../src/config/env.js'
import { findAmbientDatabaseVariables, parseDatabaseEnv, TEST_DATABASE_IDENTITY } from '../../src/db/config.js'
import {
  ACCOUNT_TABLE_NAMES,
  FORBIDDEN_RUNTIME_TABLE_PRIVILEGES,
  MIGRATION_ENVIRONMENTS,
  MIGRATION_FILES,
  RUNTIME_TABLE_GRANTS,
  type AccountTableName,
} from '../../src/db/constants.js'
import { createDatabase } from '../../src/db/pool.js'
import { schema } from '../../src/db/schema/index.js'
import { assertTestDatabaseConfig, runGuarded, sanitizeIntegrationError } from '../../src/db/testGuard.js'
import { describeError } from '../../src/lib/errors.js'
import { createLogger } from '../../src/lib/logger.js'

/**
 * OWNER-RUN ONLY: `npm run test:db:schema`. Never part of `npm test`.
 *
 * Runtime-role verification of the applied Phase 7B3-B schema on the local
 * test database (127.0.0.1:5432, database upliftra_test, role
 * upliftra_test_user) and nothing else. It is the runtime half of the
 * verification plan in README ("Verifying the applied schema"); the migrator
 * half (history, ownership, catalog definitions, default ACLs as the owner)
 * is a set of psql queries the owner runs, because the runtime role must not
 * be given metadata access for the sake of testing.
 *
 * Opt-in: `backend/.env.test` must contain UPLIFTRA_DB_INTEGRATION=1 and
 * UPLIFTRA_SCHEMA_VERIFY=1 and NODE_ENV=test. The file is parsed into an
 * isolated object; the process environment is never a configuration source
 * and must not contain PG*, DATABASE_* or TLS-override variables.
 *
 * Statements executed, in order, all read-only and all as the runtime role:
 *   1. TEST_IDENTITY_QUERY (server identity; the run stops here on mismatch)
 *   2. pg_roles / pg_auth_members: the runtime role's own flags and memberships
 *   3. pg_class / pg_attribute: relations and columns of schema upliftra
 *   4. has_table_privilege / has_column_privilege / has_sequence_privilege
 *      for every table, column and the identity sequence (positive and negative)
 *   5. aclexplode over pg_namespace, pg_class and pg_attribute: every grantee
 *   6. pg_default_acl: every default-privilege row visible on the server
 *   7. `SELECT count(*) FROM upliftra.schema_migrations`, expected to FAIL
 *      with SQLSTATE 42501 (the runtime role must not read migration history)
 * No DDL, no INSERT/UPDATE/DELETE, no transaction left open.
 *
 * Output: role names, relation names, column names and privilege names only.
 * Failures go through `sanitizeIntegrationError`, so driver messages,
 * connection details, stacks and environment values are never printed.
 */

const ENV_FILE = fileURLToPath(new URL('../../.env.test', import.meta.url))

const MIRROR: Readonly<Record<AccountTableName, PgTable>> = {
  schema_migrations: schema.schemaMigrations,
  accounts: schema.accounts,
  account_passwords: schema.accountPasswords,
  account_roles: schema.accountRoles,
  admin_roles: schema.adminRoles,
  sessions: schema.sessions,
  account_tokens: schema.accountTokens,
  account_events: schema.accountEvents,
  registration_intents: schema.registrationIntents,
  profiles: schema.profiles,
  profile_education: schema.profileEducation,
  profile_experience: schema.profileExperience,
  profile_skills: schema.profileSkills,
  profile_achievements: schema.profileAchievements,
  profile_pictures: schema.profilePictures,
  legal_acceptances: schema.legalAcceptances,
}

const LOCAL = MIGRATION_ENVIRONMENTS.find((e) => e.label === 'local-test')!
const SCHEMA = TEST_DATABASE_IDENTITY.schema
const IDENTITY_SEQUENCE = 'account_events_id_seq'

function loadIsolatedTestEnv(): EnvSource {
  let text: string
  try {
    text = readFileSync(ENV_FILE, 'utf8')
  } catch {
    throw new Error('backend/.env.test is missing; copy backend/.env.test.example and set the password locally')
  }
  const file = parseDotenv(text) as Record<string, string>
  if (file['UPLIFTRA_DB_INTEGRATION'] !== '1') {
    throw new Error('backend/.env.test must contain UPLIFTRA_DB_INTEGRATION=1 to opt in to real database access')
  }
  if (file['UPLIFTRA_SCHEMA_VERIFY'] !== '1') {
    throw new Error('backend/.env.test must contain UPLIFTRA_SCHEMA_VERIFY=1 to opt in to schema verification')
  }
  if (file['NODE_ENV'] !== 'test') {
    throw new Error('backend/.env.test must set NODE_ENV=test')
  }
  const ambient = findAmbientDatabaseVariables(process.env)
  if (ambient.length > 0) {
    throw new Error(`refusing to run: ambient database variables present in the environment: ${ambient.join(', ')}`)
  }
  return file
}

async function step<T>(name: string, work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (error) {
    throw sanitizeIntegrationError(name, error)
  }
}

async function rows<T extends QueryResultRow>(client: PoolClient, text: string, values: unknown[] = []): Promise<T[]> {
  const result = await client.query<T>(text, values)
  return result.rows
}

interface RoleRow {
  rolname: string
  rolcanlogin: boolean
  rolsuper: boolean
  rolcreatedb: boolean
  rolcreaterole: boolean
  rolreplication: boolean
  rolbypassrls: boolean
}

interface RelationRow {
  relname: string
  relkind: string
  owner: string
}

interface GranteeRow {
  object: string
  grantee: string
  privilege: string
}

describe('local test database schema (owner-run, runtime-role verification)', () => {
  it('verifies the applied schema as the runtime role: identity, relations, exact privileges, ACL grantees, default ACLs and denied metadata', async () => {
    const config = await step('load-config', async () => {
      const source = loadIsolatedTestEnv()
      const app = parseEnv({ NODE_ENV: source['NODE_ENV'] })
      assert.equal(app.nodeEnv, 'test')
      const parsed = parseDatabaseEnv(source, app.nodeEnv)
      assertTestDatabaseConfig(parsed)
      assert.equal(parsed.user, LOCAL.runtimeRole)
      assert.equal(parsed.name, LOCAL.database)
      return parsed
    })

    const database = await step('create-pool', async () => createDatabase({ config, logger: createLogger({ level: 'silent' }) }))
    try {
      const client = await step('connect', () => database.pool.connect())
      try {
        await step('identity', () => runGuarded(client, async () => undefined))
        console.log('identity ok: database, user, session user, schema, loopback address, port and schema privileges match the approved local test identity')

        await step('runtime-role-flags-and-memberships', async () => {
          const [role] = await rows<RoleRow>(
            client,
            'SELECT rolname, rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls FROM pg_catalog.pg_roles WHERE rolname = current_user',
          )
          assert.ok(role, 'current role row')
          assert.equal(role.rolname, LOCAL.runtimeRole)
          assert.deepEqual(
            { login: role.rolcanlogin, superuser: role.rolsuper, createdb: role.rolcreatedb, createrole: role.rolcreaterole, replication: role.rolreplication, bypassrls: role.rolbypassrls },
            { login: true, superuser: false, createdb: false, createrole: false, replication: false, bypassrls: false },
          )
          const memberships = await rows<{ rolname: string; rolsuper: boolean }>(
            client,
            `SELECT r.rolname, r.rolsuper FROM pg_catalog.pg_auth_members m JOIN pg_catalog.pg_roles r ON r.oid = m.roleid
             WHERE m.member = (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = current_user) ORDER BY 1`,
          )
          console.log(`runtime role memberships: ${memberships.length === 0 ? 'none' : memberships.map((m) => m.rolname).join(', ')}`)
          assert.deepEqual(memberships, [], 'the runtime role must not be a member of any role')
        })

        await step('relations-and-columns', async () => {
          const relations = await rows<RelationRow>(
            client,
            `SELECT c.relname, c.relkind, c.relowner::regrole::text AS owner FROM pg_catalog.pg_class c
             JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = $1 AND c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f') ORDER BY c.relname`,
            [SCHEMA],
          )
          console.log(`relations in ${SCHEMA}: ${relations.map((r) => `${r.relname} (${r.relkind}, owner ${r.owner})`).join('; ')}`)
          assert.deepEqual(
            relations.map((r) => [r.relname, r.relkind]),
            [...[...ACCOUNT_TABLE_NAMES].map((t) => [t, 'r']), [IDENTITY_SEQUENCE, 'S']].sort((a, b) => (a[0]! < b[0]! ? -1 : 1)),
          )
          for (const r of relations) assert.equal(r.owner, LOCAL.migratorRole, `${r.relname} owner`)
          for (const table of ACCOUNT_TABLE_NAMES) {
            const columns = await rows<{ attname: string }>(
              client,
              `SELECT a.attname FROM pg_catalog.pg_attribute a WHERE a.attrelid = ($1 || '.' || $2)::regclass AND a.attnum > 0 AND NOT a.attisdropped ORDER BY a.attnum`,
              [SCHEMA, table],
            )
            assert.deepEqual(
              columns.map((c) => c.attname),
              getTableConfig(MIRROR[table]).columns.map((c) => c.name),
              `${table}: catalog columns versus Drizzle mirror`,
            )
          }
        })

        await step('privilege-matrix', async () => {
          const failures: string[] = []
          for (const table of ACCOUNT_TABLE_NAMES) {
            const grant = RUNTIME_TABLE_GRANTS[table]
            const qualified = `${SCHEMA}.${table}`
            const expectTable: Record<string, boolean> = {
              SELECT: grant.select,
              INSERT: grant.insert === 'all',
              UPDATE: false,
              DELETE: grant.delete,
              ...Object.fromEntries(FORBIDDEN_RUNTIME_TABLE_PRIVILEGES.map((p) => [p, false])),
            }
            for (const [privilege, expected] of Object.entries(expectTable)) {
              const [row] = await rows<{ ok: boolean }>(client, 'SELECT has_table_privilege(current_user, $1, $2) AS ok', [qualified, privilege])
              if (row?.ok !== expected) failures.push(`${table} ${privilege}: expected ${expected}, got ${String(row?.ok)}`)
            }
            for (const column of getTableConfig(MIRROR[table]).columns.map((c) => c.name)) {
              const expectColumn: Record<string, boolean> = {
                SELECT: grant.select,
                INSERT: grant.insert === 'all' || (grant.insert !== false && grant.insert.includes(column)),
                UPDATE: grant.update !== false && grant.update.includes(column),
              }
              for (const [privilege, expected] of Object.entries(expectColumn)) {
                const [row] = await rows<{ ok: boolean }>(client, 'SELECT has_column_privilege(current_user, $1, $2, $3) AS ok', [qualified, column, privilege])
                if (row?.ok !== expected) failures.push(`${table}.${column} ${privilege}: expected ${expected}, got ${String(row?.ok)}`)
              }
            }
          }
          for (const privilege of ['USAGE', 'SELECT', 'UPDATE']) {
            const [row] = await rows<{ ok: boolean }>(client, 'SELECT has_sequence_privilege(current_user, $1, $2) AS ok', [`${SCHEMA}.${IDENTITY_SEQUENCE}`, privilege])
            if (row?.ok !== false) failures.push(`${IDENTITY_SEQUENCE} ${privilege}: expected false, got ${String(row?.ok)}`)
          }
          assert.deepEqual(failures, [])
          console.log('privilege matrix ok: every table, column and sequence privilege matches RUNTIME_TABLE_GRANTS (positive and negative)')
        })

        await step('acl-grantees', async () => {
          const allowed = new Set<string>([LOCAL.migratorRole, LOCAL.runtimeRole])
          const grantees = await rows<GranteeRow>(
            client,
            `SELECT 'schema ' || n.nspname AS object, CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE a.grantee::regrole::text END AS grantee, a.privilege_type AS privilege
               FROM pg_catalog.pg_namespace n CROSS JOIN LATERAL aclexplode(n.nspacl) a WHERE n.nspname = $1
             UNION ALL
             SELECT c.relname, CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE a.grantee::regrole::text END, a.privilege_type
               FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace CROSS JOIN LATERAL aclexplode(c.relacl) a
              WHERE n.nspname = $1 AND c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f')
             UNION ALL
             SELECT c.relname || '.' || att.attname, CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE a.grantee::regrole::text END, a.privilege_type
               FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
               JOIN pg_catalog.pg_attribute att ON att.attrelid = c.oid AND att.attnum > 0 AND NOT att.attisdropped
               CROSS JOIN LATERAL aclexplode(att.attacl) a
              WHERE n.nspname = $1
             ORDER BY 1, 2, 3`,
            [SCHEMA],
          )
          const unexpected = grantees.filter((g) => !allowed.has(g.grantee))
          console.log(`ACL grantees in ${SCHEMA}: ${[...new Set(grantees.map((g) => g.grantee))].join(', ') || 'none'}`)
          assert.deepEqual(unexpected, [], 'only the migrator (owner) and the runtime role may appear in any ACL (PUBLIC included)')
          const runtimeTablePrivileges = grantees.filter((g) => g.grantee === LOCAL.runtimeRole && !g.object.includes('.') && !g.object.startsWith('schema '))
          for (const g of runtimeTablePrivileges) {
            assert.ok(!(FORBIDDEN_RUNTIME_TABLE_PRIVILEGES as readonly string[]).includes(g.privilege), `${g.object}: ${g.privilege} granted to the runtime role`)
            assert.notEqual(g.object, 'schema_migrations', 'runtime role has a privilege on schema_migrations')
            assert.notEqual(g.object, IDENTITY_SEQUENCE, 'runtime role has a privilege on the identity sequence')
          }
        })

        await step('default-acls', async () => {
          const defaults = await rows<{ role: string; schema: string; objtype: string; acl: string }>(
            client,
            `SELECT d.defaclrole::regrole::text AS role, CASE WHEN d.defaclnamespace = 0 THEN '(global)' ELSE d.defaclnamespace::regnamespace::text END AS schema,
                    d.defaclobjtype AS objtype, d.defaclacl::text AS acl
               FROM pg_catalog.pg_default_acl d ORDER BY 1, 2, 3`,
          )
          console.log(`pg_default_acl rows: ${defaults.length === 0 ? 'none' : defaults.map((d) => `${d.role} ${d.schema} ${d.objtype} ${d.acl}`).join('; ')}`)
          const offending = defaults.filter((d) => d.role === LOCAL.migratorRole || d.schema === SCHEMA)
          assert.deepEqual(offending, [], 'no default privileges may exist for the migrator (any schema) or for schema upliftra (any role)')
        })

        await step('migration-metadata-denied', async () => {
          let code: string | undefined
          let succeeded = false
          try {
            await client.query(`SELECT count(*) FROM ${SCHEMA}.schema_migrations`)
            succeeded = true
          } catch (error) {
            const diagnostic = describeError(error)
            code = diagnostic.kind === 'database' ? diagnostic.code : undefined
          }
          assert.equal(succeeded, false, 'the runtime role must not be able to read upliftra.schema_migrations')
          assert.equal(code, '42501', 'expected insufficient_privilege')
          console.log(`migration metadata denied to the runtime role (SQLSTATE 42501); ${MIGRATION_FILES.length} migrations are expected in the history, which only the migrator can verify`)
        })
      } finally {
        client.release()
      }
    } finally {
      const result = await step('close-pool', () => database.close())
      assert.deepEqual(result, { forced: false })
      assert.equal(database.pool.totalCount, 0)
    }
  })
})
