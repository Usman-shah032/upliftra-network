import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  checkCategory,
  checkDisplayName,
  checkEmail,
  checkLoginPassword,
  checkNewPassword,
  checkPasswordConfirmation,
  PASSWORD_LIMITS,
} from '../src/lib/auth/validation.ts'

describe('client validation mirrors the backend rules', () => {
  it('canonicalises the email address the way the backend stores it', () => {
    assert.deepEqual(checkEmail('  Person@Example.TEST '), { ok: true, value: 'person@example.test' })
  })

  it('refuses empty, too short, non-ASCII and shapeless addresses', () => {
    assert.equal(checkEmail('').ok, false)
    assert.equal(checkEmail('a@b.c').ok, false, 'below the 6-character minimum')
    assert.equal(checkEmail('pérson@example.test').ok, false)
    assert.equal(checkEmail('person@example').ok, false)
    assert.equal(checkEmail('person example@test.io').ok, false)
    assert.equal(checkEmail(`${'a'.repeat(250)}@b.test`).ok, false)
  })

  it('normalises and collapses the display name', () => {
    assert.deepEqual(checkDisplayName('  Test \t  Useŕ '), { ok: true, value: 'Test Useŕ' })
    assert.equal(checkDisplayName('   ').ok, false)
    assert.equal(checkDisplayName('a'.repeat(121)).ok, false)
    assert.equal(checkDisplayName('Test\u0007User').ok, false)
  })

  it('accepts only the four account categories', () => {
    for (const category of ['student', 'professional', 'mentor', 'recruiter']) {
      assert.equal(checkCategory(category).ok, true, category)
    }
    for (const value of ['', 'admin', 'moderator', 'Student']) {
      assert.equal(checkCategory(value).ok, false, value)
    }
  })

  it('applies the password length rules in code points and bytes', () => {
    assert.equal(checkNewPassword('').ok, false)
    assert.equal(checkNewPassword('a'.repeat(PASSWORD_LIMITS.minCodePoints - 1)).ok, false)
    assert.equal(checkNewPassword('a'.repeat(PASSWORD_LIMITS.minCodePoints)).ok, true)
    assert.equal(checkNewPassword('a'.repeat(PASSWORD_LIMITS.maxCodePoints)).ok, true)
    assert.equal(checkNewPassword('a'.repeat(PASSWORD_LIMITS.maxCodePoints + 1)).ok, false)
    // 128 four-byte code points are exactly the 512-byte limit, so they pass.
    assert.equal(checkNewPassword('😀'.repeat(PASSWORD_LIMITS.maxCodePoints)).ok, true)
    assert.equal(checkNewPassword('😀'.repeat(PASSWORD_LIMITS.maxCodePoints + 1)).ok, false)
    assert.equal(checkNewPassword('fifteen chars\u0000!!').ok, false)
    assert.equal(checkNewPassword('correct horse battery staple').ok, true)
  })

  it('returns the raw password so the backend hashes exactly what was typed', () => {
    const raw = 'é' + 'x'.repeat(20)
    const result = checkNewPassword(raw)
    assert.ok(result.ok)
    assert.equal(result.value, raw)
  })

  it('checks the confirmation and the sign-in password presence', () => {
    assert.equal(checkPasswordConfirmation('abc', 'abc').ok, true)
    assert.equal(checkPasswordConfirmation('abc', 'abd').ok, false)
    assert.equal(checkLoginPassword('').ok, false)
    assert.equal(checkLoginPassword('x').ok, true)
  })
})
