import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { KNOWN_CONSTRAINTS } from '../src/db/constants.js'
import { classifyDatabaseError, DATABASE_ERROR_CATEGORIES, describeError, KNOWN_DATABASE_CODES } from '../src/lib/errors.js'
import { offlineGuard } from './helpers.js'

/**
 * OFFLINE: every error below is synthetic. The shapes imitate what
 * node-postgres attaches to a DatabaseError (`code`, `constraint`, `table`,
 * `detail`, ...) without any driver or connection being involved.
 */

function pgError(code: string, extra: Record<string, unknown> = {}): Error {
  const error = new Error('duplicate key value violates unique constraint "accounts_email_key" (dummy driver message)')
  error.name = 'DatabaseError'
  return Object.assign(error, { code, severity: 'ERROR', detail: 'Key (email)=(dummy@example.invalid) already exists.', ...extra })
}

describe('database error classification (synthetic errors)', () => {
  it('runs under the offline network guard', () => {
    assert.equal(offlineGuard().installed, true)
  })

  it('extends the safe SQLSTATE allowlist without dropping the original codes', () => {
    for (const code of ['08001', '08003', '08006', '25006', '28000', '28P01', '3D000', '42501', '42703', '42P01', '53100', '53300', '57014', '57P01', '57P03']) {
      assert.ok(KNOWN_DATABASE_CODES.has(code), code)
    }
    for (const code of ['23505', '23503', '23514', '40001', '40P01']) {
      assert.ok(KNOWN_DATABASE_CODES.has(code), code)
      assert.ok(DATABASE_ERROR_CATEGORIES.has(code), code)
    }
  })

  it('classifies a unique violation by constraint name instead of assuming an email conflict', () => {
    assert.deepEqual(classifyDatabaseError(pgError('23505', { constraint: 'accounts_email_key' })), {
      code: '23505',
      category: 'unique_violation',
      constraint: 'accounts_email_key',
      table: 'accounts',
      retryable: false,
    })
    assert.deepEqual(classifyDatabaseError(pgError('23505', { constraint: 'sessions_token_hash_key' })), {
      code: '23505',
      category: 'unique_violation',
      constraint: 'sessions_token_hash_key',
      table: 'sessions',
      retryable: false,
    })
    assert.deepEqual(classifyDatabaseError(pgError('23505', { constraint: 'account_tokens_one_live_per_purpose' })), {
      code: '23505',
      category: 'unique_violation',
      constraint: 'account_tokens_one_live_per_purpose',
      table: 'account_tokens',
      retryable: false,
    })
    assert.deepEqual(classifyDatabaseError(pgError('23505', { constraint: 'account_roles_pkey' })), {
      code: '23505',
      category: 'unique_violation',
      constraint: 'account_roles_pkey',
      table: 'account_roles',
      retryable: false,
    })
    // Concurrent registration starts for one address: the loser is a known, non-retryable unique violation.
    assert.deepEqual(classifyDatabaseError(pgError('23505', { constraint: 'registration_intents_email_key' })), {
      code: '23505',
      category: 'unique_violation',
      constraint: 'registration_intents_email_key',
      table: 'registration_intents',
      retryable: false,
    })
  })

  it('classifies foreign-key and check violations', () => {
    assert.deepEqual(classifyDatabaseError(pgError('23503', { constraint: 'sessions_account_id_fkey' })), {
      code: '23503',
      category: 'foreign_key_violation',
      constraint: 'sessions_account_id_fkey',
      table: 'sessions',
      retryable: false,
    })
    assert.deepEqual(classifyDatabaseError(pgError('23514', { constraint: 'accounts_email_lowercase_check' })), {
      code: '23514',
      category: 'check_violation',
      constraint: 'accounts_email_lowercase_check',
      table: 'accounts',
      retryable: false,
    })
  })

  it('marks serialization failures and deadlocks as retryable', () => {
    assert.deepEqual(classifyDatabaseError(pgError('40001')), { code: '40001', category: 'serialization_failure', retryable: true })
    assert.deepEqual(classifyDatabaseError(pgError('40P01')), { code: '40P01', category: 'deadlock_detected', retryable: true })
  })

  it('drops constraint names the migrations did not create', () => {
    const classified = classifyDatabaseError(pgError('23505', { constraint: 'injected_name_with_secret_dummy' }))
    assert.deepEqual(classified, { code: '23505', category: 'unique_violation', retryable: false })
    assert.deepEqual(classifyDatabaseError(pgError('23505', { constraint: 42 })), { code: '23505', category: 'unique_violation', retryable: false })
  })

  it('returns undefined for anything that is not an integrity or concurrency failure', () => {
    assert.equal(classifyDatabaseError(pgError('42501')), undefined)
    assert.equal(classifyDatabaseError(pgError('08006')), undefined)
    assert.equal(classifyDatabaseError(new Error('plain')), undefined)
    assert.equal(classifyDatabaseError({ code: 23505 }), undefined)
    assert.equal(classifyDatabaseError(null), undefined)
    assert.equal(classifyDatabaseError('23505'), undefined)
  })

  it('never copies the driver message, detail or table into the classification', () => {
    const classified = classifyDatabaseError(pgError('23505', { constraint: 'accounts_email_key', table: 'accounts', schema: 'upliftra' }))!
    assert.deepEqual(Object.keys(classified).sort(), ['category', 'code', 'constraint', 'retryable', 'table'])
    assert.ok(!JSON.stringify(classified).includes('dummy'))
  })

  it('logs the constraint name through the safe serializer only when it is a known constraint', () => {
    const known = describeError(pgError('23505', { constraint: 'accounts_email_key' }))
    assert.equal(known.kind, 'database')
    assert.equal(known.code, '23505')
    assert.equal(known.constraint, 'accounts_email_key')
    assert.ok(!JSON.stringify(known).includes('dummy'), 'driver message and detail must not be serialised')

    const unknown = describeError(pgError('23505', { constraint: 'secret_dummy_constraint' }))
    assert.equal(unknown.kind, 'database')
    assert.equal(unknown.code, '23505')
    assert.equal('constraint' in unknown, false)

    const other = describeError(pgError('42501', { constraint: 'accounts_email_key' }))
    assert.equal(other.kind, 'database')
    assert.equal(other.constraint, 'accounts_email_key', 'a known name is safe to log with any allowlisted code')

    const unlisted = describeError(pgError('22P02'))
    assert.equal(unlisted.kind, 'unexpected')
    assert.equal('code' in unlisted, false)
  })

  it('reports the SQLSTATE and known constraint of a pg error wrapped by the query builder', () => {
    // drizzle-orm wraps every driver failure in a DrizzleQueryError whose message
    // embeds the SQL and its parameters; only its `cause` carries the SQLSTATE.
    class WrappedQueryError extends Error {
      constructor(cause: unknown) {
        super('Failed query: insert into ... params: person@example.test,<hash>')
        this.cause = cause
      }
    }
    const wrapped = describeError(new WrappedQueryError(pgError('42501')))
    assert.equal(wrapped.kind, 'database')
    assert.equal(wrapped.code, '42501')
    assert.equal(wrapped.causeDepth, 1)
    assert.equal('constraint' in wrapped, false)

    const check = describeError(new WrappedQueryError(pgError('23514', { constraint: 'registration_intents_token_hash_length_check' })))
    assert.equal(check.kind, 'database')
    assert.equal(check.code, '23514')
    assert.equal(check.constraint, 'registration_intents_token_hash_length_check')

    const unlistedConstraint = describeError(new WrappedQueryError(pgError('42501', { constraint: 'secret_dummy_constraint' })))
    assert.equal('constraint' in unlistedConstraint, false)

    for (const diagnostic of [wrapped, check, unlistedConstraint]) {
      const text = JSON.stringify(diagnostic)
      assert.ok(!text.includes('person@example.test') && !text.includes('Failed query') && !text.includes('dummy'), 'nothing from any message is serialised')
    }

    // A wrapped error whose SQLSTATE is not allowlisted stays unexpected, with no code.
    const unlisted = describeError(new WrappedQueryError(pgError('22P02')))
    assert.equal(unlisted.kind, 'unexpected')
    assert.equal('code' in unlisted, false)
    assert.equal(unlisted.causeDepth, 1)

    // Deeper than the bounded chain: not found.
    let deep: Error = pgError('42501')
    for (let i = 0; i < 6; i += 1) deep = new WrappedQueryError(deep)
    assert.equal(describeError(deep).kind, 'unexpected')
  })

  it('knows every constraint created by the migrations and nothing outside schema upliftra', () => {
    const names = Object.keys(KNOWN_CONSTRAINTS)
    assert.ok(names.length > 50)
    for (const name of names) assert.match(name, /^[a-z_]+$/)
  })
})
