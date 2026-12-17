import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { rootCertificates } from 'node:tls'
import { after, before, describe, it } from 'node:test'
import { isAppError } from '../src/lib/errors.js'
import { ACCOUNT_TABLE_NAMES } from '../src/db/constants.js'
import {
  buildPoolOptions,
  createDatabase,
  createDatabaseProbe,
  DATABASE_TIMEOUTS,
  isReady,
  READINESS_REQUIRED_CHECKS,
  READINESS_REQUIRED_TABLES,
  READINESS_SQL,
  verifyReadinessRows,
  type ReadinessRow,
} from '../src/db/pool.js'
import { loadVerifiedTls } from '../src/db/tls.js'
import { captureLogs, createFakePool, healthyReadinessRows, readinessRowsWithoutTable, testDatabaseConfig } from './helpers.js'

const FAST = { readinessMs: 100, closeMs: 100 }
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
const isUnavailable = (reason: string) => (err: unknown) =>
  isAppError(err) && err.code === 'DATABASE_UNAVAILABLE' && err.message.includes(`(${reason})`)

let dir: string
before(() => {
  dir = mkdtempSync(join(tmpdir(), 'upliftra-pool-'))
})
after(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe('buildPoolOptions', () => {
  it('passes every connection parameter explicitly for the local test identity', () => {
    const options = buildPoolOptions(testDatabaseConfig(), undefined)
    assert.deepEqual(options, {
      host: '127.0.0.1',
      port: 5432,
      database: 'upliftra_test',
      user: 'upliftra_test_user',
      password: 'dummy-test-password-not-real',
      ssl: false,
      sslnegotiation: 'postgres',
      application_name: 'upliftra-api',
      max: 2,
      connectionTimeoutMillis: DATABASE_TIMEOUTS.connectMs,
      idleTimeoutMillis: DATABASE_TIMEOUTS.idleMs,
      statement_timeout: DATABASE_TIMEOUTS.statementMs,
      query_timeout: DATABASE_TIMEOUTS.queryMs,
      allowExitOnIdle: false,
    })
    assert.ok(!('connectionString' in options))
  })

  it('attaches verified TLS options that cannot disable certificate checks', () => {
    const path = join(dir, 'ca.crt')
    writeFileSync(path, `${rootCertificates[0]}\n`)
    const tls = loadVerifiedTls(path, 'aws-1-ap-northeast-1.pooler.supabase.com')
    const options = buildPoolOptions(
      testDatabaseConfig({
        profile: 'cloud',
        host: 'aws-1-ap-northeast-1.pooler.supabase.com',
        name: 'postgres',
        user: 'upliftra_app.abcdefghijklmnopqrst',
        ssl: { mode: 'verify-full', caPath: path },
        poolMax: 3,
      }),
      tls,
    )
    assert.deepEqual(options.ssl, {
      ca: [rootCertificates[0]],
      rejectUnauthorized: true,
      servername: 'aws-1-ap-northeast-1.pooler.supabase.com',
    })
    assert.equal(options.max, 3)
  })
})

describe('createDatabase with the real pg driver (no connection)', () => {
  it('constructs the pool and Drizzle without opening a socket, and closes cleanly', async () => {
    const logs = captureLogs()
    const socketsBefore = process.getActiveResourcesInfo().filter((r) => r === 'TCPSocketWrap').length
    const database = createDatabase({ config: testDatabaseConfig(), logger: logs.logger })
    assert.equal(database.pool.totalCount, 0)
    assert.equal(typeof database.orm.execute, 'function')
    const socketsAfter = process.getActiveResourcesInfo().filter((r) => r === 'TCPSocketWrap').length
    assert.equal(socketsAfter, socketsBefore, 'constructing the database must not open sockets')
    assert.equal(database.closing, false)

    const first = database.close()
    const second = database.close()
    assert.equal(first, second)
    assert.deepEqual(await first, { forced: false })
    assert.equal(database.closing, true)
    await assert.rejects(database.ping(), isUnavailable('closing'))
    assert.equal(database.pool.totalCount, 0)
  })

  it('fails startup safely when the CA file is unusable, without echoing the path', () => {
    const logs = captureLogs()
    assert.throws(
      () =>
        createDatabase({
          config: testDatabaseConfig({ ssl: { mode: 'verify-full', caPath: join(dir, 'missing-dummy-ca-secret.crt') } }),
          logger: logs.logger,
        }),
      (error: unknown) => error instanceof Error && !error.message.includes('dummy-ca-secret') && /DATABASE_SSL_CA_PATH/.test(error.message),
    )
  })
})

describe('readiness schema check', () => {
  const HEALTHY = { schema: 'ok', missingTables: [], missingColumns: [], missingPrivileges: [] }
  const withGranted = (predicate: (row: ReadinessRow) => boolean, granted: boolean | null) =>
    healthyReadinessRows().map((row) => (predicate(row) ? { ...row, granted } : row))

  it('requires every runtime-accessible application table and never schema_migrations', () => {
    assert.deepEqual(READINESS_REQUIRED_TABLES, ACCOUNT_TABLE_NAMES.filter((n) => n !== 'schema_migrations'))
    assert.equal(READINESS_REQUIRED_TABLES.length, 15)
    assert.ok(!READINESS_REQUIRED_CHECKS.some((c) => c.name === 'schema_migrations'))
  })

  it('derives the checks from the privilege matrix: schema usage, table-level and column-level privileges', () => {
    assert.deepEqual(READINESS_REQUIRED_CHECKS[0], { name: 'upliftra', privilege: 'USAGE', column: null })
    const of = (name: string) => READINESS_REQUIRED_CHECKS.filter((c) => c.name === name).map((c) => `${c.privilege}${c.column ? ':' + c.column : ''}`)
    assert.deepEqual(of('account_events'), ['INSERT'], 'append-only audit table: INSERT only, never SELECT')
    assert.deepEqual(of('admin_roles'), ['SELECT'])
    assert.deepEqual(of('account_roles'), ['SELECT', 'INSERT:account_id', 'INSERT:role'], 'column-level INSERT where the matrix lists columns')
    assert.deepEqual(of('sessions'), ['SELECT', 'INSERT', 'UPDATE:last_seen_at', 'UPDATE:revoked_at', 'UPDATE:revoked_reason', 'DELETE'])
    assert.deepEqual(of('profile_pictures'), ['SELECT', 'INSERT', 'UPDATE:version', 'UPDATE:object_key', 'UPDATE:byte_size', 'UPDATE:width', 'UPDATE:height', 'UPDATE:updated_at', 'DELETE'])
    assert.deepEqual(of('legal_acceptances'), ['SELECT', 'INSERT:account_id', 'INSERT:document', 'INSERT:version', 'INSERT:origin'], 'append-only history (0010): no table-level INSERT, no UPDATE, no DELETE')
    assert.deepEqual(of('accounts').filter((c) => c.startsWith('UPDATE:')), ['UPDATE:display_name', 'UPDATE:status', 'UPDATE:status_changed_at', 'UPDATE:deletion_requested_at', 'UPDATE:updated_at', 'UPDATE:terms_version', 'UPDATE:terms_accepted_at', 'UPDATE:privacy_version', 'UPDATE:privacy_acknowledged_at'], 'the four legal columns of 0010 are required, so a database without 0010 is not ready')
    assert.equal(READINESS_REQUIRED_CHECKS.length, 100)
    assert.ok(!READINESS_REQUIRED_CHECKS.some((c) => c.privilege === 'UPDATE' && c.column === null), 'table-level UPDATE is never required')
    assert.ok(READINESS_REQUIRED_CHECKS.every((c) => c.privilege === 'USAGE' || ACCOUNT_TABLE_NAMES.includes(c.name as never)))
    assert.equal(new Set(READINESS_REQUIRED_CHECKS.map((c) => `${c.privilege} ${c.name}.${c.column}`)).size, READINESS_REQUIRED_CHECKS.length, 'no duplicate check')
  })

  it('is one read-only catalogue statement with every name inlined as a validated constant', () => {
    assert.match(READINESS_SQL, /^WITH required\(name, privilege, column_name\) AS \(/)
    assert.ok(READINESS_SQL.includes("n.nspname = 'upliftra'"))
    assert.ok(READINESS_SQL.includes('pg_catalog.has_schema_privilege'))
    assert.ok(READINESS_SQL.includes('pg_catalog.has_table_privilege'))
    assert.ok(READINESS_SQL.includes('pg_catalog.has_column_privilege(t.oid, a.attnum, r.privilege)'))
    assert.ok(READINESS_SQL.includes('NOT a.attisdropped'))
    for (const check of READINESS_REQUIRED_CHECKS) {
      if (check.privilege === 'USAGE') continue
      assert.ok(READINESS_SQL.includes(`('${check.name}', '${check.privilege}', ${check.column === null ? 'NULL' : `'${check.column}'`})`) || READINESS_SQL.includes(`('${check.name}', '${check.privilege}', NULL::text)`), `${check.privilege} ${check.name}.${check.column}`)
    }
    assert.ok(!READINESS_SQL.includes('schema_migrations'))
    const withoutLiterals = READINESS_SQL.replace(/'[A-Za-z_]+'/g, '')
    assert.ok(!/\b(INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|GRANT|TRUNCATE)\b/.test(withoutLiterals), 'no statement other than SELECT')
    assert.equal(READINESS_SQL.split('\n').filter((line) => /^(SELECT|UNION ALL|WITH)/.test(line)).length, 4)
  })

  it('classifies rows: healthy, missing schema, no usage, missing table, missing column, missing privilege', () => {
    assert.deepEqual(verifyReadinessRows(healthyReadinessRows()), HEALTHY)
    assert.equal(isReady(verifyReadinessRows(healthyReadinessRows())), true)

    const noSchema = verifyReadinessRows(healthyReadinessRows().map((row) => ({ ...row, granted: null })))
    assert.equal(noSchema.schema, 'missing')
    assert.deepEqual(noSchema.missingTables, READINESS_REQUIRED_TABLES)
    assert.deepEqual(noSchema.missingColumns, [])
    assert.deepEqual(noSchema.missingPrivileges, [])

    assert.deepEqual(verifyReadinessRows(withGranted((r) => r.privilege === 'USAGE', false)), { ...HEALTHY, schema: 'no_usage' })
    assert.deepEqual(verifyReadinessRows(readinessRowsWithoutTable('profile_pictures')), { ...HEALTHY, missingTables: ['profile_pictures'] })
    assert.deepEqual(verifyReadinessRows(withGranted((r) => r.name === 'profiles' && r.column_name === 'visibility', null)), { ...HEALTHY, missingColumns: ['profiles.visibility'] })
    assert.deepEqual(verifyReadinessRows(withGranted((r) => r.name === 'accounts' && r.privilege === 'SELECT', false)), { ...HEALTHY, missingPrivileges: ['SELECT accounts'] })
    assert.deepEqual(verifyReadinessRows(withGranted((r) => r.name === 'account_events' && r.privilege === 'INSERT', false)), { ...HEALTHY, missingPrivileges: ['INSERT account_events'] })
    assert.deepEqual(verifyReadinessRows(withGranted((r) => r.name === 'sessions' && r.privilege === 'UPDATE' && r.column_name === 'revoked_at', false)), { ...HEALTHY, missingPrivileges: ['UPDATE sessions.revoked_at'] })
    assert.deepEqual(verifyReadinessRows(withGranted((r) => r.name === 'account_roles' && r.privilege === 'INSERT', false)), { ...HEALTHY, missingPrivileges: ['INSERT account_roles.account_id', 'INSERT account_roles.role'] })
    assert.deepEqual(verifyReadinessRows(withGranted((r) => r.name === 'sessions' && r.privilege === 'DELETE', false)), { ...HEALTHY, missingPrivileges: ['DELETE sessions'] })

    // Rows the statement would never omit, but a fake might: an absent check is not granted.
    assert.deepEqual(verifyReadinessRows([]), { schema: 'missing', missingTables: READINESS_REQUIRED_TABLES, missingColumns: [], missingPrivileges: [] })
    assert.deepEqual(verifyReadinessRows(healthyReadinessRows().filter((r) => r.name !== 'profile_pictures')), { ...HEALTHY, missingTables: ['profile_pictures'] })
    assert.deepEqual(
      verifyReadinessRows(healthyReadinessRows().filter((r) => !(r.name === 'profiles' && r.column_name === 'about'))),
      { ...HEALTHY, missingColumns: ['profiles.about'] },
    )
    // An unexpected extra row is ignored; it is not the probe's business.
    assert.deepEqual(verifyReadinessRows([...healthyReadinessRows(), { name: 'dummy_extra', privilege: 'SELECT', column_name: null, granted: false }]), HEALTHY)
  })
})

describe('createDatabaseProbe', () => {
  it('releases the client healthy after a successful check', async () => {
    const fake = createFakePool()
    const probe = createDatabaseProbe(fake.pool, captureLogs().logger, FAST)
    await probe.ping()
    assert.equal(fake.connects(), 1)
    assert.deepEqual(fake.clients[0]!.releases, [undefined])
  })

  for (const [name, options, expected] of [
    ['the whole schema is missing', { readinessRows: healthyReadinessRows().map((r) => ({ ...r, granted: null })) }, { schema: 'missing', missingTables: READINESS_REQUIRED_TABLES, missingColumns: [], missingPrivileges: [] }],
    ['the role has no USAGE on the schema', { readinessRows: healthyReadinessRows().map((r) => (r.privilege === 'USAGE' ? { ...r, granted: false } : r)) }, { schema: 'no_usage', missingTables: [], missingColumns: [], missingPrivileges: [] }],
    ['one required table is missing', { readinessRows: readinessRowsWithoutTable('profile_pictures') }, { schema: 'ok', missingTables: ['profile_pictures'], missingColumns: [], missingPrivileges: [] }],
    ['one required column is missing', { readinessRows: healthyReadinessRows().map((r) => (r.name === 'profile_pictures' && r.column_name === 'byte_size' ? { ...r, granted: null } : r)) }, { schema: 'ok', missingTables: [], missingColumns: ['profile_pictures.byte_size'], missingPrivileges: [] }],
    ['a table-level privilege is missing', { readinessRows: healthyReadinessRows().map((r) => (r.name === 'sessions' && r.privilege === 'SELECT' ? { ...r, granted: false } : r)) }, { schema: 'ok', missingTables: [], missingColumns: [], missingPrivileges: ['SELECT sessions'] }],
    ['a column-level privilege is missing', { readinessRows: healthyReadinessRows().map((r) => (r.name === 'accounts' && r.column_name === 'status' ? { ...r, granted: false } : r)) }, { schema: 'ok', missingTables: [], missingColumns: [], missingPrivileges: ['UPDATE accounts.status'] }],
  ] as const) {
    it(`reports not ready, releases the client healthy and names the gap when ${name}`, async () => {
      const fake = createFakePool(options)
      const logs = captureLogs()
      const probe = createDatabaseProbe(fake.pool, logs.logger, FAST)
      await assert.rejects(probe.ping(), (err: unknown) => isUnavailable('schema')(err) && (err as Error).cause instanceof Error)
      assert.deepEqual(fake.clients[0]!.releases, [undefined], 'the connection itself is healthy')
      const line = logs.lines().find((l) => l['operation'] === 'readiness')
      assert.ok(line, 'the gap is logged')
      assert.equal(line['schema'], expected.schema)
      assert.deepEqual(line['missingTables'], expected.missingTables)
      assert.deepEqual(line['missingColumns'], expected.missingColumns)
      assert.deepEqual(line['missingPrivileges'], expected.missingPrivileges)
      assert.equal(line['parsed'], true)
    })
  }

  it('treats a result it cannot read as not ready instead of ready', async () => {
    for (const readinessResult of [undefined, null, 'rows', { rows: 'nope' }, { rows: [{ name: 7 }] }, { rows: [null] }, { rows: [{ name: 'accounts', privilege: 'SELECT', granted: 'yes' }] }]) {
      const fake = createFakePool({ readinessResult: readinessResult === undefined ? { nothing: true } : readinessResult })
      const logs = captureLogs()
      const probe = createDatabaseProbe(fake.pool, logs.logger, FAST)
      await assert.rejects(probe.ping(), isUnavailable('schema'))
      assert.equal(logs.lines().find((l) => l['operation'] === 'readiness')?.['parsed'], false)
    }
  })

  it('destroys the client and reports a query failure when the catalogue is not accessible (permission error)', async () => {
    const denied = Object.assign(new Error('permission denied for schema dummy-secret'), { code: '42501' })
    const fake = createFakePool({ queryError: denied })
    const logs = captureLogs()
    const probe = createDatabaseProbe(fake.pool, logs.logger, FAST)
    await assert.rejects(probe.ping(), (err: unknown) => isUnavailable('query')(err) && (err as Error).cause === denied)
    assert.equal(fake.clients[0]!.releases[0], denied)
    assert.ok(!logs.raw().includes('dummy-secret'))
  })

  it('destroys the client and rejects when the query fails', async () => {
    const failure = Object.assign(new Error('relation dummy-sql-secret does not exist'), { code: '42P01' })
    const fake = createFakePool({ queryError: failure })
    const probe = createDatabaseProbe(fake.pool, captureLogs().logger, FAST)
    await assert.rejects(probe.ping(), (err: unknown) => isUnavailable('query')(err) && (err as Error).cause === failure)
    assert.equal(fake.clients[0]!.releases.length, 1)
    assert.ok(fake.clients[0]!.releases[0] instanceof Error, 'client must be released with an error so the pool destroys it')
  })

  it('destroys the client when the driver reports a query read timeout', async () => {
    const readTimeout = new Error('Query read timeout')
    const fake = createFakePool({ queryError: readTimeout })
    const probe = createDatabaseProbe(fake.pool, captureLogs().logger, FAST)
    await assert.rejects(probe.ping(), isUnavailable('query'))
    assert.equal(fake.clients[0]!.releases[0], readTimeout)
  })

  it('rejects when a connection cannot be acquired', async () => {
    const failure = Object.assign(new Error('connect ECONNREFUSED dummy-host-secret:5432'), { code: 'ECONNREFUSED' })
    const fake = createFakePool({ connectError: failure })
    const probe = createDatabaseProbe(fake.pool, captureLogs().logger, FAST)
    await assert.rejects(probe.ping(), (err: unknown) => isUnavailable('connect')(err) && (err as Error).cause === failure)
    assert.equal(fake.clients.length, 0)
  })

  it('answers a slow check within the readiness deadline while the operation completes on its own', async () => {
    const fake = createFakePool({ queryDelayMs: 300 })
    const probe = createDatabaseProbe(fake.pool, captureLogs().logger, FAST)
    const started = Date.now()
    await assert.rejects(probe.ping(), isUnavailable('timeout'))
    assert.ok(Date.now() - started < 250, 'ping must settle by the readiness deadline')
    assert.deepEqual(fake.clients[0]!.releases, [], 'the client stays checked out until the operation settles')
    await sleep(350)
    assert.deepEqual(fake.clients[0]!.releases, [undefined], 'a healthy late completion releases the client normally')
  })

  it('lets a slow connection complete and be released even after the caller gave up', async () => {
    const fake = createFakePool({ connectDelayMs: 250 })
    const probe = createDatabaseProbe(fake.pool, captureLogs().logger, FAST)
    await assert.rejects(probe.ping(), isUnavailable('timeout'))
    assert.equal(fake.clients.length, 0)
    await sleep(350)
    assert.equal(fake.clients.length, 1)
    assert.deepEqual(fake.clients[0]!.releases, [undefined])
  })

  it('coalesces concurrent checks into one connection', async () => {
    const fake = createFakePool({ queryDelayMs: 30 })
    const probe = createDatabaseProbe(fake.pool, captureLogs().logger, FAST)
    await Promise.all(Array.from({ length: 6 }, () => probe.ping()))
    assert.equal(fake.connects(), 1)
    assert.equal(fake.clients.length, 1)
  })

  it('never starts a second pool acquisition while the previous operation is unresolved', async () => {
    const fake = createFakePool({ queryDelayMs: 450 })
    const probe = createDatabaseProbe(fake.pool, captureLogs().logger, FAST)
    for (let i = 0; i < 3; i += 1) {
      await assert.rejects(probe.ping(), isUnavailable('timeout'))
    }
    assert.equal(fake.connects(), 1, 'sequential timed-out checks must attach to the single underlying operation')
    await sleep(250)
    assert.deepEqual(fake.clients[0]!.releases, [undefined], 'the first operation settled and released its client')
    // Only now does a check start a fresh operation (still slow, so it times out too).
    await assert.rejects(probe.ping(), isUnavailable('timeout'))
    assert.equal(fake.connects(), 2, 'a fresh operation starts only after the previous one settled')
    await sleep(500)
    assert.deepEqual(fake.clients.map((c) => c.releases), [[undefined], [undefined]])
  })

  it('does not cache a successful result', async () => {
    const fake = createFakePool()
    const probe = createDatabaseProbe(fake.pool, captureLogs().logger, FAST)
    await probe.ping()
    await probe.ping()
    assert.equal(fake.connects(), 2)
  })

  it('waits for the underlying operation, refuses new checks and ends the pool once on close', async () => {
    const fake = createFakePool({ queryDelayMs: 40 })
    const probe = createDatabaseProbe(fake.pool, captureLogs().logger, FAST)
    const inflight = probe.ping()
    const closing = probe.close()
    assert.equal(probe.closing, true)
    await assert.rejects(probe.ping(), isUnavailable('closing'))
    await inflight
    assert.deepEqual(await closing, { forced: false })
    assert.equal(fake.ends(), 1)
    assert.equal(await probe.close(), await closing)
    assert.equal(fake.ends(), 1)
  })

  it('reports a forced close within one budget when the operation or the pool does not finish', async () => {
    const slowQuery = createFakePool({ queryDelayMs: 1_000 })
    const probe = createDatabaseProbe(slowQuery.pool, captureLogs().logger, FAST)
    void probe.ping().catch(() => undefined)
    let started = Date.now()
    assert.deepEqual(await probe.close(60), { forced: true })
    assert.ok(Date.now() - started < 200, 'close must not wait beyond its budget for the underlying operation')

    const slowEnd = createFakePool({ endDelayMs: 500 })
    const probe2 = createDatabaseProbe(slowEnd.pool, captureLogs().logger, FAST)
    started = Date.now()
    assert.deepEqual(await probe2.close(50), { forced: true })
    assert.ok(Date.now() - started < 200)
  })

  it('logs idle-client errors through the safe serializer only', () => {
    const fake = createFakePool()
    const logs = captureLogs()
    createDatabaseProbe(fake.pool, logs.logger, FAST)
    fake.emitError(Object.assign(new Error('terminating connection: password=dummy-idle-secret host=dummy-idle-host'), { code: '57P01' }))
    const line = logs.lines().find((l) => l['msg'] === 'database idle client error')
    assert.ok(line)
    assert.equal(line['operation'], 'database-idle-client')
    const err = line['err'] as Record<string, unknown>
    assert.equal(err['kind'], 'database')
    assert.equal(err['code'], '57P01')
    assert.ok(!('message' in err) && !('stack' in err))
    assert.ok(!logs.raw().includes('dummy-idle'))
  })
})
