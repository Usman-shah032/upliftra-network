import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { EnvValidationError } from '../src/config/env.js'
import {
  APPROVED_PRODUCTION_PROJECT_REFS,
  DEFAULT_CLOUD_POOL_MAX,
  DEFAULT_TEST_POOL_MAX,
  findAmbientDatabaseVariables,
  parseDatabaseEnv,
  PRODUCTION_DATABASE_IDENTITY,
  projectReferenceOf,
  type ApprovedIdentities,
} from '../src/db/config.js'
import {
  assertTestDatabaseConfig,
  runGuarded,
  sanitizeIntegrationError,
  TEST_IDENTITY_QUERY,
  TestDatabaseGuardError,
  verifyServerIdentity,
  type ServerIdentityRow,
} from '../src/db/testGuard.js'
import { testDatabaseConfig } from './helpers.js'

const CLOUD_HOST = 'aws-1-ap-northeast-1.pooler.supabase.com'
const SYNTHETIC_REF = 'abcdefghijklmnopqrst'
const CA_PATH = process.platform === 'win32' ? 'D:\\certs\\synthetic-ca.crt' : '/etc/certs/synthetic-ca.crt'

const CLOUD = {
  DATABASE_HOST: CLOUD_HOST,
  DATABASE_PORT: '5432',
  DATABASE_NAME: 'postgres',
  DATABASE_USER: `upliftra_app.${SYNTHETIC_REF}`,
  DATABASE_PASSWORD: 'dummy-cloud-password-111',
  DATABASE_SSL_MODE: 'verify-full',
  DATABASE_SSL_CA_PATH: CA_PATH,
}

const LOCAL_TEST = {
  DATABASE_HOST: '127.0.0.1',
  DATABASE_PORT: '5432',
  DATABASE_NAME: 'upliftra_test',
  DATABASE_USER: 'upliftra_test_user',
  DATABASE_PASSWORD: 'dummy-test-password-222',
  DATABASE_SSL_MODE: 'disable',
}

function failure(
  source: Record<string, string | undefined>,
  nodeEnv: 'development' | 'test' | 'production',
  approved?: ApprovedIdentities,
): EnvValidationError {
  try {
    parseDatabaseEnv(source, nodeEnv, approved)
  } catch (error) {
    if (error instanceof EnvValidationError) return error
    throw error
  }
  assert.fail('expected parseDatabaseEnv to throw EnvValidationError')
}

const variables = (error: EnvValidationError) => error.issues.map((i) => i.variable).sort()

describe('parseDatabaseEnv: approved identities', () => {
  it('accepts the cloud runtime identity in development with verified TLS', () => {
    const config = parseDatabaseEnv(CLOUD, 'development')
    assert.deepEqual(config, {
      profile: 'cloud',
      host: CLOUD_HOST,
      port: 5432,
      name: 'postgres',
      user: `upliftra_app.${SYNTHETIC_REF}`,
      password: 'dummy-cloud-password-111',
      ssl: { mode: 'verify-full', caPath: CA_PATH },
      poolMax: DEFAULT_CLOUD_POOL_MAX,
    })
  })

  it('refuses production for a well-formed but unapproved project reference, even for the matching tuple', () => {
    const error = failure(CLOUD, 'production')
    assert.deepEqual(variables(error), ['DATABASE_USER'])
    assert.match(error.issues[0]!.message, /not part of an approved runtime database identity for NODE_ENV=production/)
    assert.ok(!error.message.includes(SYNTHETIC_REF), 'the supplied reference is never echoed')
    assert.ok(variables(failure(LOCAL_TEST, 'production')).includes('DATABASE_HOST'))
  })

  it('fails closed with an explicit message if the committed allowlist were empty', () => {
    const error = failure(CLOUD, 'production', { productionProjectRefs: [] })
    assert.deepEqual(variables(error), ['DATABASE_USER'])
    assert.match(error.issues[0]!.message, /no production project reference is approved yet/)
    assert.match(error.issues[0]!.message, /APPROVED_PRODUCTION_PROJECT_REFS/)
    assert.ok(!error.message.includes(SYNTHETIC_REF))
  })

  it('accepts the isolated local test identity only under NODE_ENV=test', () => {
    const config = parseDatabaseEnv(LOCAL_TEST, 'test')
    assert.deepEqual(config, {
      profile: 'local-test',
      host: '127.0.0.1',
      port: 5432,
      name: 'upliftra_test',
      user: 'upliftra_test_user',
      password: 'dummy-test-password-222',
      ssl: { mode: 'disable' },
      poolMax: DEFAULT_TEST_POOL_MAX,
    })
    for (const nodeEnv of ['development', 'production'] as const) {
      const error = failure(LOCAL_TEST, nodeEnv)
      assert.ok(variables(error).includes('DATABASE_HOST'), nodeEnv)
      assert.ok(variables(error).includes('DATABASE_USER'), nodeEnv)
    }
  })

  it('honours an explicit pool size within bounds', () => {
    assert.equal(parseDatabaseEnv({ ...LOCAL_TEST, DATABASE_POOL_MAX: '1' }, 'test').poolMax, 1)
    assert.equal(parseDatabaseEnv({ ...CLOUD, DATABASE_POOL_MAX: '10' }, 'development').poolMax, 10)
    assert.equal(parseDatabaseEnv(CLOUD, 'development').poolMax, DEFAULT_CLOUD_POOL_MAX)
    for (const DATABASE_POOL_MAX of ['0', '11', 'many', '-1']) {
      assert.deepEqual(variables(failure({ ...LOCAL_TEST, DATABASE_POOL_MAX }, 'test')), ['DATABASE_POOL_MAX'])
    }
  })
})

describe('parseDatabaseEnv: the committed production allowlist', () => {
  /** The reference the owner approved on 17 December 2026 (part of the project URL, not a secret). */
  const APPROVED_REF = 'tiklnedqcwijklmzpsfh'
  const PRODUCTION = { ...CLOUD, DATABASE_USER: `upliftra_app.${APPROVED_REF}` }

  it('contains exactly the approved reference, well formed', () => {
    assert.deepEqual(APPROVED_PRODUCTION_PROJECT_REFS, [APPROVED_REF])
    assert.equal(projectReferenceOf(PRODUCTION.DATABASE_USER), APPROVED_REF)
  })

  it('accepts the approved identity under NODE_ENV=production with the default allowlist', () => {
    const config = parseDatabaseEnv(PRODUCTION, 'production')
    assert.equal(config.profile, 'production')
    assert.equal(config.host, PRODUCTION_DATABASE_IDENTITY.host)
    assert.equal(config.port, PRODUCTION_DATABASE_IDENTITY.port)
    assert.equal(config.name, PRODUCTION_DATABASE_IDENTITY.name)
    assert.equal(config.user, `${PRODUCTION_DATABASE_IDENTITY.runtimeRole}.${APPROVED_REF}`)
    assert.equal(config.ssl.mode, 'verify-full')
    assert.equal(config.poolMax, 3)
  })

  it('rejects another syntactically valid reference with the default allowlist, without echoing it', () => {
    const other = 'zyxwvutsrqponmlkjihg'
    const error = failure({ ...CLOUD, DATABASE_USER: `upliftra_app.${other}` }, 'production')
    assert.deepEqual(variables(error), ['DATABASE_USER'])
    assert.ok(!error.message.includes(other) && !error.message.includes(APPROVED_REF))
    // One character off the approved reference is just another unapproved reference.
    const nearMiss = `${APPROVED_REF.slice(0, 19)}${APPROVED_REF.endsWith('a') ? 'b' : 'a'}`
    assert.deepEqual(variables(failure({ ...CLOUD, DATABASE_USER: `upliftra_app.${nearMiss}` }, 'production')), ['DATABASE_USER'])
  })

  it('still refuses the approved reference on any other host, port, database, role or TLS mode, and under test', () => {
    assert.ok(variables(failure({ ...PRODUCTION, DATABASE_HOST: 'aws-0-us-east-1.pooler.supabase.com' }, 'production')).includes('DATABASE_HOST'))
    assert.ok(variables(failure({ ...PRODUCTION, DATABASE_PORT: '6543' }, 'production')).includes('DATABASE_PORT'))
    assert.ok(variables(failure({ ...PRODUCTION, DATABASE_NAME: 'upliftra' }, 'production')).includes('DATABASE_NAME'))
    assert.ok(variables(failure({ ...PRODUCTION, DATABASE_USER: `postgres.${APPROVED_REF}` }, 'production')).includes('DATABASE_USER'))
    assert.ok(variables(failure({ ...PRODUCTION, DATABASE_USER: `upliftra_migrator.${APPROVED_REF}` }, 'production')).includes('DATABASE_USER'))
    assert.ok(variables(failure({ ...PRODUCTION, DATABASE_SSL_MODE: 'disable' }, 'production')).includes('DATABASE_SSL_MODE'))
    assert.ok(variables(failure({ ...PRODUCTION, DATABASE_SSL_CA_PATH: '' }, 'production')).includes('DATABASE_SSL_CA_PATH'))
    assert.ok(variables(failure(PRODUCTION, 'test')).length > 0)
    assert.equal(parseDatabaseEnv(PRODUCTION, 'development').profile, 'cloud', 'development still shape-checks the same login')
  })
})

describe('parseDatabaseEnv: production identity', () => {
  const APPROVED: ApprovedIdentities = { productionProjectRefs: [SYNTHETIC_REF] }
  const OTHER_REF = 'bcdefghijklmnopqrstu'

  it('pins the approved project exactly: pooler host, 5432, postgres and the restricted runtime role', () => {
    assert.deepEqual(PRODUCTION_DATABASE_IDENTITY, {
      host: 'aws-1-ap-northeast-1.pooler.supabase.com',
      port: 5432,
      name: 'postgres',
      runtimeRole: 'upliftra_app',
    })
    assert.equal(projectReferenceOf(`upliftra_app.${SYNTHETIC_REF}`), SYNTHETIC_REF)
    for (const user of ['upliftra_app', 'upliftra_app.', 'upliftra_app.ABC', `upliftra_migrator.${SYNTHETIC_REF}`, `postgres.${SYNTHETIC_REF}`, `upliftra_app.${SYNTHETIC_REF}x`]) {
      assert.equal(projectReferenceOf(user), undefined, user)
    }
  })

  it('accepts the approved identity with verified TLS and reports the production profile', () => {
    const config = parseDatabaseEnv(CLOUD, 'production', APPROVED)
    assert.deepEqual(config, {
      profile: 'production',
      host: CLOUD_HOST,
      port: 5432,
      name: 'postgres',
      user: `upliftra_app.${SYNTHETIC_REF}`,
      password: 'dummy-cloud-password-111',
      ssl: { mode: 'verify-full', caPath: CA_PATH },
      poolMax: DEFAULT_CLOUD_POOL_MAX,
    })
    assert.equal(parseDatabaseEnv({ ...CLOUD, DATABASE_POOL_MAX: '5' }, 'production', APPROVED).poolMax, 5)
  })

  it('refuses a runtime login for any project reference that is not approved, by name and without echoing it', () => {
    const error = failure({ ...CLOUD, DATABASE_USER: `upliftra_app.${OTHER_REF}` }, 'production', APPROVED)
    assert.deepEqual(variables(error), ['DATABASE_USER'])
    assert.match(error.issues[0]!.message, /approved runtime database identity for NODE_ENV=production/)
    assert.ok(!error.message.includes(OTHER_REF))
  })

  const rejected: Array<[string, Record<string, string | undefined>, string[]]> = [
    ['the administrator role', { DATABASE_USER: `postgres.${SYNTHETIC_REF}` }, ['DATABASE_USER']],
    ['the migration role', { DATABASE_USER: `upliftra_migrator.${SYNTHETIC_REF}` }, ['DATABASE_USER']],
    ['the service role', { DATABASE_USER: `service_role.${SYNTHETIC_REF}` }, ['DATABASE_USER']],
    ['the runtime role without a project reference', { DATABASE_USER: 'upliftra_app' }, ['DATABASE_USER']],
    ['another pooler host', { DATABASE_HOST: 'aws-0-us-east-1.pooler.supabase.com' }, ['DATABASE_HOST']],
    ['the direct database host', { DATABASE_HOST: `db.${SYNTHETIC_REF}.supabase.co` }, ['DATABASE_HOST']],
    ['the transaction pooler port', { DATABASE_PORT: '6543' }, ['DATABASE_PORT']],
    ['another database', { DATABASE_NAME: 'upliftra_test' }, ['DATABASE_NAME']],
  ]
  for (const [name, overrides, expected] of rejected) {
    it(`rejects ${name} in production`, () => {
      const error = failure({ ...CLOUD, ...overrides }, 'production', APPROVED)
      assert.deepEqual(variables(error), expected)
      for (const issue of error.issues) assert.match(issue.message, /approved runtime database identity for NODE_ENV=production/)
    })
  }

  it('rejects the local test identity in production on every differing field', () => {
    const error = failure(LOCAL_TEST, 'production', APPROVED)
    assert.deepEqual(variables(error), ['DATABASE_HOST', 'DATABASE_NAME', 'DATABASE_SSL_MODE', 'DATABASE_USER'])
  })

  it('never accepts DATABASE_SSL_MODE=disable in production, even for the approved identity', () => {
    const error = failure({ ...CLOUD, DATABASE_SSL_MODE: 'disable', DATABASE_SSL_CA_PATH: undefined }, 'production', APPROVED)
    assert.deepEqual(variables(error), ['DATABASE_SSL_MODE'])
    assert.match(error.issues[0]!.message, /production requires verify-full/)
    assert.deepEqual(variables(failure({ ...CLOUD, DATABASE_SSL_CA_PATH: undefined }, 'production', APPROVED)), ['DATABASE_SSL_CA_PATH'])
  })

  it('ignores malformed entries in the approved list instead of widening the match', () => {
    const sloppy: ApprovedIdentities = { productionProjectRefs: ['ABCDEFGHIJKLMNOPQRST', 'short', `${SYNTHETIC_REF}x`] }
    const error = failure(CLOUD, 'production', sloppy)
    assert.deepEqual(variables(error), ['DATABASE_USER'])
    assert.match(error.issues[0]!.message, /no production project reference is approved yet/)
  })

  it('still refuses ambient variables and rejects the approved identity under NODE_ENV=test', () => {
    assert.ok(variables(failure({ ...CLOUD, PGSSLMODE: 'disable' }, 'production', APPROVED)).includes('PGSSLMODE'))
    assert.deepEqual(variables(failure(CLOUD, 'test', APPROVED)), ['DATABASE_HOST', 'DATABASE_NAME', 'DATABASE_USER'])
  })
})

describe('parseDatabaseEnv: rejected identities', () => {
  const cases: Array<[string, Record<string, string>, 'development' | 'test' | 'production', string[]]> = [
    ['administrator role in the cloud', { ...CLOUD, DATABASE_USER: `postgres.${SYNTHETIC_REF}` }, 'development', ['DATABASE_USER']],
    ['bare postgres user', { ...CLOUD, DATABASE_USER: 'postgres' }, 'development', ['DATABASE_USER']],
    ['migration role in the cloud', { ...CLOUD, DATABASE_USER: `upliftra_migrator.${SYNTHETIC_REF}` }, 'development', ['DATABASE_USER']],
    ['service role', { ...CLOUD, DATABASE_USER: `service_role.${SYNTHETIC_REF}` }, 'development', ['DATABASE_USER']],
    ['runtime user without project reference', { ...CLOUD, DATABASE_USER: 'upliftra_app' }, 'development', ['DATABASE_USER']],
    ['runtime user with a malformed reference', { ...CLOUD, DATABASE_USER: 'upliftra_app.ABC' }, 'development', ['DATABASE_USER']],
    ['unapproved cloud host', { ...CLOUD, DATABASE_HOST: 'db.example.supabase.co' }, 'development', ['DATABASE_HOST']],
    ['unapproved cloud port', { ...CLOUD, DATABASE_PORT: '6543' }, 'development', ['DATABASE_PORT']],
    ['unapproved cloud database', { ...CLOUD, DATABASE_NAME: 'upliftra_test' }, 'development', ['DATABASE_NAME']],
    ['local test migration role', { ...LOCAL_TEST, DATABASE_USER: 'upliftra_test_migrator' }, 'test', ['DATABASE_USER']],
    ['local administrator', { ...LOCAL_TEST, DATABASE_USER: 'postgres' }, 'test', ['DATABASE_USER']],
    ['the unrelated local project database', { ...LOCAL_TEST, DATABASE_NAME: 'project' }, 'test', ['DATABASE_NAME']],
    ['the local postgres database', { ...LOCAL_TEST, DATABASE_NAME: 'postgres' }, 'test', ['DATABASE_NAME']],
    ['a non-loopback test host', { ...LOCAL_TEST, DATABASE_HOST: 'localhost' }, 'test', ['DATABASE_HOST']],
    ['the cloud identity under NODE_ENV=test', CLOUD, 'test', ['DATABASE_HOST', 'DATABASE_NAME', 'DATABASE_USER']],
  ]
  for (const [name, source, nodeEnv, expected] of cases) {
    it(`rejects ${name}`, () => {
      const error = failure(source, nodeEnv)
      for (const variable of expected) {
        const issue = error.issues.find((i) => i.variable === variable)
        assert.ok(issue, `${name}: expected an issue for ${variable}, got ${variables(error)}`)
        assert.match(issue.message, /approved runtime database identity/)
      }
    })
  }
})

describe('parseDatabaseEnv: TLS rules', () => {
  it('rejects disable outside the local test identity', () => {
    const error = failure({ ...CLOUD, DATABASE_SSL_MODE: 'disable', DATABASE_SSL_CA_PATH: undefined }, 'development')
    assert.ok(variables(error).includes('DATABASE_SSL_MODE'))
    assert.match(error.issues.find((i) => i.variable === 'DATABASE_SSL_MODE')!.message, /only accepted for the isolated local test/)
  })

  it('rejects verify-full without an absolute CA path', () => {
    assert.deepEqual(variables(failure({ ...CLOUD, DATABASE_SSL_CA_PATH: undefined }, 'development')), ['DATABASE_SSL_CA_PATH'])
    assert.deepEqual(variables(failure({ ...CLOUD, DATABASE_SSL_CA_PATH: 'certs/relative.crt' }, 'development')), ['DATABASE_SSL_CA_PATH'])
  })

  it('rejects unknown SSL modes, including require and prefer', () => {
    for (const DATABASE_SSL_MODE of ['require', 'prefer', 'allow', 'verify-ca', 'true', '']) {
      const error = failure({ ...CLOUD, DATABASE_SSL_MODE }, 'development')
      assert.ok(variables(error).includes('DATABASE_SSL_MODE'), DATABASE_SSL_MODE)
    }
  })

  it('accepts verify-full with a CA for the local test identity too', () => {
    const config = parseDatabaseEnv({ ...LOCAL_TEST, DATABASE_SSL_MODE: 'verify-full', DATABASE_SSL_CA_PATH: CA_PATH }, 'test')
    assert.deepEqual(config.ssl, { mode: 'verify-full', caPath: CA_PATH })
  })
})

describe('parseDatabaseEnv: values and ambient environment', () => {
  it('reports every missing required variable by name', () => {
    assert.deepEqual(variables(failure({}, 'test')), [
      'DATABASE_HOST',
      'DATABASE_NAME',
      'DATABASE_PASSWORD',
      'DATABASE_PORT',
      'DATABASE_SSL_MODE',
      'DATABASE_USER',
    ])
  })

  it('rejects invalid ports and names', () => {
    for (const DATABASE_PORT of ['0', '65536', 'abc', '54.32', '-5432']) {
      assert.ok(variables(failure({ ...LOCAL_TEST, DATABASE_PORT }, 'test')).includes('DATABASE_PORT'), DATABASE_PORT)
    }
    assert.ok(variables(failure({ ...LOCAL_TEST, DATABASE_NAME: 'Upliftra Test' }, 'test')).includes('DATABASE_NAME'))
    // Surrounding whitespace is trimmed for every non-password value.
    assert.equal(parseDatabaseEnv({ ...LOCAL_TEST, DATABASE_PORT: ' 5432 ' }, 'test').port, 5432)
  })

  it('preserves the password exactly, including spaces, quotes, hashes and unicode', () => {
    const password = '  p@ss "word" #1 \'x\' \\n ü 🔐  '
    assert.equal(parseDatabaseEnv({ ...LOCAL_TEST, DATABASE_PASSWORD: password }, 'test').password, password)
    assert.deepEqual(variables(failure({ ...LOCAL_TEST, DATABASE_PASSWORD: '' }, 'test')), ['DATABASE_PASSWORD'])
  })

  it('rejects ambient PostgreSQL, connection-string and TLS-override variables by name', () => {
    const ambient = {
      PGHOST: 'dummy-ambient-host',
      PGPASSWORD: 'dummy-ambient-password-333',
      PGSSLMODE: 'disable',
      PGOPTIONS: '-c search_path=dummy',
      DATABASE_URL: 'postgres://dummy:dummy-url-secret-444@dummy-host/db',
      NODE_TLS_REJECT_UNAUTHORIZED: '0',
    }
    assert.deepEqual(findAmbientDatabaseVariables(ambient), [
      'DATABASE_URL',
      'NODE_TLS_REJECT_UNAUTHORIZED',
      'PGHOST',
      'PGOPTIONS',
      'PGPASSWORD',
      'PGSSLMODE',
    ])
    const error = failure({ ...LOCAL_TEST, ...ambient }, 'test')
    assert.deepEqual(variables(error), ['DATABASE_URL', 'NODE_TLS_REJECT_UNAUTHORIZED', 'PGHOST', 'PGOPTIONS', 'PGPASSWORD', 'PGSSLMODE'])
    const text = error.message + JSON.stringify(error.issues)
    for (const value of ['dummy-ambient', 'dummy-url-secret-444', 'search_path']) assert.ok(!text.includes(value), value)
  })

  it('never echoes supplied values in validation errors', () => {
    const error = failure(
      {
        DATABASE_HOST: 'dummy-host-secret-555',
        DATABASE_PORT: 'dummy-port-secret-666',
        DATABASE_NAME: 'Dummy Name Secret 777',
        DATABASE_USER: 'dummy user secret 888',
        DATABASE_PASSWORD: 'dummy-password-secret-999',
        DATABASE_SSL_MODE: 'dummy-mode-secret-000',
      },
      'test',
    )
    const text = error.message + JSON.stringify(error.issues)
    for (const value of ['secret-555', 'secret-666', 'Secret 777', 'secret 888', 'secret-999', 'secret-000']) {
      assert.ok(!text.includes(value), `value leaked: ${value}`)
    }
  })
})

const GOOD_ROW: ServerIdentityRow = {
  database_name: 'upliftra_test',
  current_user_name: 'upliftra_test_user',
  session_user_name: 'upliftra_test_user',
  current_schema_name: 'upliftra',
  server_address: '127.0.0.1',
  server_port: 5432,
  schema_usage: true,
  schema_create: false,
  server_version: '18.6',
}

function guardFailure(fn: () => unknown): TestDatabaseGuardError {
  try {
    fn()
  } catch (error) {
    if (error instanceof TestDatabaseGuardError) return error
    throw error
  }
  assert.fail('expected TestDatabaseGuardError')
}

describe('test database guard: configuration', () => {
  it('accepts the local test configuration and rejects any other profile or identity', () => {
    assert.doesNotThrow(() => assertTestDatabaseConfig(testDatabaseConfig()))
    for (const [name, overrides] of [
      ['cloud profile', { profile: 'cloud' as const }],
      ['other host', { host: 'localhost' }],
      ['other port', { port: 6543 }],
      ['other database', { name: 'project' }],
      ['migration role', { user: 'upliftra_test_migrator' }],
    ] as const) {
      const error = guardFailure(() => assertTestDatabaseConfig(testDatabaseConfig(overrides)))
      assert.ok(error.failures.length >= 1, name)
    }
  })
})

describe('test database guard: server identity', () => {
  it('accepts the exact approved identity', () => {
    assert.doesNotThrow(() => verifyServerIdentity(GOOD_ROW))
  })

  const rejected: Array<[string, Partial<ServerIdentityRow>, RegExp]> = [
    ['public as current schema', { current_schema_name: 'public' }, /current_schema\(\) is not upliftra/],
    ['null current schema', { current_schema_name: null }, /current_schema\(\) is not upliftra/],
    ['an unrelated schema', { current_schema_name: 'dummy_other_schema' }, /current_schema\(\) is not upliftra/],
    ['another database', { database_name: 'project' }, /current_database\(\)/],
    ['another current user', { current_user_name: 'postgres' }, /current_user/],
    ['another session user', { session_user_name: 'upliftra_test_migrator' }, /session_user/],
    ['a non-loopback server address', { server_address: '10.0.0.5' }, /inet_server_addr\(\)/],
    ['a null server address', { server_address: null }, /inet_server_addr\(\)/],
    ['another server port', { server_port: 6543 }, /inet_server_port\(\)/],
    ['missing schema USAGE', { schema_usage: false }, /USAGE on schema upliftra is missing/],
    ['granted schema CREATE', { schema_create: true }, /CREATE on schema upliftra must not be granted/],
  ]
  for (const [name, overrides, pattern] of rejected) {
    it(`rejects ${name}`, () => {
      const error = guardFailure(() => verifyServerIdentity({ ...GOOD_ROW, ...overrides }))
      assert.match(error.message, pattern)
      assert.ok(!error.message.includes('dummy_other_schema') && !error.message.includes('10.0.0.5'), 'values must not be echoed')
    })
  }

  it('rejects a missing identity row', () => {
    assert.match(guardFailure(() => verifyServerIdentity(undefined)).message, /returned no row/)
  })

  it('runGuarded verifies identity before running the operation and skips it on failure', async () => {
    const executed: string[] = []
    const client = (row: Partial<ServerIdentityRow> | undefined) => ({
      async query(text: string) {
        executed.push(text)
        return { rows: row === undefined ? [] : [{ ...GOOD_ROW, ...row }] }
      },
    })
    let operationRuns = 0
    const operation = async () => {
      operationRuns += 1
      return 'ran'
    }

    assert.equal(await runGuarded(client({}), operation), 'ran')
    assert.equal(operationRuns, 1)
    assert.deepEqual(executed, [TEST_IDENTITY_QUERY])

    for (const bad of [{ current_schema_name: 'public' }, { current_user_name: 'postgres' }, { schema_create: true }, undefined]) {
      await assert.rejects(runGuarded(client(bad), operation), TestDatabaseGuardError)
    }
    assert.equal(operationRuns, 1, 'the operation must not run after any guard failure')
  })
})

describe('integration error sanitiser', () => {
  it('reduces driver errors to the step name and safe diagnostic fields', () => {
    const driverError = Object.assign(
      new Error('password authentication failed for user "dummy-int-user"; connection string postgres://dummy-int-user:dummy-int-pass@dummy-int-host:5432/db'),
      { code: '28P01', detail: 'dummy-int-detail', hint: 'dummy-int-hint', routine: 'auth_failed' },
    )
    const safe = sanitizeIntegrationError('connect', driverError)
    assert.equal(safe.name, 'IntegrationStepError')
    assert.match(safe.message, /^integration step 'connect' failed: kind=database code=28P01/)
    for (const text of [safe.message, String(safe.stack)]) {
      for (const value of ['dummy-int', 'postgres://', 'authentication failed', 'auth_failed']) {
        assert.ok(!text.includes(value), `sanitised error leaked ${value}`)
      }
    }
    assert.equal(sanitizeIntegrationError('x', { connectionString: 'postgres://dummy-obj-secret@h/d' }).message, "integration step 'x' failed: kind=nonError valueType=object")
  })

  it('passes guard and configuration errors through unchanged because they are already safe', () => {
    const guard = new TestDatabaseGuardError(['current_schema() is not upliftra'])
    assert.equal(sanitizeIntegrationError('identity', guard), guard)
    const config = new EnvValidationError([{ variable: 'DATABASE_PASSWORD', message: 'is required' }])
    assert.equal(sanitizeIntegrationError('load-config', config), config)
  })
})
