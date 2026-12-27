import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { ApiError, NetworkError } from '../src/lib/api/client.ts'
import { GENERIC_ERROR_MESSAGE, NETWORK_ERROR_MESSAGE } from '../src/lib/auth/errors.ts'
import {
  DIRECTORY_PAGE_INVALID_MESSAGE,
  LEGAL_ACCEPTANCE_REQUIRED_MESSAGE,
  MEMBER_NOT_AVAILABLE_MESSAGE,
  SESSION_ENDED_MESSAGE,
  describeMembersError,
  isLegalAcceptanceRequired,
  isMemberNotFound,
  isSessionEnded,
} from '../src/lib/members/errors.ts'

const api = (status: number, code: string, message = 'server text with request id abc', retryAfterSeconds?: number) =>
  new ApiError(status, code, message, { requestId: 'req-42', retryAfterSeconds })

function abortError(): Error {
  const error = new Error('aborted')
  error.name = 'AbortError'
  return error
}

describe('members error presentation', () => {
  it('describes the uniform 404 without guessing why', () => {
    const error = api(404, 'MEMBER_NOT_FOUND', 'This member profile is not available.')
    assert.ok(isMemberNotFound(error))
    assert.equal(describeMembersError(error), MEMBER_NOT_AVAILABLE_MESSAGE)
  })

  it('recognises the session and legal gates', () => {
    const ended = api(401, 'AUTHENTICATION_REQUIRED')
    const legal = api(403, 'LEGAL_ACCEPTANCE_REQUIRED')
    assert.ok(isSessionEnded(ended))
    assert.ok(isLegalAcceptanceRequired(legal))
    assert.equal(isSessionEnded(legal), false)
    assert.equal(isMemberNotFound(ended), false)
    assert.equal(describeMembersError(ended), SESSION_ENDED_MESSAGE)
    assert.equal(describeMembersError(legal), LEGAL_ACCEPTANCE_REQUIRED_MESSAGE)
  })

  it('a rejected cursor or limit is a stale page, with a way back to the first page', () => {
    assert.equal(describeMembersError(api(400, 'VALIDATION_FAILED')), DIRECTORY_PAGE_INVALID_MESSAGE)
  })

  it('a rate limit says when to try again, from Retry-After', () => {
    assert.equal(describeMembersError(api(429, 'RATE_LIMITED', 'x', 20)), 'Too many requests right now. Please try again in 20 seconds.')
    assert.equal(describeMembersError(api(429, 'RATE_LIMITED', 'x', 1)), 'Too many requests right now. Please try again in 1 second.')
    assert.equal(describeMembersError(api(503, 'SERVER_BUSY', 'x', 120)), 'Too many requests right now. Please try again in about 2 minutes.')
    assert.equal(describeMembersError(api(429, 'RATE_LIMITED')), 'Too many requests right now. Please try again in a moment.')
  })

  it('never shows the server text, a request id or an unknown code', () => {
    for (const error of [api(500, 'INTERNAL_ERROR', 'SQL detail'), api(418, 'SOMETHING_NEW'), new Error('boom'), 'text', undefined]) {
      const message = describeMembersError(error)
      assert.equal(message, GENERIC_ERROR_MESSAGE)
      assert.ok(!message!.includes('req-42'))
      assert.ok(!message!.includes('SQL'))
    }
  })

  it('a failed connection is the network message and an abort is nothing to show', () => {
    assert.equal(describeMembersError(new NetworkError()), NETWORK_ERROR_MESSAGE)
    assert.equal(describeMembersError(abortError()), undefined)
  })
})
