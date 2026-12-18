import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { ApiError, AUTH_API_BASE, NetworkError, createAuthApi, type FetchLike } from '../src/lib/auth/api.ts'
import { sampleDeclarations, sampleUser } from './support/fakeApi.ts'

type Recorded = { input: string; init: RequestInit }

function jsonResponse(status: number, body?: unknown, headers: Record<string, string> = {}): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  })
}

/** A fetch that records the request and answers with the queued responses in order. */
function recordingFetch(...responses: Array<Response | Error>) {
  const requests: Recorded[] = []
  const fetch: FetchLike = async (input, init) => {
    requests.push({ input, init })
    const next = responses.shift()
    if (next === undefined) throw new Error('no response queued')
    if (next instanceof Error) throw next
    return next
  }
  return { fetch, requests }
}

function bodyOf(request: Recorded): unknown {
  return typeof request.init.body === 'string' ? JSON.parse(request.init.body) : undefined
}

function headersOf(request: Recorded): Record<string, string> {
  return request.init.headers as Record<string, string>
}

describe('auth API client: request shape', () => {
  it('posts JSON to the relative same-origin auth path with cookie credentials', async () => {
    const { fetch, requests } = recordingFetch(jsonResponse(202, { accepted: true }))
    const api = createAuthApi({ fetch })

    await api.registerStart('Person@Example.test')

    assert.equal(requests.length, 1)
    const [request] = requests
    assert.equal(request!.input, `${AUTH_API_BASE}/register/start`)
    assert.ok(request!.input.startsWith('/'), 'URL is relative, never an absolute origin')
    assert.equal(request!.init.method, 'POST')
    assert.equal(request!.init.credentials, 'same-origin')
    assert.equal(request!.init.cache, 'no-store')
    assert.equal(request!.init.redirect, 'error')
    assert.equal(headersOf(request!)['Content-Type'], 'application/json')
    assert.equal(headersOf(request!)['Accept'], 'application/json')
    assert.deepEqual(bodyOf(request!), { email: 'Person@Example.test' })
  })

  it('sends GET /me without a body or content type', async () => {
    const { fetch, requests } = recordingFetch(jsonResponse(200, sampleUser))
    const api = createAuthApi({ fetch })

    const user = await api.me()

    assert.deepEqual(user, sampleUser)
    assert.equal(requests[0]!.init.method, 'GET')
    assert.equal(requests[0]!.init.body, undefined)
    assert.equal(headersOf(requests[0]!)['Content-Type'], undefined)
  })

  it('sends the registration completion with the legal declarations as built and the token in the body only', async () => {
    const { fetch, requests } = recordingFetch(jsonResponse(201, { account: sampleUser.account }))
    const api = createAuthApi({ fetch })
    const token = 'A'.repeat(42) + 'Q'

    const account = await api.registerComplete({
      token,
      displayName: 'Test User',
      category: 'student',
      password: 'correct horse battery staple',
      legal: sampleDeclarations,
    })

    assert.deepEqual(account, sampleUser.account)
    assert.deepEqual(bodyOf(requests[0]!), {
      token,
      displayName: 'Test User',
      category: 'student',
      password: 'correct horse battery staple',
      legal: sampleDeclarations,
    })
    assert.ok(!('acceptLegal' in (bodyOf(requests[0]!) as object)), 'the retired acceptLegal flag is never sent')
    assert.ok(!requests[0]!.input.includes(token), 'the token never appears in the URL')
  })

  it('sends login fields exactly as the backend schema names them', async () => {
    const { fetch, requests } = recordingFetch(jsonResponse(200, sampleUser))
    const api = createAuthApi({ fetch })

    await api.login({ email: 'test.user@example.test', password: 'pw', rememberMe: true })

    assert.deepEqual(bodyOf(requests[0]!), { email: 'test.user@example.test', password: 'pw', rememberMe: true })
  })

  it('treats 204 from logout, logout-all and password reset as success', async () => {
    const { fetch, requests } = recordingFetch(new Response(null, { status: 204 }), new Response(null, { status: 204 }), new Response(null, { status: 204 }))
    const api = createAuthApi({ fetch })

    await api.logout()
    await api.logoutAll()
    await api.resetPassword({ token: 'B'.repeat(42) + 'A', password: 'a brand new long password' })

    assert.deepEqual(
      requests.map((request) => request.input),
      [`${AUTH_API_BASE}/logout`, `${AUTH_API_BASE}/logout-all`, `${AUTH_API_BASE}/password/reset`],
    )
    assert.equal(requests[0]!.init.body, undefined, 'logout sends no body')
  })

  it('passes the caller abort signal through to fetch', async () => {
    const { fetch, requests } = recordingFetch(jsonResponse(202, { accepted: true }))
    const api = createAuthApi({ fetch })
    const controller = new AbortController()

    await api.forgotPassword('test.user@example.test', controller.signal)

    assert.equal(requests[0]!.init.signal, controller.signal)
  })
})

describe('auth API client: error handling', () => {
  it('turns the backend error envelope into an ApiError with code, status and details', async () => {
    const { fetch } = recordingFetch(
      jsonResponse(400, {
        error: {
          code: 'PASSWORD_REJECTED',
          message: 'The password was rejected.',
          requestId: 'req-1',
          details: [{ path: 'password', message: 'must be at least 15 characters' }],
        },
      }),
    )
    const api = createAuthApi({ fetch })

    await assert.rejects(
      api.resetPassword({ token: 'C'.repeat(42) + 'A', password: 'short' }),
      (error: unknown) => {
        assert.ok(error instanceof ApiError)
        assert.equal(error.status, 400)
        assert.equal(error.code, 'PASSWORD_REJECTED')
        assert.equal(error.requestId, 'req-1')
        assert.deepEqual(error.details, [{ path: 'password', message: 'must be at least 15 characters' }])
        return true
      },
    )
  })

  it('reads Retry-After on 429 and 503', async () => {
    const { fetch } = recordingFetch(
      jsonResponse(429, { error: { code: 'RATE_LIMITED', message: 'Too many requests.' } }, { 'Retry-After': '45' }),
      jsonResponse(503, { error: { code: 'SERVER_BUSY', message: 'Busy.' } }, { 'Retry-After': 'soon' }),
    )
    const api = createAuthApi({ fetch })

    await assert.rejects(api.registerStart('a@b.test'), (error: ApiError) => error.retryAfterSeconds === 45)
    await assert.rejects(api.registerStart('a@b.test'), (error: ApiError) => error.code === 'SERVER_BUSY' && error.retryAfterSeconds === undefined)
  })

  it('maps a non-JSON failure to a generic ApiError rather than exposing the body', async () => {
    const { fetch } = recordingFetch(new Response('<html>Bad gateway</html>', { status: 502, headers: { 'Content-Type': 'text/html' } }))
    const api = createAuthApi({ fetch })

    await assert.rejects(api.me(), (error: unknown) => {
      assert.ok(error instanceof ApiError)
      assert.equal(error.status, 502)
      assert.equal(error.code, 'UNEXPECTED_RESPONSE')
      assert.ok(!error.message.includes('html'))
      return true
    })
  })

  it('rejects a 200 whose body is not the account/session shape', async () => {
    const { fetch } = recordingFetch(jsonResponse(200, { account: { id: 1 } }))
    const api = createAuthApi({ fetch })

    await assert.rejects(api.me(), (error: ApiError) => error.code === 'UNEXPECTED_RESPONSE')
  })

  it('reports a failed connection as NetworkError', async () => {
    const { fetch } = recordingFetch(new TypeError('Failed to fetch'))
    const api = createAuthApi({ fetch })

    await assert.rejects(api.login({ email: 'a@b.test', password: 'x', rememberMe: false }), (error: unknown) => error instanceof NetworkError)
  })

  it('lets an abort propagate as an AbortError, not as a NetworkError', async () => {
    const abort = new DOMException('The operation was aborted.', 'AbortError')
    const { fetch } = recordingFetch(abort)
    const api = createAuthApi({ fetch })

    await assert.rejects(api.me(), (error: unknown) => error instanceof DOMException && error.name === 'AbortError')
  })

  it('ignores malformed details entries', async () => {
    const { fetch } = recordingFetch(
      jsonResponse(400, { error: { code: 'VALIDATION_FAILED', message: 'Invalid.', details: [{ path: 'email' }, 'junk', { path: 'email', message: 'bad' }] } }),
    )
    const api = createAuthApi({ fetch })

    await assert.rejects(api.registerStart('x'), (error: ApiError) => {
      assert.deepEqual(error.details, [{ path: 'email', message: 'bad' }])
      return true
    })
  })
})
