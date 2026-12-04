import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, it } from 'node:test'
import { parse as parseDotenv } from 'dotenv'
import { sql } from 'drizzle-orm'
import { parseEnv, type EnvSource } from '../../src/config/env.js'
import { findAmbientDatabaseVariables, parseDatabaseEnv } from '../../src/db/config.js'
import { createDatabase } from '../../src/db/pool.js'
import { assertTestDatabaseConfig, runGuarded, sanitizeIntegrationError } from '../../src/db/testGuard.js'
import { createLogger } from '../../src/lib/logger.js'

/**
 * OWNER-RUN ONLY: `npm run test:db`. Never part of `npm test`.
 *
 * Contacts the local PostgreSQL test database (127.0.0.1:5432, database
 * upliftra_test, role upliftra_test_user) and nothing else. Configuration is
 * read from `backend/.env.test` into an isolated object; the process
 * environment is never used as a source and must not contain PG*,
 * DATABASE_* or TLS-override variables. The run stops before any statement
 * unless every configuration and server-identity check passes.
 *
 * Statements executed, in order:
 *   1. TEST_IDENTITY_QUERY (read-only identity and privilege functions)
 *   2. `select 1 as one` via Drizzle
 *   3. `SELECT 1` via the readiness probe
 * No DDL, no writes, no schema introspection beyond has_schema_privilege().
 *
 * Every failure is reported through `sanitizeIntegrationError`, so the
 * runner output contains the step name and safe diagnostic fields only,
 * never a driver message, connection detail, stack or environment value.
 */

const ENV_FILE = fileURLToPath(new URL('../../.env.test', import.meta.url))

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

describe('local test database (owner-run integration)', () => {
  it('authenticates as the test runtime role, verifies server identity and permissions, runs SELECT 1, and closes', async () => {
    const config = await step('load-config', async () => {
      const source = loadIsolatedTestEnv()
      const app = parseEnv({ NODE_ENV: source['NODE_ENV'] })
      assert.equal(app.nodeEnv, 'test')
      const parsed = parseDatabaseEnv(source, app.nodeEnv)
      assertTestDatabaseConfig(parsed)
      return parsed
    })

    const database = await step('create-pool', async () => createDatabase({ config, logger: createLogger({ level: 'silent' }) }))
    let closed = false
    try {
      await step('identity-and-select', async () => {
        const client = await database.pool.connect()
        try {
          await runGuarded(client, async () => {
            const viaDrizzle = await database.orm.execute(sql`select 1 as one`)
            assert.deepEqual(viaDrizzle.rows, [{ one: 1 }])
          })
        } finally {
          client.release()
        }
      })
      console.log('identity ok: database, user, session user, schema, loopback address, port and schema privileges all match the approved local test identity')

      await step('readiness-probe', () => database.ping())
    } finally {
      const result = await step('close-pool', () => database.close())
      closed = true
      assert.deepEqual(result, { forced: false })
      assert.equal(database.pool.totalCount, 0)
    }
    assert.equal(closed, true)
  })
})
