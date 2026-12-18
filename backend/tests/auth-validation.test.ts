import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { generateToken } from '../src/auth/tokens.js'
import {
  loginBodySchema,
  parseBody,
  registerCompleteBodySchema,
  registerStartBodySchema,
  resetPasswordBodySchema,
  VALIDATION_FAILED_CODE,
} from '../src/auth/validation.js'
import { LEGAL_FIELD_RULES } from '../src/legal/validation.js'
import { isAppError, type ErrorDetail } from '../src/lib/errors.js'
import { legalDeclarations } from './helpers.js'

function failure(fn: () => unknown): { code: string; details: readonly ErrorDetail[] } {
  try {
    fn()
  } catch (error) {
    assert.ok(isAppError(error))
    assert.equal(error.statusCode, 400)
    return { code: error.code, details: error.details ?? [] }
  }
  assert.fail('expected a validation error')
}

describe('auth request validation', () => {
  it('canonicalises the e-mail address', () => {
    const body = parseBody(registerStartBodySchema, { email: '  Anita.Khan@Example.TEST ' })
    assert.deepEqual(body, { email: 'anita.khan@example.test' })
  })

  it('rejects malformed addresses with a fixed message that never echoes input', () => {
    for (const email of ['no-at-sign', 'a@b', 'x@y@z.test', 'üser@example.test', 'a@b.c', ' spa ce@example.test', 'a'.repeat(250) + '@x.test']) {
      const { code, details } = failure(() => parseBody(registerStartBodySchema, { email }))
      assert.equal(code, VALIDATION_FAILED_CODE)
      assert.deepEqual(details, [{ path: 'email', message: 'must be a valid e-mail address' }])
      assert.ok(!JSON.stringify(details).includes(email.trim()))
    }
  })

  it('rejects non-object bodies and unknown fields', () => {
    assert.deepEqual(failure(() => parseBody(registerStartBodySchema, 'text')).details, [{ path: 'body', message: 'must be a JSON object' }])
    assert.deepEqual(failure(() => parseBody(registerStartBodySchema, [1])).details, [{ path: 'body', message: 'must be a JSON object' }])
    assert.deepEqual(failure(() => parseBody(registerStartBodySchema, null)).details, [{ path: 'body', message: 'must be a JSON object' }])
    const { details } = failure(() => parseBody(registerStartBodySchema, { email: 'a@example.test', extra: 1 }))
    assert.deepEqual(details, [{ path: 'body', message: 'contains unknown fields' }])
  })

  it('validates the completion body: token shape, display name, category, acceptance', () => {
    const token = generateToken().raw
    const ok = parseBody(registerCompleteBodySchema, {
      token,
      displayName: '  Anita   Khan ',
      category: 'mentor',
      password: 'a perfectly fine passphrase',
      legal: legalDeclarations(),
    })
    assert.deepEqual(ok, { token, displayName: 'Anita Khan', category: 'mentor', password: 'a perfectly fine passphrase', legal: legalDeclarations() })

    const { details } = failure(() =>
      parseBody(registerCompleteBodySchema, {
        token: 'short',
        displayName: '',
        category: 'admin',
        password: '',
        legal: { terms: { version: '1.0', accepted: false }, privacy: { version: 'has space', accepted: true } },
      }),
    )
    assert.deepEqual(
      details.map((d) => d.path).sort(),
      ['category', 'displayName', 'legal.adult_eligibility', 'legal.privacy.version', 'legal.terms.accepted', 'password', 'token'],
    )
    for (const detail of details) assert.ok(!detail.message.includes('admin') && !detail.message.includes('short') && !detail.message.includes('has space'))
    assert.equal(details.find((d) => d.path === 'legal.terms.accepted')?.message, 'must be true to accept this document')
    assert.equal(details.find((d) => d.path === 'legal.adult_eligibility')?.message, 'must declare the version of the adult eligibility requirement shown and accepted: true')
  })

  it('requires every legal declaration explicitly and refuses a bare flag, a missing object or extra fields', () => {
    const base = { token: generateToken().raw, displayName: 'Anita Khan', category: 'student', password: 'a perfectly fine passphrase' }
    assert.deepEqual(failure(() => parseBody(registerCompleteBodySchema, base)).details, [{ path: 'legal', message: LEGAL_FIELD_RULES['legal'] }])
    assert.deepEqual(
      failure(() => parseBody(registerCompleteBodySchema, { ...base, acceptLegal: true })).details.map((d) => d.path).sort(),
      ['body', 'legal'],
    )
    assert.deepEqual(failure(() => parseBody(registerCompleteBodySchema, { ...base, legal: { ...legalDeclarations(), extra: true } })).details, [
      { path: 'legal', message: 'contains unknown fields' },
    ])
    assert.deepEqual(
      failure(() => parseBody(registerCompleteBodySchema, { ...base, legal: { ...legalDeclarations(), terms: { version: '1.0' } } })).details,
      [{ path: 'legal.terms.accepted', message: 'must be true to accept this document' }],
    )
    assert.deepEqual(
      failure(() => parseBody(registerCompleteBodySchema, { ...base, legal: { ...legalDeclarations(), terms: { version: '1.0', accepted: 'yes' } } })).details,
      [{ path: 'legal.terms.accepted', message: 'must be true to accept this document' }],
    )
    const stale = parseBody(registerCompleteBodySchema, { ...base, legal: { ...legalDeclarations(), terms: { version: '0.9', accepted: true } } })
    assert.equal(stale.legal.terms.version, '0.9', 'the schema accepts any well-formed version; currency is the policy\u2019s decision')
  })

  it('rejects display names with control characters and over-long names', () => {
    const base = { token: generateToken().raw, category: 'student', password: 'a perfectly fine passphrase', legal: legalDeclarations() }
    assert.equal(failure(() => parseBody(registerCompleteBodySchema, { ...base, displayName: 'bad\u0007name' })).details[0]?.path, 'displayName')
    assert.equal(failure(() => parseBody(registerCompleteBodySchema, { ...base, displayName: 'x'.repeat(121) })).details[0]?.path, 'displayName')
    assert.equal(parseBody(registerCompleteBodySchema, { ...base, displayName: 'x'.repeat(120) }).displayName.length, 120)
  })

  it('defaults rememberMe to false and requires a boolean', () => {
    assert.equal(parseBody(loginBodySchema, { email: 'a@example.test', password: 'whatever is typed' }).rememberMe, false)
    assert.equal(parseBody(loginBodySchema, { email: 'a@example.test', password: 'whatever is typed', rememberMe: true }).rememberMe, true)
    assert.equal(failure(() => parseBody(loginBodySchema, { email: 'a@example.test', password: 'x', rememberMe: 'yes' })).details[0]?.path, 'rememberMe')
  })

  it('caps the raw password length before any normalisation and rejects empty ones', () => {
    assert.equal(failure(() => parseBody(loginBodySchema, { email: 'a@example.test', password: '' })).details[0]?.path, 'password')
    assert.equal(failure(() => parseBody(resetPasswordBodySchema, { token: generateToken().raw, password: 'x'.repeat(1025) })).details[0]?.path, 'password')
  })
})
