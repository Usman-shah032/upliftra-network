import type {
  ApiErrorBody,
  ApiErrorDetail,
  AuthenticatedUser,
  LoginInput,
  RegisterCompleteInput,
  ResetPasswordInput,
} from './types.ts'

/**
 * Typed client for `/api/v1/auth`.
 *
 * - Same-origin relative URLs: the Vite dev server proxies `/api` to the
 *   backend and production serves both from one origin, so the session
 *   cookie is host-only and `credentials: 'same-origin'` is enough.
 * - JSON in, JSON (or 204) out. The backend's error envelope becomes an
 *   `ApiError`; a failed connection becomes a `NetworkError`; an aborted
 *   request rejects with the `AbortError` the caller asked for.
 * - No token ever passes through here except the registration and reset
 *   tokens the pages read from the URL fragment, which travel in request
 *   bodies only. Nothing is written to storage and nothing is logged.
 */

export const AUTH_API_BASE = '/api/v1/auth'

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly details: readonly ApiErrorDetail[]
  readonly requestId: string | undefined
  /** Seconds from `Retry-After`, when the backend sent one (429, 503). */
  readonly retryAfterSeconds: number | undefined

  constructor(
    status: number,
    code: string,
    message: string,
    options: { details?: readonly ApiErrorDetail[]; requestId?: string; retryAfterSeconds?: number } = {},
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = options.details ?? []
    this.requestId = options.requestId
    this.retryAfterSeconds = options.retryAfterSeconds
  }
}

/** The request never produced an HTTP response (offline, DNS, refused, dropped). */
export class NetworkError extends Error {
  constructor() {
    super('The server could not be reached.')
    this.name = 'NetworkError'
  }
}

export function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError'
}

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>

export type AuthApiOptions = {
  fetch?: FetchLike
  baseUrl?: string
}

export type AuthApi = {
  registerStart(email: string, signal?: AbortSignal): Promise<void>
  registerResend(email: string, signal?: AbortSignal): Promise<void>
  registerComplete(input: RegisterCompleteInput, signal?: AbortSignal): Promise<AuthenticatedUser['account']>
  login(input: LoginInput, signal?: AbortSignal): Promise<AuthenticatedUser>
  me(signal?: AbortSignal): Promise<AuthenticatedUser>
  logout(signal?: AbortSignal): Promise<void>
  logoutAll(signal?: AbortSignal): Promise<void>
  forgotPassword(email: string, signal?: AbortSignal): Promise<void>
  resetPassword(input: ResetPasswordInput, signal?: AbortSignal): Promise<void>
}

function isErrorBody(value: unknown): value is ApiErrorBody {
  if (typeof value !== 'object' || value === null) return false
  const error = (value as { error?: unknown }).error
  if (typeof error !== 'object' || error === null) return false
  const { code, message } = error as { code?: unknown; message?: unknown }
  return typeof code === 'string' && typeof message === 'string'
}

function parseRetryAfter(value: string | null): number | undefined {
  if (value === null) return undefined
  const seconds = Number(value)
  return Number.isInteger(seconds) && seconds >= 0 ? seconds : undefined
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text()
  if (text.length === 0) return undefined
  try {
    return JSON.parse(text) as unknown
  } catch {
    return undefined
  }
}

/** Converts a non-2xx response into an `ApiError`, with the generic shape when the body is not the envelope. */
async function toApiError(response: Response): Promise<ApiError> {
  const body = await readJson(response)
  const retryAfterSeconds = parseRetryAfter(response.headers.get('Retry-After'))
  if (isErrorBody(body)) {
    const details = Array.isArray(body.error.details)
      ? body.error.details.filter(
          (detail): detail is ApiErrorDetail =>
            typeof detail === 'object' && detail !== null && typeof detail.path === 'string' && typeof detail.message === 'string',
        )
      : []
    return new ApiError(response.status, body.error.code, body.error.message, {
      details,
      requestId: body.error.requestId,
      retryAfterSeconds,
    })
  }
  return new ApiError(response.status, 'UNEXPECTED_RESPONSE', 'The server returned an unexpected response.', { retryAfterSeconds })
}

export function createAuthApi({ fetch: fetchImpl, baseUrl = AUTH_API_BASE }: AuthApiOptions = {}): AuthApi {
  const doFetch: FetchLike = fetchImpl ?? ((input, init) => globalThis.fetch(input, init))

  async function request(path: string, init: { method: 'GET' | 'POST'; body?: unknown; signal?: AbortSignal }): Promise<unknown> {
    const headers: Record<string, string> = { Accept: 'application/json' }
    let body: string | undefined
    if (init.body !== undefined) {
      headers['Content-Type'] = 'application/json'
      body = JSON.stringify(init.body)
    }

    let response: Response
    try {
      response = await doFetch(`${baseUrl}${path}`, {
        method: init.method,
        headers,
        body,
        credentials: 'same-origin',
        cache: 'no-store',
        redirect: 'error',
        signal: init.signal,
      })
    } catch (error) {
      if (isAbortError(error)) throw error
      throw new NetworkError()
    }

    if (!response.ok) throw await toApiError(response)
    if (response.status === 204) return undefined
    const parsed = await readJson(response)
    if (parsed === undefined) {
      throw new ApiError(response.status, 'UNEXPECTED_RESPONSE', 'The server returned an unexpected response.')
    }
    return parsed
  }

  function asUser(value: unknown): AuthenticatedUser {
    const record = value as Partial<AuthenticatedUser> | undefined
    if (!record || typeof record !== 'object' || !isAccount(record.account) || !isSession(record.session)) {
      throw new ApiError(200, 'UNEXPECTED_RESPONSE', 'The server returned an unexpected response.')
    }
    return { account: record.account, session: record.session }
  }

  return {
    async registerStart(email, signal) {
      await request('/register/start', { method: 'POST', body: { email }, signal })
    },
    async registerResend(email, signal) {
      await request('/register/resend', { method: 'POST', body: { email }, signal })
    },
    async registerComplete(input, signal) {
      const result = (await request('/register/complete', {
        method: 'POST',
        body: { ...input, acceptLegal: true },
        signal,
      })) as { account?: unknown } | undefined
      if (!result || !isAccount(result.account)) {
        throw new ApiError(201, 'UNEXPECTED_RESPONSE', 'The server returned an unexpected response.')
      }
      return result.account
    },
    async login(input, signal) {
      return asUser(await request('/login', { method: 'POST', body: input, signal }))
    },
    async me(signal) {
      return asUser(await request('/me', { method: 'GET', signal }))
    },
    async logout(signal) {
      await request('/logout', { method: 'POST', signal })
    },
    async logoutAll(signal) {
      await request('/logout-all', { method: 'POST', signal })
    },
    async forgotPassword(email, signal) {
      await request('/password/forgot', { method: 'POST', body: { email }, signal })
    },
    async resetPassword(input, signal) {
      await request('/password/reset', { method: 'POST', body: input, signal })
    },
  }
}

function isAccount(value: unknown): value is AuthenticatedUser['account'] {
  if (typeof value !== 'object' || value === null) return false
  const account = value as Record<string, unknown>
  return (
    typeof account['id'] === 'string' &&
    typeof account['email'] === 'string' &&
    typeof account['displayName'] === 'string' &&
    typeof account['category'] === 'string' &&
    typeof account['status'] === 'string' &&
    typeof account['createdAt'] === 'string'
  )
}

function isSession(value: unknown): value is AuthenticatedUser['session'] {
  if (typeof value !== 'object' || value === null) return false
  const session = value as Record<string, unknown>
  return typeof session['remembered'] === 'boolean' && typeof session['createdAt'] === 'string' && typeof session['expiresAt'] === 'string'
}

/** The application's client, bound to the browser's `fetch` at call time so tests can replace it. */
export const authApi: AuthApi = createAuthApi()
