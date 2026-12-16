/**
 * The one HTTP client the typed API modules (`lib/auth/api.ts`,
 * `lib/profile/api.ts`) are built on.
 *
 * - Same-origin relative URLs: the Vite dev server proxies `/api` to the
 *   backend and production serves both from one origin, so the session
 *   cookie is host-only and `credentials: 'same-origin'` is enough.
 * - JSON in, JSON (or 204) out. The backend's error envelope becomes an
 *   `ApiError`; a failed connection becomes a `NetworkError`; an aborted
 *   request rejects with the `AbortError` the caller asked for.
 * - Nothing is written to storage and nothing is logged. The backend's
 *   `message` is kept on the error object for the fixed, value-free field
 *   rules the forms show; pages never print it as a page-level message.
 */

/** One entry of the backend's `details` array on validation-style errors. */
export type ApiErrorDetail = {
  path: string
  message: string
}

/** The backend's JSON error envelope. */
export type ApiErrorBody = {
  error: {
    code: string
    message: string
    requestId?: string
    details?: ApiErrorDetail[]
  }
}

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

export type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'

export type JsonRequest = {
  method: HttpMethod
  body?: unknown
  signal?: AbortSignal
}

export const UNEXPECTED_RESPONSE_CODE = 'UNEXPECTED_RESPONSE'

export function unexpectedResponse(status: number): ApiError {
  return new ApiError(status, UNEXPECTED_RESPONSE_CODE, 'The server returned an unexpected response.')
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
  return new ApiError(response.status, UNEXPECTED_RESPONSE_CODE, 'The server returned an unexpected response.', { retryAfterSeconds })
}

export type BinaryRequest = {
  method: 'PUT' | 'POST'
  /** The raw bytes, sent as the whole body with exactly this content type; never wrapped in JSON or multipart. */
  body: Blob
  contentType: string
  signal?: AbortSignal
}

export type JsonClient = {
  /** Resolves with the parsed JSON body, or `undefined` for a 204. Rejects with `ApiError`, `NetworkError` or the caller's abort. */
  request(path: string, init: JsonRequest): Promise<unknown>
  /** Sends raw bytes and resolves like `request` (the answer is still JSON). */
  upload(path: string, init: BinaryRequest): Promise<unknown>
}

/** A client bound to one base path; `fetchImpl` defaults to the browser's `fetch` looked up at call time, so tests can replace it. */
export function createJsonClient(baseUrl: string, fetchImpl?: FetchLike): JsonClient {
  const doFetch: FetchLike = fetchImpl ?? ((input, init) => globalThis.fetch(input, init))

  async function send(path: string, method: string, headers: Record<string, string>, body: BodyInit | undefined, signal: AbortSignal | undefined): Promise<unknown> {
    let response: Response
    try {
      response = await doFetch(`${baseUrl}${path}`, {
        method,
        headers,
        body,
        credentials: 'same-origin',
        cache: 'no-store',
        redirect: 'error',
        signal,
      })
    } catch (error) {
      if (isAbortError(error)) throw error
      throw new NetworkError()
    }

    if (!response.ok) throw await toApiError(response)
    if (response.status === 204) return undefined
    const parsed = await readJson(response)
    if (parsed === undefined) throw unexpectedResponse(response.status)
    return parsed
  }

  function request(path: string, init: JsonRequest): Promise<unknown> {
    const headers: Record<string, string> = { Accept: 'application/json' }
    let body: string | undefined
    if (init.body !== undefined) {
      headers['Content-Type'] = 'application/json'
      body = JSON.stringify(init.body)
    }
    return send(path, init.method, headers, body, init.signal)
  }

  function upload(path: string, init: BinaryRequest): Promise<unknown> {
    return send(path, init.method, { Accept: 'application/json', 'Content-Type': init.contentType }, init.body, init.signal)
  }

  return { request, upload }
}
