import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { guardAnonymousOnly, guardProtected } from '../src/lib/auth/guards.ts'
import { authReducer, createSequence, initialAuthState } from '../src/lib/auth/state.ts'
import { sampleUser } from './support/fakeApi.ts'

describe('protected route guard', () => {
  it('waits while the session is unknown, so no dashboard renders before auth resolves', () => {
    assert.deepEqual(guardProtected('loading', '/portal'), { kind: 'wait' })
  })

  it('renders for a confirmed session', () => {
    assert.deepEqual(guardProtected('authenticated', '/portal'), { kind: 'render' })
  })

  it('sends anonymous visitors to sign-in with a safe return path', () => {
    assert.deepEqual(guardProtected('anonymous', '/portal?tab=events'), { kind: 'redirect', to: '/login?next=%2Fportal%3Ftab%3Devents' })
  })

  it('shows the retry state, not the page or the sign-in form, when the restore failed', () => {
    assert.deepEqual(guardProtected('unavailable', '/portal'), { kind: 'unavailable' })
  })
})

describe('anonymous-only route guard', () => {
  it('waits while unknown and redirects a signed-in person to next or the portal', () => {
    assert.deepEqual(guardAnonymousOnly('loading', null), { kind: 'wait' })
    assert.deepEqual(guardAnonymousOnly('authenticated', null), { kind: 'redirect', to: '/portal' })
    assert.deepEqual(guardAnonymousOnly('authenticated', '/events'), { kind: 'redirect', to: '/events' })
    assert.deepEqual(guardAnonymousOnly('authenticated', 'https://evil.test'), { kind: 'redirect', to: '/portal' })
  })

  it('renders the form for anonymous visitors and when the restore failed', () => {
    assert.deepEqual(guardAnonymousOnly('anonymous', null), { kind: 'render' })
    assert.deepEqual(guardAnonymousOnly('unavailable', null), { kind: 'render' })
  })
})

describe('auth state reducer', () => {
  it('moves through the documented transitions', () => {
    const signedIn = authReducer(initialAuthState, { type: 'signed_in', ...sampleUser })
    assert.equal(signedIn.status, 'authenticated')
    assert.equal(authReducer(signedIn, { type: 'signed_out' }).status, 'anonymous')
    assert.equal(authReducer(initialAuthState, { type: 'restore_failed' }).status, 'unavailable')
    assert.equal(authReducer(signedIn, { type: 'restore_failed' }), signedIn, 'a confirmed session survives a failed refresh')
  })

  it('restore_started only resets the unavailable state', () => {
    const unavailable = authReducer(initialAuthState, { type: 'restore_failed' })
    assert.equal(authReducer(unavailable, { type: 'restore_started' }).status, 'loading')
    const anonymous = authReducer(initialAuthState, { type: 'signed_out' })
    assert.equal(authReducer(anonymous, { type: 'restore_started' }), anonymous)
    assert.equal(authReducer(initialAuthState, { type: 'restore_started' }), initialAuthState)
  })

  it('the sequence only honours the newest ticket', () => {
    const sequence = createSequence()
    const first = sequence.next()
    const second = sequence.next()
    assert.equal(sequence.isCurrent(first), false)
    assert.equal(sequence.isCurrent(second), true)
  })
})
