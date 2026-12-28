import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { describe, it } from 'node:test'
import { AUTH_ENV_VARIABLES, cookieSecureFor, parseAuthEnv } from '../src/auth/config.js'
import { DEFAULT_DRAFT_LEGAL_VERSION } from '../src/auth/policy.js'
import { EnvValidationError } from '../src/config/env.js'
import { BACKEND_ROOT, forbiddenOutboxRoots, isAllowedOutboxDirectory, parseEmailEnv, REPOSITORY_ROOT } from '../src/email/config.js'

function issues(fn: () => unknown): string[] {
  try {
    fn()
  } catch (error) {
    assert.ok(error instanceof EnvValidationError)
    return error.issues.map((issue) => issue.variable)
  }
  assert.fail('expected EnvValidationError')
}

describe('parseAuthEnv', () => {
  it('defaults all three legal versions to the draft identifier outside production', () => {
    const config = parseAuthEnv({}, 'development', 'http://localhost:5173')
    assert.deepEqual(config, {
      legal: { termsVersion: DEFAULT_DRAFT_LEGAL_VERSION, privacyVersion: DEFAULT_DRAFT_LEGAL_VERSION, adultEligibilityVersion: DEFAULT_DRAFT_LEGAL_VERSION },
      cookieSecure: false,
      registrationOpen: true,
      registrationCategories: ['student', 'professional', 'mentor', 'recruiter'],
    })
    assert.equal(DEFAULT_DRAFT_LEGAL_VERSION, '2026-12-draft')
    assert.deepEqual(AUTH_ENV_VARIABLES, ['LEGAL_TERMS_VERSION', 'LEGAL_PRIVACY_VERSION', 'LEGAL_ADULT_ELIGIBILITY_VERSION', 'REGISTRATION_OPEN', 'REGISTRATION_CATEGORIES'])
  })

  it('accepts explicit versions matching the storage pattern and rejects others', () => {
    const config = parseAuthEnv(
      { LEGAL_TERMS_VERSION: '2027-01', LEGAL_PRIVACY_VERSION: 'v2.1_final', LEGAL_ADULT_ELIGIBILITY_VERSION: '1.0' },
      'development',
      'http://localhost:5173',
    )
    assert.deepEqual(config.legal, { termsVersion: '2027-01', privacyVersion: 'v2.1_final', adultEligibilityVersion: '1.0' })
    assert.deepEqual(issues(() => parseAuthEnv({ LEGAL_TERMS_VERSION: '-bad' }, 'test', 'http://localhost:5173')), ['LEGAL_TERMS_VERSION'])
    assert.deepEqual(issues(() => parseAuthEnv({ LEGAL_PRIVACY_VERSION: 'x'.repeat(65) }, 'test', 'http://localhost:5173')), ['LEGAL_PRIVACY_VERSION'])
    assert.deepEqual(issues(() => parseAuthEnv({ LEGAL_PRIVACY_VERSION: 'has space' }, 'test', 'http://localhost:5173')), ['LEGAL_PRIVACY_VERSION'])
    assert.deepEqual(issues(() => parseAuthEnv({ LEGAL_ADULT_ELIGIBILITY_VERSION: '.1' }, 'test', 'http://localhost:5173')), ['LEGAL_ADULT_ELIGIBILITY_VERSION'])
  })

  it('requires finalised versions of all three in production, the adult eligibility declaration included', () => {
    assert.deepEqual(issues(() => parseAuthEnv({}, 'production', 'https://app.example.test')), [
      'LEGAL_TERMS_VERSION',
      'LEGAL_PRIVACY_VERSION',
      'LEGAL_ADULT_ELIGIBILITY_VERSION',
    ])
    assert.deepEqual(
      issues(() => parseAuthEnv({ LEGAL_TERMS_VERSION: '2026-12-draft', LEGAL_PRIVACY_VERSION: 'DRAFT-2', LEGAL_ADULT_ELIGIBILITY_VERSION: '1.0' }, 'production', 'https://app.example.test')),
      ['LEGAL_TERMS_VERSION', 'LEGAL_PRIVACY_VERSION'],
    )
    assert.deepEqual(
      issues(() => parseAuthEnv({ LEGAL_TERMS_VERSION: '1.0', LEGAL_PRIVACY_VERSION: '1.0' }, 'production', 'https://app.example.test')),
      ['LEGAL_ADULT_ELIGIBILITY_VERSION'],
      'two finalised documents never stand in for the third',
    )
    const config = parseAuthEnv({ LEGAL_TERMS_VERSION: '1.0', LEGAL_PRIVACY_VERSION: '1.0', LEGAL_ADULT_ELIGIBILITY_VERSION: '1.0' }, 'production', 'https://app.example.test')
    assert.deepEqual(config, {
      legal: { termsVersion: '1.0', privacyVersion: '1.0', adultEligibilityVersion: '1.0' },
      cookieSecure: true,
      registrationOpen: false,
      registrationCategories: ['student', 'professional', 'mentor', 'recruiter'],
    })
  })

  it('keeps registration closed in production unless REGISTRATION_OPEN is exactly true, and open by default elsewhere', () => {
    const finalised = { LEGAL_TERMS_VERSION: '1.0', LEGAL_PRIVACY_VERSION: '1.0', LEGAL_ADULT_ELIGIBILITY_VERSION: '1.0' }
    assert.equal(parseAuthEnv(finalised, 'production', 'https://app.example.test').registrationOpen, false, 'closed by default in production')
    assert.equal(parseAuthEnv({ ...finalised, REGISTRATION_OPEN: 'true' }, 'production', 'https://app.example.test').registrationOpen, true)
    assert.equal(parseAuthEnv({ ...finalised, REGISTRATION_OPEN: 'false' }, 'production', 'https://app.example.test').registrationOpen, false)
    assert.equal(parseAuthEnv({}, 'development', 'http://localhost:5173').registrationOpen, true)
    assert.equal(parseAuthEnv({ REGISTRATION_OPEN: 'false' }, 'development', 'http://localhost:5173').registrationOpen, false)
    assert.deepEqual(issues(() => parseAuthEnv({ REGISTRATION_OPEN: 'yes' }, 'development', 'http://localhost:5173')), ['REGISTRATION_OPEN'])
    assert.deepEqual(issues(() => parseAuthEnv({ ...finalised, REGISTRATION_OPEN: 'TRUE' }, 'production', 'https://app.example.test')), ['REGISTRATION_OPEN'], 'only the exact lower-case words')
  })

  it('restricts the registration categories to the configured subset, in the canonical order, and refuses unknown, repeated or empty lists', () => {
    const finalised = { LEGAL_TERMS_VERSION: '1.0', LEGAL_PRIVACY_VERSION: '1.0', LEGAL_ADULT_ELIGIBILITY_VERSION: '1.0' }
    const categories = (source: Record<string, string>, env: 'production' | 'development' = 'development') =>
      parseAuthEnv(env === 'production' ? { ...finalised, ...source } : source, env, env === 'production' ? 'https://app.example.test' : 'http://localhost:5173').registrationCategories
    assert.deepEqual(categories({}), ['student', 'professional', 'mentor', 'recruiter'], 'unset means every category')
    assert.deepEqual(categories({ REGISTRATION_CATEGORIES: 'student' }, 'production'), ['student'], 'the student-first launch value')
    assert.deepEqual(categories({ REGISTRATION_CATEGORIES: ' professional , student ' }), ['student', 'professional'], 'canonical order, whitespace ignored')
    assert.deepEqual(categories({ REGISTRATION_CATEGORIES: 'student,professional,mentor,recruiter' }), ['student', 'professional', 'mentor', 'recruiter'])
    for (const bad of ['', ' ', 'students', 'Student', 'student,student', 'student,,professional', 'student;professional', 'all']) {
      const source = bad.trim() === '' ? { REGISTRATION_CATEGORIES: bad } : { REGISTRATION_CATEGORIES: bad }
      if (bad.trim() === '') {
        assert.deepEqual(categories(source), ['student', 'professional', 'mentor', 'recruiter'], 'blank is unset')
        continue
      }
      assert.deepEqual(issues(() => parseAuthEnv(source, 'development', 'http://localhost:5173')), ['REGISTRATION_CATEGORIES'], JSON.stringify(bad))
    }
    try {
      parseAuthEnv({ REGISTRATION_CATEGORIES: 'secret value!' }, 'test', 'http://localhost:5173')
    } catch (error) {
      assert.ok(error instanceof EnvValidationError)
      assert.ok(!error.message.includes('secret value'), 'the supplied value is never echoed')
    }
  })

  it('omits Secure only for a loopback http origin outside production', () => {
    assert.equal(cookieSecureFor('https://app.example.test', 'production'), true)
    assert.equal(cookieSecureFor('https://localhost:5173', 'development'), true)
    assert.equal(cookieSecureFor('http://localhost:5173', 'development'), false)
    assert.equal(cookieSecureFor('http://127.0.0.1:5173', 'test'), false)
    assert.equal(cookieSecureFor('http://[::1]:5173', 'test'), false)
    assert.equal(cookieSecureFor('http://localhost:5173', 'production'), undefined)
    assert.equal(cookieSecureFor('http://app.example.test', 'development'), undefined)
    assert.equal(cookieSecureFor('http://localhost.evil.test:5173', 'development'), undefined)
    assert.deepEqual(issues(() => parseAuthEnv({}, 'development', 'http://app.example.test')), ['APP_ORIGIN'])
  })

  it('never includes a supplied value in the error message', () => {
    try {
      parseAuthEnv({ LEGAL_TERMS_VERSION: 'secret value!' }, 'test', 'http://localhost:5173')
    } catch (error) {
      assert.ok(error instanceof EnvValidationError)
      assert.ok(!error.message.includes('secret value'))
      return
    }
    assert.fail('expected an error')
  })
})

describe('parseEmailEnv', () => {
  const outbox = resolve(BACKEND_ROOT, '.outbox')
  const apiKey = 're_synthetic_0000_aaaaaaaaaaaaaaaaaaaaaaaa'

  it('requires an explicit provider and refuses the file outbox in production', () => {
    assert.deepEqual(issues(() => parseEmailEnv({}, 'development')), ['EMAIL_PROVIDER'])
    assert.deepEqual(issues(() => parseEmailEnv({}, 'production')), ['EMAIL_PROVIDER'])
    assert.deepEqual(issues(() => parseEmailEnv({ EMAIL_PROVIDER: 'smtp' }, 'development')), ['EMAIL_PROVIDER'])
    assert.deepEqual(issues(() => parseEmailEnv({ EMAIL_PROVIDER: 'file', EMAIL_FROM: 'no-reply@example.test', EMAIL_OUTBOX_DIR: outbox }, 'production')), ['EMAIL_PROVIDER'])
  })

  it('accepts resend with a bare sender and a key-shaped RESEND_API_KEY, in every environment', () => {
    const expected = { provider: 'resend', from: 'no-reply@mail.example.test', apiKey }
    assert.deepEqual(parseEmailEnv({ EMAIL_PROVIDER: 'resend', EMAIL_FROM: 'no-reply@mail.example.test', RESEND_API_KEY: apiKey }, 'production'), expected)
    assert.deepEqual(parseEmailEnv({ EMAIL_PROVIDER: 'resend', EMAIL_FROM: 'no-reply@mail.example.test', RESEND_API_KEY: ` ${apiKey} ` }, 'development'), expected)
    assert.deepEqual(issues(() => parseEmailEnv({ EMAIL_PROVIDER: 'resend', EMAIL_FROM: 'no-reply@mail.example.test' }, 'development')), ['RESEND_API_KEY'])
    assert.deepEqual(issues(() => parseEmailEnv({ EMAIL_PROVIDER: 'resend', RESEND_API_KEY: apiKey }, 'production')), ['EMAIL_FROM'])
    for (const bad of ['secret value!', 're_short', 'sk_live_000000000000000000', `${apiKey} extra`, 're_' + 'x'.repeat(251)]) {
      assert.deepEqual(issues(() => parseEmailEnv({ EMAIL_PROVIDER: 'resend', EMAIL_FROM: 'no-reply@mail.example.test', RESEND_API_KEY: bad }, 'test')), ['RESEND_API_KEY'])
    }
    assert.deepEqual(
      issues(() => parseEmailEnv({ EMAIL_PROVIDER: 'resend', EMAIL_FROM: 'Upliftra Network <no-reply@mail.example.test>', RESEND_API_KEY: apiKey }, 'test')),
      ['EMAIL_FROM'],
      'the display name is added by the provider, never configured',
    )
  })

  it('never includes the API key or the sender in a validation message', () => {
    for (const source of [
      { EMAIL_PROVIDER: 'resend', EMAIL_FROM: 'bad sender', RESEND_API_KEY: 're_leaky_value_0000000000000000' },
      { EMAIL_PROVIDER: 'resend', EMAIL_FROM: 'no-reply@mail.example.test', RESEND_API_KEY: 're_leaky!value' },
    ]) {
      try {
        parseEmailEnv(source, 'production')
      } catch (error) {
        assert.ok(error instanceof EnvValidationError)
        assert.ok(!error.message.includes('leaky') && !error.message.includes('bad sender'))
        continue
      }
      assert.fail('expected an error')
    }
  })

  it('accepts the file outbox with a bare address and an allowed absolute directory', () => {
    const config = parseEmailEnv({ EMAIL_PROVIDER: 'file', EMAIL_FROM: 'no-reply@example.test', EMAIL_OUTBOX_DIR: outbox }, 'development')
    assert.deepEqual(config, { provider: 'file', from: 'no-reply@example.test', directory: outbox })
  })

  it('rejects display-name senders, relative or served directories', () => {
    assert.deepEqual(
      issues(() => parseEmailEnv({ EMAIL_PROVIDER: 'file', EMAIL_FROM: 'Upliftra <no-reply@example.test>', EMAIL_OUTBOX_DIR: outbox }, 'development')),
      ['EMAIL_FROM'],
    )
    assert.deepEqual(issues(() => parseEmailEnv({ EMAIL_PROVIDER: 'file', EMAIL_FROM: 'no-reply@example.test', EMAIL_OUTBOX_DIR: '.outbox' }, 'development')), ['EMAIL_OUTBOX_DIR'])
    assert.deepEqual(issues(() => parseEmailEnv({ EMAIL_PROVIDER: 'file' }, 'test')), ['EMAIL_FROM', 'EMAIL_OUTBOX_DIR'])
    for (const root of forbiddenOutboxRoots()) {
      assert.equal(isAllowedOutboxDirectory(root), false, root)
      assert.equal(isAllowedOutboxDirectory(resolve(root, 'mail')), false, root)
    }
    assert.equal(isAllowedOutboxDirectory(resolve(REPOSITORY_ROOT, 'frontend', 'public', 'mail')), false)
    assert.equal(isAllowedOutboxDirectory(resolve(BACKEND_ROOT, 'dist-mail')), true, 'a sibling that merely shares a prefix is fine')
    assert.equal(isAllowedOutboxDirectory(resolve(BACKEND_ROOT, 'src', '..outbox')), false, 'a name beginning with two dots is still inside')
    assert.equal(isAllowedOutboxDirectory(resolve(BACKEND_ROOT, 'src', '..', '.outbox')), true, 'a real parent step leaves the root')
    assert.equal(isAllowedOutboxDirectory(outbox), true)
  })
})
