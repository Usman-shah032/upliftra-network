import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createSupabaseStorage, isCanonicalObjectKey, OBJECT_KEY_PATTERN, SUPABASE_STORAGE_MAX_JSON_BYTES, type StorageHttpRequest, type StorageHttpTransport } from '../src/storage/supabase.js'
import { describeStorageFailure, isStorageError, StorageError } from '../src/storage/types.js'
import { offlineGuard } from './helpers.js'

/**
 * The Supabase Storage client against a recorded fake transport: the exact
 * request each operation sends (path, method, headers, body), how every
 * answer is classified into the closed failure vocabulary, that failure
 * bodies are never read, that redirects, timeouts and bad keys are refused
 * before or without a request, and that no error ever carries the key,
 * the bucket, the origin or the credential. The REST paths and headers
 * follow the Supabase Storage documentation; no request leaves this
 * process (the transport is a fake, and the offline guard is installed).
 */

const URL = 'https://abcdefghijklmnopqrst.supabase.co'
const KEY = `sb_secret_${'k'.repeat(40)}`
const BUCKET = 'profile-pictures'
const OBJECT = '0f5b7a1e-2c3d-4e5f-8a9b-0c1d2e3f4a5b/0123456789abcdef0123456789abcdef.jpg'
const SECRETS = [KEY, BUCKET, URL, OBJECT]

interface Sent {
  readonly url: string
  readonly method: string
  readonly headers: Record<string, string>
  readonly body: Buffer | undefined
  readonly request: StorageHttpRequest
}

function recorder(answer: (sent: Sent) => Response | Error | Promise<Response>) {
  const sent: Sent[] = []
  const transport: StorageHttpTransport = async (url, request) => {
    const record: Sent = { url, method: request.method, headers: { ...request.headers }, body: request.body === undefined ? undefined : Buffer.from(request.body), request }
    sent.push(record)
    const result = await answer(record)
    if (result instanceof Error) throw result
    return result
  }
  return { sent, transport }
}

function storageWith(answer: (sent: Sent) => Response | Error | Promise<Response>, options: { timeoutMs?: number; maxObjectBytes?: number } = {}) {
  const { sent, transport } = recorder(answer)
  return { sent, storage: createSupabaseStorage({ url: URL, key: KEY, bucket: BUCKET, transport, ...options }) }
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })
const empty = (status: number, headers: Record<string, string> = {}) => new Response(null, { status, headers })
const bytes = (status: number, data: Buffer) => new Response(new Uint8Array(data), { status, headers: { 'content-type': 'image/jpeg' } })

/**
 * A response whose body records whether it was discarded (cancelled) rather
 * than read to the end. (The Response constructor itself pulls the first
 * chunk of a custom stream, so a pull is not evidence of a read.)
 */
function watchedBody(status: number, text: string) {
  const state = { pulled: false, cancelled: false }
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      state.pulled = true
      controller.enqueue(new TextEncoder().encode(text))
      controller.close()
    },
    cancel() {
      state.cancelled = true
    },
  })
  return { response: new Response(stream, { status, headers: { 'content-type': 'application/json' } }), state }
}

async function failure(run: () => Promise<unknown>): Promise<StorageError> {
  try {
    await run()
  } catch (error) {
    assert.ok(isStorageError(error), `a StorageError, got ${String(error)}`)
    return error
  }
  assert.fail('expected the operation to fail')
}

function assertNoLeak(error: StorageError): void {
  const texts = [error.message, String(error), JSON.stringify(describeStorageFailure(error)), error.name]
  for (const text of texts) for (const secret of SECRETS) assert.ok(!text.includes(secret), `${text} leaks ${secret.slice(0, 12)}`)
  assert.ok(!error.message.includes('sb_secret'))
}

describe('Supabase Storage client: requests', () => {
  it('runs under the offline network guard', () => {
    assert.equal(offlineGuard().installed, true)
  })

  it('put POSTs the bytes to /storage/v1/object/{bucket}/{key} with the secret key on apikey only, the content type, the length, x-upsert false, and no Authorization header', async () => {
    const picture = Buffer.from('jpeg-bytes-of-the-derivative')
    const { sent, storage } = storageWith(() => json(200, { Id: 'uuid', Key: `${BUCKET}/${OBJECT}` }))
    await storage.put(OBJECT, picture, 'image/jpeg')
    assert.equal(sent.length, 1)
    const [request] = sent
    assert.equal(request!.url, `${URL}/storage/v1/object/${BUCKET}/${OBJECT}`)
    assert.equal(request!.method, 'POST')
    assert.deepEqual(request!.headers, { apikey: KEY, 'Content-Type': 'image/jpeg', 'Content-Length': String(picture.byteLength), 'x-upsert': 'false', Accept: 'application/json' })
    assert.ok(!Object.keys(request!.headers).some((h) => h.toLowerCase() === 'authorization'), 'no bearer header: that form carries legacy JWT keys')
    assert.ok(request!.body!.equals(picture))
    assert.equal(request!.request.redirect, 'error')
    assert.equal(request!.request.signal.aborted, false)
  })

  it('put accepts any 2xx whose JSON body names a Key, and treats a 2xx without one as an unknown outcome (the object may exist)', async () => {
    for (const body of [{ Key: `${BUCKET}/${OBJECT}` }, { Id: 'x', Key: 'anything' }]) {
      const { storage } = storageWith(() => json(200, body))
      await storage.put(OBJECT, Buffer.from('x'), 'image/jpeg')
    }
    for (const [label, answer] of [
      ['no Key', () => json(200, { Id: 'x' })],
      ['not an object', () => json(200, 'ok')],
      ['not JSON', () => new Response('<html>', { status: 200 })],
      ['empty body', () => empty(200)],
      ['201 empty', () => empty(201)],
      ['body over the JSON limit', () => new Response(JSON.stringify({ Key: 'k', pad: 'x'.repeat(SUPABASE_STORAGE_MAX_JSON_BYTES) }), { status: 200 })],
    ] as const) {
      const { storage } = storageWith(answer)
      const error = await failure(() => storage.put(OBJECT, Buffer.from('x'), 'image/jpeg'))
      assert.equal(error.reason, 'malformed_response', label)
      assert.equal(error.accepted, 'unknown', label)
      assertNoLeak(error)
    }
  })

  it('put classifies every non-2xx answer by status alone, with accepted = no, and never reads the failure body', async () => {
    const cases: Array<[number, string, Record<string, string>?, number?]> = [
      [409, 'conflict'],
      [400, 'rejected'],
      [413, 'too_large'],
      [401, 'unauthorized'],
      [403, 'unauthorized'],
      [404, 'not_found'],
      [422, 'rejected'],
      [429, 'rate_limited', { 'retry-after': '12' }, 12],
      [500, 'unavailable'],
      [502, 'unavailable', { 'retry-after': '3' }, 3],
      [503, 'unavailable', { 'retry-after': 'Wed, 21 Oct 2026 07:28:00 GMT' }, undefined],
      [301, 'redirect', { location: 'https://elsewhere.example/' }],
      [307, 'redirect'],
    ]
    for (const [status, reason, headers = {}, retryAfterSeconds] of cases) {
      const { response, state } = watchedBody(status, JSON.stringify({ statusCode: String(status), error: 'x', message: `echo ${OBJECT}` }))
      for (const [name, value] of Object.entries(headers)) response.headers.set(name, value)
      const { storage } = storageWith(() => response)
      const error = await failure(() => storage.put(OBJECT, Buffer.from('x'), 'image/jpeg'))
      assert.equal(error.reason, reason, String(status))
      assert.equal(error.status, status)
      assert.equal(error.accepted, 'no')
      assert.equal(error.retryAfterSeconds, retryAfterSeconds, `${status} retry-after`)
      assert.equal(state.cancelled, true, `${status}: the failure body was not discarded`)
      assert.ok(!error.message.includes('echo'), `${status}: the failure body reached the message`)
      assertNoLeak(error)
    }
  })

  it('get GETs /storage/v1/object/authenticated/{bucket}/{key} with the credential, returns the bytes, and maps 404 to undefined', async () => {
    const picture = Buffer.from('stored-jpeg')
    const { sent, storage } = storageWith(() => bytes(200, picture))
    const result = await storage.get(OBJECT)
    assert.ok(result && result.equals(picture))
    assert.equal(sent[0]!.url, `${URL}/storage/v1/object/authenticated/${BUCKET}/${OBJECT}`)
    assert.equal(sent[0]!.method, 'GET')
    assert.deepEqual(sent[0]!.headers, { apikey: KEY, Accept: 'image/jpeg' })
    assert.equal(sent[0]!.body, undefined)
    const missing = storageWith(() => watchedBody(404, '{"statusCode":"404","error":"not_found"}').response)
    assert.equal(await missing.storage.get(OBJECT), undefined)
  })

  it('get refuses an empty or oversized 2xx body as malformed, and classifies failures like put', async () => {
    const emptyAnswer = storageWith(() => empty(200))
    assert.equal((await failure(() => emptyAnswer.storage.get(OBJECT))).reason, 'malformed_response')
    const oversized = storageWith(() => bytes(200, Buffer.alloc(17, 1)), { maxObjectBytes: 16 })
    const error = await failure(() => oversized.storage.get(OBJECT))
    assert.equal(error.reason, 'malformed_response')
    const exact = storageWith(() => bytes(200, Buffer.alloc(16, 1)), { maxObjectBytes: 16 })
    assert.equal((await exact.storage.get(OBJECT))!.byteLength, 16)
    for (const [status, reason] of [[403, 'unauthorized'], [500, 'unavailable'], [429, 'rate_limited'], [302, 'redirect'], [400, 'rejected']] as const) {
      const { response, state } = watchedBody(status, 'body')
      const { storage } = storageWith(() => response)
      const failed = await failure(() => storage.get(OBJECT))
      assert.equal(failed.reason, reason)
      assert.equal(state.cancelled, true)
      assertNoLeak(failed)
    }
  })

  it('delete DELETEs /storage/v1/object/{bucket}/{key}; 2xx is deleted, 404 is missing (already gone), anything else is a failure', async () => {
    const { sent, storage } = storageWith(() => json(200, { message: 'Successfully deleted' }))
    assert.equal(await storage.delete(OBJECT), 'deleted')
    assert.equal(sent[0]!.url, `${URL}/storage/v1/object/${BUCKET}/${OBJECT}`)
    assert.equal(sent[0]!.method, 'DELETE')
    assert.deepEqual(sent[0]!.headers, { apikey: KEY, Accept: 'application/json' })
    assert.equal(sent[0]!.body, undefined)
    assert.equal(await storageWith(() => empty(204)).storage.delete(OBJECT), 'deleted')
    const gone = watchedBody(404, '{"statusCode":"404","error":"not_found","message":"Object not found"}')
    assert.equal(await storageWith(() => gone.response).storage.delete(OBJECT), 'missing')
    assert.equal(gone.state.cancelled, true)
    for (const [status, reason] of [[401, 'unauthorized'], [500, 'unavailable'], [409, 'conflict'], [301, 'redirect']] as const) {
      const failed = await failure(() => storageWith(() => empty(status)).storage.delete(OBJECT))
      assert.equal(failed.reason, reason)
      assertNoLeak(failed)
    }
  })
})

describe('Supabase Storage client: refusals without or around a request', () => {
  it('refuses every key outside the canonical <account uuid>/<32 hex>.jpg layout before any request', async () => {
    const bad = [
      '',
      'profile.jpg',
      `../${OBJECT}`,
      `${BUCKET}/${OBJECT}`,
      OBJECT.toUpperCase(),
      OBJECT.replace('.jpg', '.png'),
      OBJECT.replace('.jpg', ''),
      OBJECT.slice(0, -5) + '.jpg',
      `${OBJECT}?download`,
      `/${OBJECT}`,
      '0f5b7a1e-2c3d-4e5f-8a9b-0c1d2e3f4a5b/0123456789abcdef0123456789abcdef.jpg/extra',
      'not-a-uuid/0123456789abcdef0123456789abcdef.jpg',
    ]
    const { sent, storage } = storageWith(() => empty(200))
    for (const key of bad) {
      assert.equal(isCanonicalObjectKey(key), false, key)
      for (const attempt of [() => storage.put(key, Buffer.from('x'), 'image/jpeg'), () => storage.get(key), () => storage.delete(key)]) {
        const error = await failure(attempt)
        assert.equal(error.reason, 'invalid_key', key)
        assert.equal(error.accepted, 'no')
      }
    }
    assert.equal(sent.length, 0, 'no request for a bad key')
    assert.equal(isCanonicalObjectKey(OBJECT), true)
    assert.equal(OBJECT_KEY_PATTERN.source.includes('\\.jpg$'), true)
  })

  it('aborts after the timeout: the transport sees the signal fire and the failure is timeout (outcome unknown)', async () => {
    const { sent, storage } = storageWith(
      (request) =>
        new Promise<Response>((_resolve, reject) => {
          request.request.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
        }),
      { timeoutMs: 5 },
    )
    const error = await failure(() => storage.put(OBJECT, Buffer.from('x'), 'image/jpeg'))
    assert.equal(error.reason, 'timeout')
    assert.equal(error.accepted, 'unknown')
    assert.equal(sent[0]!.request.signal.aborted, true)
    assertNoLeak(error)
    const getTimeout = storageWith((request) => new Promise<Response>((_r, reject) => request.request.signal.addEventListener('abort', () => reject(new Error('aborted')))), { timeoutMs: 5 })
    assert.equal((await failure(() => getTimeout.storage.get(OBJECT))).reason, 'timeout')
  })

  it("classifies a transport-level redirect refusal as redirect and any other transport failure as network, keeping the cause but never the provider's words in the message", async () => {
    const redirect = new TypeError('fetch failed', { cause: { message: 'unexpected redirect' } })
    const viaRedirect = await failure(() => storageWith(() => redirect).storage.get(OBJECT))
    assert.equal(viaRedirect.reason, 'redirect')
    assert.equal(viaRedirect.cause, redirect)
    const reset = new Error(`connect ECONNRESET ${URL}`)
    const viaNetwork = await failure(() => storageWith(() => reset).storage.put(OBJECT, Buffer.from('x'), 'image/jpeg'))
    assert.equal(viaNetwork.reason, 'network')
    assert.equal(viaNetwork.accepted, 'no')
    assert.equal(viaNetwork.cause, reset)
    assertNoLeak(viaNetwork)
  })

  it('refuses to be built with anything but the exact origin, a secret-key-shaped credential and a valid bucket, without echoing the value', () => {
    const transport: StorageHttpTransport = async () => empty(200)
    for (const [label, options] of [
      ['http origin', { url: 'http://abcdefghijklmnopqrst.supabase.co', key: KEY, bucket: BUCKET }],
      ['origin with path', { url: `${URL}/storage/v1`, key: KEY, bucket: BUCKET }],
      ['legacy JWT', { url: URL, key: 'eyJhbGciOiJIUzI1NiJ9.leaky.sig', bucket: BUCKET }],
      ['publishable key', { url: URL, key: `sb_publishable_${'a'.repeat(40)}`, bucket: BUCKET }],
      ['bad bucket', { url: URL, key: KEY, bucket: 'Leaky Bucket' }],
    ] as const) {
      assert.throws(
        () => createSupabaseStorage({ ...options, transport }),
        (error: unknown) => error instanceof RangeError && !error.message.includes('eyJ') && !error.message.includes('Leaky') && !error.message.includes('sb_') && !error.message.includes('abcdefghijklmnopqrst'),
        label,
      )
    }
  })

  it('describes a failure for logs with the reason, acceptance, status and retry hint only', () => {
    assert.deepEqual(describeStorageFailure(new StorageError('rate_limited', { status: 429, retryAfterSeconds: 9 })), { storage: { reason: 'rate_limited', accepted: 'no', status: 429, retryAfterSeconds: 9 } })
    assert.deepEqual(describeStorageFailure(new StorageError('timeout')), { storage: { reason: 'timeout', accepted: 'unknown' } })
    assert.equal(describeStorageFailure(new Error('other')), undefined)
    assert.equal(new StorageError('malformed_response', { status: 200 }).accepted, 'unknown')
    for (const reason of ['unconfigured', 'invalid_key', 'network', 'redirect', 'unauthorized', 'not_found', 'conflict', 'too_large', 'rate_limited', 'rejected', 'unavailable'] as const) {
      assert.equal(new StorageError(reason).accepted, 'no', reason)
    }
  })
})
