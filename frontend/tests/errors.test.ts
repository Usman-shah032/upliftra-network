import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { ApiError, NetworkError } from '../src/lib/auth/api.ts'
import { describeAuthError, fieldErrorsFrom, GENERIC_ERROR_MESSAGE, NETWORK_ERROR_MESSAGE } from '../src/lib/auth/errors.ts'

describe('error presentation', () => {
  it('gives one generic message for wrong credentials, whatever the cause', () => {
    const message = describeAuthError(new ApiError(401, 'INVALID_CREDENTIALS', 'The email address or password is incorrect.'))
    assert.ok(message)
    assert.ok(!/unknown|exist|not found/i.test(message), 'never says whether the account exists')
  })

  it('maps the named codes and falls back for unknown ones', () => {
    assert.match(describeAuthError(new ApiError(403, 'ACCOUNT_INACTIVE', 'x'))!, /not active/)
    assert.match(describeAuthError(new ApiError(401, 'AUTHENTICATION_REQUIRED', 'x'))!, /sign in again/i)
    assert.match(describeAuthError(new ApiError(400, 'REGISTRATION_TOKEN_INVALID', 'x'))!, /no longer valid/)
    assert.match(describeAuthError(new ApiError(400, 'RESET_TOKEN_INVALID', 'x'))!, /no longer valid/)
    assert.match(describeAuthError(new ApiError(409, 'ACCOUNT_EXISTS', 'x'))!, /already exists/)
    assert.match(describeAuthError(new ApiError(403, 'ORIGIN_NOT_TRUSTED', 'x'))!, /Reload/)
    assert.equal(describeAuthError(new ApiError(418, 'TEAPOT', 'x')), GENERIC_ERROR_MESSAGE)
    assert.match(describeAuthError(new ApiError(500, 'INTERNAL', 'x'))!, /server had a problem/)
    assert.equal(describeAuthError(new Error('boom')), GENERIC_ERROR_MESSAGE)
    assert.equal(describeAuthError(new NetworkError()), NETWORK_ERROR_MESSAGE)
  })

  it('includes a wait time from Retry-After', () => {
    assert.match(describeAuthError(new ApiError(429, 'RATE_LIMITED', 'x', { retryAfterSeconds: 30 }))!, /30 seconds/)
    assert.match(describeAuthError(new ApiError(429, 'RATE_LIMITED', 'x', { retryAfterSeconds: 600 }))!, /10 minutes/)
    assert.match(describeAuthError(new ApiError(503, 'SERVER_BUSY', 'x'))!, /in a moment/)
  })

  it('returns nothing for an aborted request', () => {
    assert.equal(describeAuthError(new DOMException('aborted', 'AbortError')), undefined)
  })

  it('never echoes the backend message, request id or details text at page level', () => {
    const error = new ApiError(400, 'VALIDATION_FAILED', 'SECRET-SERVER-TEXT', {
      requestId: 'req-42',
      details: [{ path: 'body', message: 'contains unknown fields' }],
    })
    const message = describeAuthError(error)!
    assert.ok(!message.includes('SECRET-SERVER-TEXT'))
    assert.ok(!message.includes('req-42'))
    assert.ok(!message.includes('unknown fields'))
  })

  it('turns field details into per-field messages and hides the page message when the form shows every field', () => {
    const error = new ApiError(400, 'PASSWORD_REJECTED', 'x', {
      details: [
        { path: 'password', message: 'must not contain your email address' },
        { path: 'password', message: 'second rule is ignored' },
        { path: 'body', message: 'contains unknown fields' },
      ],
    })
    assert.deepEqual(fieldErrorsFrom(error), { password: 'Must not contain your email address.' })
    assert.equal(describeAuthError(error, ['password', 'confirmPassword']), undefined)
  })

  it('keeps the page-level message when a detail names a field the form does not show, or no field at all', () => {
    const onToken = new ApiError(400, 'VALIDATION_FAILED', 'x', { details: [{ path: 'token', message: 'must be 43 characters' }] })
    assert.match(describeAuthError(onToken, ['displayName', 'category', 'password'])!, /not valid/)
    assert.match(describeAuthError(onToken)!, /not valid/, 'no shown fields given: always say something')

    const mixed = new ApiError(400, 'VALIDATION_FAILED', 'x', {
      details: [
        { path: 'email', message: 'must be an email address' },
        { path: 'rememberMe', message: 'must be a boolean' },
      ],
    })
    assert.match(describeAuthError(mixed, ['email', 'password'])!, /not valid/)
    assert.equal(describeAuthError(mixed, ['email', 'password', 'rememberMe']), undefined)

    const bodyOnly = new ApiError(400, 'VALIDATION_FAILED', 'x', { details: [{ path: 'body', message: 'contains unknown fields' }] })
    assert.match(describeAuthError(bodyOnly, ['email'])!, /not valid/)
  })

  it('ignores details on codes that are not validation errors', () => {
    const error = new ApiError(401, 'INVALID_CREDENTIALS', 'x', { details: [{ path: 'password', message: 'leak?' }] })
    assert.deepEqual(fieldErrorsFrom(error), {})
    assert.deepEqual(fieldErrorsFrom(new Error('x')), {})
  })
})
