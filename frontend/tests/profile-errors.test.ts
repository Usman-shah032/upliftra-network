import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { ApiError, NetworkError } from '../src/lib/api/client.ts'
import { GENERIC_ERROR_MESSAGE, NETWORK_ERROR_MESSAGE } from '../src/lib/auth/errors.ts'
import {
  RECORD_NOT_FOUND_MESSAGE,
  SESSION_ENDED_MESSAGE,
  describeProfileError,
  isRecordNotFound,
  isSessionEnded,
  limitSectionOf,
  profileFieldErrorsFrom,
} from '../src/lib/profile/errors.ts'
import { limitReached, profileUnauthenticated, recordNotFound, validationFailed } from './support/fakeProfileApi.ts'

describe('profile error presentation', () => {
  it('maps validation details to field messages keyed by the backend path, capitalised as sentences', () => {
    const error = validationFailed([
      { path: 'headline', message: 'must be 1 to 120 characters without control characters' },
      { path: 'skills.2.skill', message: 'duplicates another skill in the list' },
      { path: 'body', message: 'contains unknown fields' },
      { path: 'headline', message: 'second rule is ignored' },
    ])
    assert.deepEqual(profileFieldErrorsFrom(error), {
      headline: 'Must be 1 to 120 characters without control characters.',
      'skills.2.skill': 'Duplicates another skill in the list.',
    })
  })

  it('shows no page-level message when every failing field is on the form, and a generic one otherwise', () => {
    const error = validationFailed([{ path: 'startYear', message: 'must not be in the future' }])
    assert.equal(describeProfileError(error, ['startYear', 'endYear']), undefined)
    assert.match(describeProfileError(error, ['headline'])!, /not valid/)
    assert.match(describeProfileError(validationFailed([{ path: 'body', message: 'contains unknown fields' }]), ['headline'])!, /not valid/)
  })

  it('never shows the server message, request id or status text for other codes', () => {
    const message = describeProfileError(new ApiError(500, 'INTERNAL', 'relation "profiles" does not exist', { requestId: 'req-123' }))!
    assert.ok(!message.includes('relation'))
    assert.ok(!message.includes('req-123'))
    assert.match(message, /server had a problem/)
    assert.equal(describeProfileError(new ApiError(418, 'TEAPOT', 'short and stout')), GENERIC_ERROR_MESSAGE)
    assert.equal(describeProfileError(new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'x')), GENERIC_ERROR_MESSAGE)
    assert.equal(describeProfileError(new Error('boom')), GENERIC_ERROR_MESSAGE)
    assert.equal(describeProfileError(new NetworkError()), NETWORK_ERROR_MESSAGE)
  })

  it('names the limit and section for PROFILE_LIMIT_REACHED from the known limits, not the server text', () => {
    assert.equal(limitSectionOf(limitReached('education', 20)), 'education')
    assert.match(describeProfileError(limitReached('education', 20))!, /at most 20 education records/)
    assert.match(describeProfileError(limitReached('skills', 50))!, /at most 50 skills/)
    assert.match(describeProfileError(new ApiError(409, 'PROFILE_LIMIT_REACHED', 'x'))!, /section is full/)
  })

  it('recognises the ended session and the vanished record', () => {
    assert.equal(isSessionEnded(profileUnauthenticated()), true)
    assert.equal(isSessionEnded(new ApiError(403, 'FORBIDDEN', 'x')), false)
    assert.equal(describeProfileError(profileUnauthenticated()), SESSION_ENDED_MESSAGE)
    assert.equal(isRecordNotFound(recordNotFound()), true)
    assert.equal(describeProfileError(recordNotFound()), RECORD_NOT_FOUND_MESSAGE)
  })

  it('includes the wait from Retry-After and returns nothing for an abort', () => {
    assert.match(describeProfileError(new ApiError(429, 'RATE_LIMITED', 'x', { retryAfterSeconds: 45 }))!, /45 seconds/)
    assert.match(describeProfileError(new ApiError(503, 'SERVER_BUSY', 'x', { retryAfterSeconds: 120 }))!, /2 minutes/)
    assert.match(describeProfileError(new ApiError(403, 'ACCOUNT_INACTIVE', 'x'))!, /not active/)
    assert.match(describeProfileError(new ApiError(403, 'ORIGIN_NOT_TRUSTED', 'x'))!, /Reload/)
    assert.equal(describeProfileError(new DOMException('x', 'AbortError')), undefined)
  })
})
