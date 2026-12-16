import { STORAGE_BUCKET_PATTERN, SUPABASE_PROJECT_ORIGIN_PATTERN, SUPABASE_SECRET_KEY_PATTERN } from './config.js'
import { StorageError, type ObjectStorage } from './types.js'

/**
 * Supabase Storage over Node's built-in `fetch` (no SDK, no dependency).
 *
 * Three operations against the project's Storage REST API
 * (`https://<project ref>.supabase.co/storage/v1`), as documented for the
 * standard upload, download and delete endpoints:
 *
 *   put     POST   /object/{bucket}/{key}                 (Content-Type set, x-upsert: false)
 *   get     GET    /object/authenticated/{bucket}/{key}   (private bucket, credential required)
 *   delete  DELETE /object/{bucket}/{key}
 *
 * The credential is a Supabase **secret** API key (`sb_secret_...`) sent on
 * the `apikey` header, which is where the Supabase documentation places
 * publishable and secret keys; no `Authorization: Bearer` header is sent,
 * because that form carries the legacy JWT keys this configuration refuses.
 *
 * Hardening: the origin and bucket are validated by exact shape at
 * construction and every key by the canonical pattern before any request,
 * so a request can only ever go to the configured project and only ever
 * name an object of the picture layout; redirects are refused; every
 * request has a bounded timeout; success bodies are read up to a fixed
 * size and failure bodies are never read; failures are classified by HTTP
 * status only into the closed `StorageError` vocabulary. The key, the
 * bucket, the URL, the credential and the provider's response bodies never
 * appear in an error, a message or a log line.
 *
 * Verified against the documentation only: no request has been made from
 * this code base to a real project (owner-executed live checks are pending).
 */

export const SUPABASE_STORAGE_TIMEOUT_MS = 10_000
/** Upper bound on a `get` body and on the JSON answer of a `put`; a picture object is at most 512 KiB. */
export const SUPABASE_STORAGE_MAX_OBJECT_BYTES = 512 * 1024
export const SUPABASE_STORAGE_MAX_JSON_BYTES = 16 * 1024

/** `<account uuid>/<32 lowercase hex>.jpg`: the only object layout this backend ever names. */
export const OBJECT_KEY_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{32}\.jpg$/

export type StorageHttpMethod = 'GET' | 'POST' | 'DELETE'

export interface StorageHttpRequest {
  readonly method: StorageHttpMethod
  readonly headers: Readonly<Record<string, string>>
  /** Request body bytes; a view over a plain `ArrayBuffer`, which `fetch` accepts as a `BodyInit`. */
  readonly body?: Uint8Array<ArrayBuffer>
  readonly signal: AbortSignal
  readonly redirect: 'error'
}

/** The slice of `fetch` the provider uses; tests inject a fake, production uses `globalThis.fetch`. */
export type StorageHttpTransport = (url: string, request: StorageHttpRequest) => Promise<Response>

export interface SupabaseStorageOptions {
  readonly url: string
  readonly key: string
  readonly bucket: string
  readonly transport?: StorageHttpTransport
  readonly timeoutMs?: number
  readonly maxObjectBytes?: number
}

export function isCanonicalObjectKey(key: string): boolean {
  return OBJECT_KEY_PATTERN.test(key)
}

function isRedirectFailure(error: unknown): boolean {
  if (!(error instanceof TypeError)) return false
  const cause = (error as { cause?: unknown }).cause
  return typeof cause === 'object' && cause !== null && (cause as { message?: unknown }).message === 'unexpected redirect'
}

function retryAfter(response: Response): number | undefined {
  const raw = response.headers.get('retry-after')
  if (raw === null || !/^\d{1,6}$/.test(raw.trim())) return undefined
  return Number(raw.trim())
}

/** Reads at most `limit` bytes; `undefined` when the body is larger. */
async function readBounded(response: Response, limit: number): Promise<Buffer | undefined> {
  const body = response.body
  if (!body) return Buffer.alloc(0)
  const reader = body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > limit) {
        await reader.cancel()
        return undefined
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  return Buffer.concat(chunks)
}

function hasKey(text: Buffer | undefined): boolean {
  if (text === undefined) return false
  try {
    const parsed: unknown = JSON.parse(text.toString('utf8'))
    return typeof parsed === 'object' && parsed !== null && typeof (parsed as { Key?: unknown }).Key === 'string'
  } catch {
    return false
  }
}

/** The failure for a non-2xx answer; the body is never read. */
function classify(status: number, response: Response): StorageError {
  if (status >= 300 && status <= 399) return new StorageError('redirect', { status })
  if (status === 401 || status === 403) return new StorageError('unauthorized', { status })
  if (status === 404) return new StorageError('not_found', { status })
  if (status === 409) return new StorageError('conflict', { status })
  if (status === 413) return new StorageError('too_large', { status })
  if (status === 429) return new StorageError('rate_limited', { status, retryAfterSeconds: retryAfter(response) })
  if (status >= 500) return new StorageError('unavailable', { status, retryAfterSeconds: retryAfter(response) })
  return new StorageError('rejected', { status })
}

export function createSupabaseStorage(options: SupabaseStorageOptions): ObjectStorage {
  if (!SUPABASE_PROJECT_ORIGIN_PATTERN.test(options.url)) throw new RangeError('the Supabase Storage URL must be the exact project origin')
  if (!SUPABASE_SECRET_KEY_PATTERN.test(options.key)) throw new RangeError('the Supabase Storage key must be a secret API key')
  if (!STORAGE_BUCKET_PATTERN.test(options.bucket)) throw new RangeError('the storage bucket name is invalid')
  const transport: StorageHttpTransport = options.transport ?? ((url, request) => fetch(url, request))
  const timeoutMs = options.timeoutMs ?? SUPABASE_STORAGE_TIMEOUT_MS
  const maxObjectBytes = options.maxObjectBytes ?? SUPABASE_STORAGE_MAX_OBJECT_BYTES
  const base = `${options.url}/storage/v1/object`
  const bucket = options.bucket
  const credential = { apikey: options.key } as const

  function requireKey(key: string): void {
    if (!isCanonicalObjectKey(key)) throw new StorageError('invalid_key')
  }

  async function send(url: string, method: StorageHttpMethod, headers: Record<string, string>, body?: Uint8Array<ArrayBuffer>): Promise<Response> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      return await transport(url, {
        method,
        headers: { ...credential, ...headers },
        ...(body === undefined ? {} : { body }),
        signal: controller.signal,
        redirect: 'error',
      })
    } catch (error) {
      if (controller.signal.aborted) throw new StorageError('timeout', { cause: error })
      if (isRedirectFailure(error)) throw new StorageError('redirect', { cause: error })
      throw new StorageError('network', { cause: error })
    } finally {
      clearTimeout(timer)
    }
  }

  /** Discards a failure body without reading it: it could echo the request. */
  const discard = (response: Response) => response.body?.cancel().catch(() => undefined)

  return {
    provider: 'supabase',
    configured: true,

    async put(key, bytes, contentType) {
      requireKey(key)
      // A view, not a copy: picture buffers are never backed by a SharedArrayBuffer.
      const body = new Uint8Array(bytes.buffer as ArrayBuffer, bytes.byteOffset, bytes.byteLength)
      const response = await send(`${base}/${bucket}/${key}`, 'POST', {
        'Content-Type': contentType,
        'Content-Length': String(body.byteLength),
        'x-upsert': 'false',
        Accept: 'application/json',
      }, body)
      const status = response.status
      if (status >= 200 && status <= 299) {
        let text: Buffer | undefined
        try {
          text = await readBounded(response, SUPABASE_STORAGE_MAX_JSON_BYTES)
        } catch (error) {
          throw new StorageError('malformed_response', { status, cause: error })
        }
        if (!hasKey(text)) throw new StorageError('malformed_response', { status })
        return
      }
      await discard(response)
      throw classify(status, response)
    },

    async get(key) {
      requireKey(key)
      const response = await send(`${base}/authenticated/${bucket}/${key}`, 'GET', { Accept: 'image/jpeg' })
      const status = response.status
      if (status >= 200 && status <= 299) {
        let bytes: Buffer | undefined
        try {
          bytes = await readBounded(response, maxObjectBytes)
        } catch (error) {
          throw new StorageError('malformed_response', { status, cause: error })
        }
        if (bytes === undefined || bytes.byteLength === 0) throw new StorageError('malformed_response', { status })
        return bytes
      }
      await discard(response)
      if (status === 404) return undefined
      throw classify(status, response)
    },

    async delete(key) {
      requireKey(key)
      const response = await send(`${base}/${bucket}/${key}`, 'DELETE', { Accept: 'application/json' })
      const status = response.status
      await discard(response)
      if (status >= 200 && status <= 299) return 'deleted'
      if (status === 404) return 'missing'
      throw classify(status, response)
    },
  }
}
