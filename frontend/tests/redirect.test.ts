import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { DEFAULT_AFTER_LOGIN, isSafeInternalPath, loginPathFor, safeRedirectPath } from '../src/lib/auth/redirect.ts'

describe('redirect safety', () => {
  it('accepts ordinary site paths with queries and fragments', () => {
    for (const path of ['/', '/portal', '/opportunities?type=internship', '/events#upcoming', '/mentors/123']) {
      assert.equal(isSafeInternalPath(path), true, path)
      assert.equal(safeRedirectPath(path), path)
    }
  })

  it('refuses absolute, protocol-relative, backslash and scheme-like values', () => {
    for (const value of [
      'https://evil.test/',
      '//evil.test',
      '/\\evil.test',
      '\\\\evil.test',
      'javascript:alert(1)',
      '/javascript:alert(1)',
      '/http://evil.test',
      'portal',
      '',
      ' /portal',
      '/portal\n',
      '/por\u0000tal',
      `/${'a'.repeat(3000)}`,
    ]) {
      assert.equal(isSafeInternalPath(value), false, JSON.stringify(value))
      assert.equal(safeRedirectPath(value), DEFAULT_AFTER_LOGIN, JSON.stringify(value))
    }
  })

  it('falls back for missing values and for paths that re-enter the sign-in flow', () => {
    assert.equal(safeRedirectPath(null), DEFAULT_AFTER_LOGIN)
    assert.equal(safeRedirectPath(undefined), DEFAULT_AFTER_LOGIN)
    for (const value of ['/login', '/login?next=/portal', '/register', '/verify-email#t=x', '/forgot-password', '/reset-password/']) {
      assert.equal(safeRedirectPath(value), DEFAULT_AFTER_LOGIN, value)
    }
    assert.equal(safeRedirectPath('/loginx'), '/loginx', 'only the exact segment is excluded')
  })

  it('builds the sign-in URL with an encoded return path, or none for unsafe input', () => {
    assert.equal(loginPathFor('/portal'), '/login?next=%2Fportal')
    assert.equal(loginPathFor('/events?when=soon&x=1'), '/login?next=%2Fevents%3Fwhen%3Dsoon%26x%3D1')
    assert.equal(loginPathFor('//evil.test'), '/login')
    assert.equal(loginPathFor('/login'), '/login')
  })
})
