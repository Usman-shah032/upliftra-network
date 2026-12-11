import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { clearFragment, isCanonicalToken, readFragmentToken, TOKEN_LENGTH } from '../src/lib/auth/fragmentToken.ts'

// 32 random bytes encode to 43 base64url characters whose last one has two
// zero low bits; 'Q' (value 16, 010000) is such a character.
const token = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNO_Q'

describe('fragment token: shape', () => {
  it('accepts a canonical 43-character base64url token', () => {
    assert.equal(token.length, TOKEN_LENGTH)
    assert.equal(isCanonicalToken(token), true)
  })

  it('rejects wrong lengths, padding, non-base64url characters and a non-canonical last character', () => {
    assert.equal(isCanonicalToken(token.slice(1)), false)
    assert.equal(isCanonicalToken(`${token}A`), false)
    assert.equal(isCanonicalToken(`${token.slice(0, 42)}=`), false)
    assert.equal(isCanonicalToken(`${token.slice(0, 42)}+`), false)
    assert.equal(isCanonicalToken(`${token.slice(0, 42)}B`), false, 'B (000001) has non-zero low bits')
    assert.equal(isCanonicalToken(''), false)
  })
})

describe('fragment token: reading the URL fragment', () => {
  it('reads #t=<token>', () => {
    assert.deepEqual(readFragmentToken(`#t=${token}`), { kind: 'ok', token })
    assert.deepEqual(readFragmentToken(`t=${token}`), { kind: 'ok', token })
  })

  it('tolerates extra fragment parameters a mail client may append', () => {
    assert.deepEqual(readFragmentToken(`#t=${token}&utm=x`), { kind: 'ok', token })
    assert.deepEqual(readFragmentToken(`#utm=x&t=${token}`), { kind: 'ok', token })
  })

  it('reports a missing token for an empty fragment or an empty t', () => {
    assert.deepEqual(readFragmentToken(''), { kind: 'missing' })
    assert.deepEqual(readFragmentToken('#'), { kind: 'missing' })
    assert.deepEqual(readFragmentToken('#t='), { kind: 'missing' })
    assert.deepEqual(readFragmentToken('#other=1'), { kind: 'missing' })
  })

  it('reports a malformed token for a wrapped, truncated, duplicated or oversized fragment', () => {
    assert.deepEqual(readFragmentToken(`#t=${token.slice(0, 30)}`), { kind: 'malformed' })
    assert.deepEqual(readFragmentToken(`#t=${token}&t=${token}`), { kind: 'malformed' })
    assert.deepEqual(readFragmentToken(`#t=${token}%0A`), { kind: 'malformed' })
    assert.deepEqual(readFragmentToken(`#t=${'x'.repeat(3000)}`), { kind: 'malformed' })
  })

  it('tolerates a stray leading question mark inside the fragment', () => {
    // Only `location.hash` is ever read, so a real `?t=` query never reaches
    // here; a `#?t=` written by a mail client still yields the token.
    assert.deepEqual(readFragmentToken(`#?t=${token}`), { kind: 'ok', token })
  })
})

describe('fragment token: removing the fragment from history', () => {
  it('replaces the current entry with the same path and query, without a fragment', () => {
    const replaced: Array<{ data: unknown; url: string | null | undefined }> = []
    const history = {
      state: { idx: 3 },
      replaceState(data: unknown, _unused: string, url?: string | null) {
        replaced.push({ data, url })
      },
    }
    const location = { pathname: '/verify-email', search: '?role=student', hash: `#t=${token}` }

    assert.equal(clearFragment(history, location), true)
    assert.deepEqual(replaced, [{ data: { idx: 3 }, url: '/verify-email?role=student' }])
    assert.ok(!replaced[0]!.url!.includes(token))
  })

  it('does nothing when there is no fragment', () => {
    let called = 0
    const history = {
      state: null,
      replaceState() {
        called += 1
      },
    }
    assert.equal(clearFragment(history, { pathname: '/reset-password', search: '', hash: '' }), false)
    assert.equal(called, 0)
  })
})
