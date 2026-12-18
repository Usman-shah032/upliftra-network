import assert from 'node:assert/strict'
import net, { type AddressInfo } from 'node:net'
import { once } from 'node:events'
import { describe, it } from 'node:test'
import sharp from 'sharp'
import request, { type Response } from 'supertest'
import { AUTH_ERROR_CODES } from '../src/auth/errors.js'
import { SESSION_COOKIE_NAME } from '../src/auth/policy.js'
import { createRateLimiter } from '../src/auth/rateLimit.js'
import { ORIGIN_NOT_TRUSTED_CODE } from '../src/auth/trustedOrigin.js'
import { createWorkLimiter } from '../src/auth/workLimiter.js'
import { PROFILE_PICTURE_LIMITS } from '../src/db/constants.js'
import { UPLOAD_CLOSE_GRACE_MS } from '../src/profile/uploadBody.js'
import { createManualClock } from '../src/lib/clock.js'
import type { ErrorResponseBody } from '../src/lib/errors.js'
import type { ProfileResponse, PublicPicture } from '../src/profile/contracts.js'
import { PROFILE_ERROR_CODES, STORAGE_RETRY_AFTER_SECONDS } from '../src/profile/errors.js'
import { PICTURE_REJECTION_MESSAGES, type ProcessedPicture } from '../src/profile/pictureImage.js'
import { StorageError } from '../src/storage/types.js'
import { createAuthHarness, legalDeclarations, TEST_EPOCH, TEST_ORIGIN, tokenFromEmail, type AuthHarness, type AuthHarnessOptions } from './helpers.js'
import { MemoryObjectStorage } from './support/memory-object-storage.js'

/**
 * HTTP tests of the picture routes (`/api/v1/profile/me/picture`) over the
 * in-memory stores and the in-memory object storage: the order of
 * refusals (origin, rate limit, session, provider, headers) before any
 * body is read or decoded, the upload, retrieval and removal contracts,
 * the retrieval headers (never cacheable, never conditional, never
 * sniffable), the account summary, and the storage consistency rules under
 * every failure the stores can simulate: a refused upload, an upload
 * whose outcome is unknown, a definite rollback, an inactive account, an
 * uncertain commit that was applied and one that was lost, a failed
 * cleanup and an object missing from storage. The image pipeline is a
 * double in most tests (the real one is covered by its own file) and
 * real in one end-to-end case.
 */

const AUTH = '/api/v1/auth'
const BASE = '/api/v1/profile'
const PASSWORD = 'a long and private passphrase'
const MARKER = 'derivative-bytes-never-logged'

const errorOf = (res: Response) => (res.body as ErrorResponseBody).error

/** Deterministic, distinct versions: 32 hex characters each. */
function versions(): () => string {
  let n = 0
  return () => (++n).toString(16).padStart(32, '0')
}

/** A pipeline double: the "derivative" names the declared type and the byte count, so the stored bytes are checkable. */
function fakeProcessor(calls: Array<{ type: string; length: number }> = [], hook?: () => void | Promise<void>) {
  return async (bytes: Uint8Array, declaredType: string): Promise<ProcessedPicture> => {
    calls.push({ type: declaredType, length: bytes.byteLength })
    await hook?.()
    return { bytes: Buffer.from(`${MARKER}:${declaredType}:${bytes.byteLength}`), width: 256, height: 256, contentType: 'image/jpeg' }
  }
}

async function signUp(h: AuthHarness, email: string, displayName = 'Member One'): Promise<{ cookie: string; accountId: string }> {
  const agent = request(h.app)
  assert.equal((await agent.post(`${AUTH}/register/start`).set('Origin', TEST_ORIGIN).send({ email })).status, 202)
  const token = tokenFromEmail(h.email.sent.at(-1)!.text)
  const complete = await agent.post(`${AUTH}/register/complete`).set('Origin', TEST_ORIGIN).send({ token, displayName, category: 'student', password: PASSWORD, legal: legalDeclarations() })
  assert.equal(complete.status, 201)
  const login = await agent.post(`${AUTH}/login`).set('Origin', TEST_ORIGIN).send({ email, password: PASSWORD, rememberMe: false })
  assert.equal(login.status, 200)
  const setCookie: unknown = login.headers['set-cookie']
  const header = Array.isArray(setCookie) ? (setCookie as string[]).find((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`)) : undefined
  assert.ok(header, 'session cookie expected')
  return { cookie: header.split(';')[0]!, accountId: (complete.body as { account: { id: string } }).account.id }
}

function client(h: AuthHarness, cookie: string) {
  const agent = request(h.app)
  return {
    upload: (bytes: Buffer | string, type = 'image/png', headers: Record<string, string> = {}) =>
      agent.put(`${BASE}/me/picture`).set({ Origin: TEST_ORIGIN, Cookie: cookie, 'Content-Type': type, ...headers }).send(bytes),
    picture: (version?: string, headers: Record<string, string> = {}) => {
      const req = agent.get(`${BASE}/me/picture`).set('Cookie', cookie).set(headers)
      return version === undefined ? req : req.query({ v: version })
    },
    remove: () => agent.delete(`${BASE}/me/picture`).set({ Origin: TEST_ORIGIN, Cookie: cookie }),
    me: () => agent.get(`${BASE}/me`).set('Cookie', cookie),
    account: () => agent.get(`${AUTH}/me`).set('Cookie', cookie),
  }
}

interface Member {
  readonly h: AuthHarness
  readonly storage: MemoryObjectStorage
  readonly calls: Array<{ type: string; length: number }>
  readonly cookie: string
  readonly accountId: string
  readonly api: ReturnType<typeof client>
}

async function member(options: Partial<AuthHarnessOptions> & { readonly hook?: () => void | Promise<void>; readonly realPipeline?: boolean } = {}): Promise<Member> {
  const storage = (options.storage as MemoryObjectStorage | undefined) ?? new MemoryObjectStorage()
  const calls: Array<{ type: string; length: number }> = []
  const { hook, realPipeline, ...rest } = options
  const h = createAuthHarness({
    storage,
    newPictureVersion: versions(),
    // Tests that exercise many refusals must not trip the per-client upload ceiling; the ceiling has its own test.
    profileLimiters: { picturesPerIp: createRateLimiter({ rule: { limit: 1_000, windowMs: 3_600_000 }, clock: createManualClock(TEST_EPOCH) }) },
    ...(realPipeline ? {} : { processPicture: fakeProcessor(calls, hook) }),
    ...rest,
  })
  const { cookie, accountId } = await signUp(h, 'member@example.test')
  return { h, storage, calls, cookie, accountId, api: client(h, cookie) }
}

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
const key = (accountId: string, version: string) => `${accountId}/${version}.jpg`
const V1 = '1'.padStart(32, '0')
const V2 = '2'.padStart(32, '0')
const V3 = '3'.padStart(32, '0')
const logsWith = (h: AuthHarness, operation: string) => h.logs.lines().filter((line) => line['operation'] === operation)

/* ------------------------------------------------------------------------ */
/* Raw-socket uploads: the only way to send a body slowly or partially       */
/* ------------------------------------------------------------------------ */

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

async function listening(h: AuthHarness): Promise<{ port: number; close: () => Promise<void> }> {
  const server = h.app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return {
    port: (server.address() as AddressInfo).port,
    close: () => {
      server.closeAllConnections()
      return new Promise<void>((resolve) => server.close(() => resolve()))
    },
  }
}

interface RawResponse {
  readonly status: number
  readonly headers: Record<string, string>
  readonly body: string
}

/** Opens a PUT with the headers of a picture upload and `length` declared; the body is written by the caller. */
function rawUpload(port: number, cookie: string, length: number): { socket: net.Socket; response: Promise<RawResponse>; closed: Promise<void> } {
  const socket = net.connect({ port, host: '127.0.0.1' })
  const chunks: Buffer[] = []
  let settle!: (response: RawResponse) => void
  const response = new Promise<RawResponse>((resolve) => {
    settle = resolve
  })
  const closed = new Promise<void>((resolve) => socket.once('close', () => resolve()))
  socket.on('data', (chunk: Buffer) => {
    chunks.push(chunk)
    const text = Buffer.concat(chunks).toString('latin1')
    const headerEnd = text.indexOf('\r\n\r\n')
    if (headerEnd === -1) return
    const [statusLine = '', ...headerLines] = text.slice(0, headerEnd).split('\r\n')
    const headers: Record<string, string> = {}
    for (const line of headerLines) {
      const colon = line.indexOf(':')
      headers[line.slice(0, colon).toLowerCase()] = line.slice(colon + 1).trim()
    }
    const body = text.slice(headerEnd + 4)
    if (body.length < Number(headers['content-length'] ?? 0)) return
    settle({ status: Number(statusLine.split(' ')[1]), headers, body })
  })
  socket.on('error', () => undefined)
  // Written before the connection is up: the socket queues it ahead of whatever the caller writes next.
  socket.write([`PUT ${BASE}/me/picture HTTP/1.1`, 'Host: 127.0.0.1', `Origin: ${TEST_ORIGIN}`, `Cookie: ${cookie}`, 'Content-Type: image/png', `Content-Length: ${length}`, '', ''].join('\r\n'))
  return { socket, response, closed }
}

async function until(condition: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 100; i += 1) {
    if (condition()) return
    await sleep(10)
  }
  assert.fail(`timed out waiting for ${what}`)
}
const pictureOf = (res: Response) => (res.body as { picture: PublicPicture }).picture
const accountPictureOf = (res: Response) => (res.body as { account: { picture: PublicPicture | null } }).account.picture

describe('profile picture: upload, retrieval and removal', () => {
  it('stores the derivative under <account>/<version>.jpg and answers with the public picture; the profile and the account summary carry it', async () => {
    const { h, storage, calls, accountId, api } = await member()
    const res = await api.upload(PNG, 'image/png')
    assert.equal(res.status, 200, JSON.stringify(res.body))
    assert.equal(res.headers['cache-control'], 'no-store')
    const picture = pictureOf(res)
    assert.deepEqual(Object.keys(res.body as object), ['picture'])
    assert.deepEqual(picture, { version: V1, updatedAt: TEST_EPOCH.toISOString() })
    assert.deepEqual(calls, [{ type: 'image/png', length: PNG.byteLength }])
    assert.deepEqual(storage.keys(), [key(accountId, V1)])
    assert.equal(storage.objects.get(key(accountId, V1))!.contentType, 'image/jpeg')
    assert.deepEqual(storage.calls, [{ op: 'put', key: key(accountId, V1) }])
    const row = h.profileStore.pictures.get(accountId)!
    assert.equal(row.objectKey, key(accountId, V1))
    assert.equal(row.byteSize, `${MARKER}:image/png:${PNG.byteLength}`.length)
    assert.deepEqual([row.width, row.height, row.contentType], [256, 256, 'image/jpeg'])

    const profile = await api.me()
    assert.deepEqual((profile.body as ProfileResponse).profile.picture, picture)
    assert.deepEqual(accountPictureOf(await api.account()), picture)
    const login = await request(h.app).post(`${AUTH}/login`).set('Origin', TEST_ORIGIN).send({ email: 'member@example.test', password: PASSWORD, rememberMe: false })
    assert.deepEqual(accountPictureOf(login), picture)
    // The response never names the object key, the bucket or any URL.
    assert.ok(!JSON.stringify(res.body).includes(accountId) && !JSON.stringify(res.body).includes('.jpg'))
    assert.ok(!h.logs.raw().includes(MARKER), 'derivative bytes never reach a log line')
  })

  it('serves the stored bytes only for the current version, privately, uncacheable, unconditional, inline and unsniffable', async () => {
    const { accountId, api } = await member()
    await api.upload(PNG)
    const res = await api.picture(V1)
    assert.equal(res.status, 200)
    assert.equal(res.headers['content-type'], 'image/jpeg')
    assert.equal(res.headers['content-length'], String(`${MARKER}:image/png:${PNG.byteLength}`.length))
    assert.equal(res.headers['cache-control'], 'private, no-store')
    assert.equal(res.headers['content-disposition'], 'inline; filename="profile.jpg"')
    assert.equal(res.headers['x-content-type-options'], 'nosniff')
    assert.match(res.headers['vary'] ?? '', /\bCookie\b/)
    assert.equal(res.headers['etag'], undefined)
    assert.equal(res.headers['last-modified'], undefined)
    assert.equal(Buffer.from(res.body as Buffer).toString(), `${MARKER}:image/png:${PNG.byteLength}`)
    assert.ok(!Buffer.from(res.body as Buffer).toString().includes(accountId))
    // Conditional request headers can never turn the answer into a 304.
    const conditionals: Record<string, string>[] = [{ 'If-None-Match': '*' }, { 'If-None-Match': 'W/"anything"' }, { 'If-Modified-Since': new Date(0).toUTCString() }, { 'If-Modified-Since': new Date(Date.now() + 86_400_000).toUTCString() }]
    for (const headers of conditionals) {
      const conditional = await api.picture(V1, headers)
      assert.equal(conditional.status, 200, JSON.stringify(headers))
      assert.equal(conditional.headers['content-length'], res.headers['content-length'])
    }
  })

  it("answers 404 for a missing, stale, malformed or absent version, for a member without a picture, and for another member's version", async () => {
    const { h, api } = await member()
    for (const version of [undefined, '', 'latest', V1.slice(1), V1.toUpperCase(), `${V1}.jpg`, '../x']) {
      const res = await api.picture(version)
      assert.equal(res.status, 404, String(version))
      assert.equal(errorOf(res).code, PROFILE_ERROR_CODES.pictureNotFound)
    }
    await api.upload(PNG)
    assert.equal((await api.picture(V1)).status, 200)
    assert.equal((await api.picture(V2)).status, 404, 'a version that was never stored')
    await api.upload(PNG)
    assert.equal((await api.picture(V1)).status, 404, 'the replaced version is gone')
    assert.equal((await api.picture(V2)).status, 200)
    const other = client(h, (await signUp(h, 'other@example.test', 'Member Two')).cookie)
    assert.equal((await other.picture(V2)).status, 404, 'versions are scoped to the signed-in account')
    assert.equal((await request(h.app).get(`${BASE}/me/picture`).query({ v: V2 })).status, 401)
  })

  it('replaces: a new version and object, the previous object deleted after the commit, the row kept with its creation time', async () => {
    const { h, storage, accountId, api } = await member()
    await api.upload(PNG, 'image/png')
    h.clock.advance(60_000)
    const res = await api.upload(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]), 'image/jpeg')
    assert.equal(res.status, 200)
    assert.deepEqual(pictureOf(res), { version: V2, updatedAt: new Date(TEST_EPOCH.getTime() + 60_000).toISOString() })
    assert.deepEqual(storage.keys(), [key(accountId, V2)])
    assert.deepEqual(storage.calls.slice(1), [{ op: 'put', key: key(accountId, V2) }, { op: 'delete', key: key(accountId, V1) }], 'the previous object is deleted only after the new row is committed')
    const row = h.profileStore.pictures.get(accountId)!
    assert.equal(row.createdAt.toISOString(), TEST_EPOCH.toISOString())
    assert.equal(row.version, V2)
    assert.deepEqual(h.profileStore.writes, ['replacePicture', 'replacePicture'])
    const cleanup = logsWith(h, 'profile.picture.replace.previous_cleanup')
    assert.equal(cleanup.length, 1)
    assert.equal(cleanup[0]!['objectKey'], undefined, 'object keys never appear in logs')
    assert.equal(cleanup[0]!['result'], 'deleted')
  })

  it('removes: 204, the row gone, the object deleted after the commit, then 404 everywhere', async () => {
    const { h, storage, accountId, api } = await member()
    await api.upload(PNG)
    const res = await api.remove()
    assert.equal(res.status, 204)
    assert.deepEqual(storage.keys(), [])
    assert.deepEqual(storage.calls.at(-1), { op: 'delete', key: key(accountId, V1) })
    assert.equal(h.profileStore.pictures.has(accountId), false)
    assert.deepEqual(h.profileStore.writes, ['replacePicture', 'deletePicture'])
    assert.equal((await api.picture(V1)).status, 404)
    assert.equal(((await api.me()).body as ProfileResponse).profile.picture, null)
    assert.equal(accountPictureOf(await api.account()), null)
    const again = await api.remove()
    assert.equal(again.status, 404)
    assert.equal(errorOf(again).code, PROFILE_ERROR_CODES.pictureNotFound)
    assert.equal(storage.calls.filter((c) => c.op === 'delete').length, 1, 'nothing to delete the second time')
  })

  it('end to end with the real pipeline: a generated PNG becomes a 256 x 256 JPEG that the retrieval route streams back', async () => {
    const { api } = await member({ realPipeline: true })
    const source = await sharp({ create: { width: 320, height: 240, channels: 4, background: { r: 20, g: 120, b: 220, alpha: 0.6 } } }).png().toBuffer()
    const res = await api.upload(source, 'image/png')
    assert.equal(res.status, 200, JSON.stringify(res.body))
    const stored = await api.picture(V1)
    assert.equal(stored.status, 200)
    const meta = await sharp(Buffer.from(stored.body as Buffer)).metadata()
    assert.deepEqual([meta.format, meta.width, meta.height, meta.hasAlpha], ['jpeg', 256, 256, false])
    assert.ok(Number(stored.headers['content-length']) <= PROFILE_PICTURE_LIMITS.maxStoredBytes)
    const refused = await api.upload(source.subarray(0, 300), 'image/png')
    assert.equal(refused.status, 400)
    assert.equal(errorOf(refused).code, PROFILE_ERROR_CODES.pictureInvalid)
    assert.deepEqual(errorOf(refused).details, [{ path: 'picture', message: PICTURE_REJECTION_MESSAGES.malformed }])
    const tiny = await api.upload(await sharp({ create: { width: 10, height: 10, channels: 3, background: '#000' } }).png().toBuffer(), 'image/png')
    assert.deepEqual(errorOf(tiny).details, [{ path: 'picture', message: PICTURE_REJECTION_MESSAGES.too_small }])
  })
})

describe('profile picture: refusals before the body is read or decoded', () => {
  it('requires a trusted origin and a session on the mutating routes, before the provider or the body is looked at', async () => {
    const { h, calls, cookie, storage } = await member()
    const agent = request(h.app)
    const noOrigin = await agent.put(`${BASE}/me/picture`).set({ Cookie: cookie, 'Content-Type': 'image/png' }).send(PNG)
    assert.equal(noOrigin.status, 403)
    assert.equal(errorOf(noOrigin).code, ORIGIN_NOT_TRUSTED_CODE)
    const badOrigin = await agent.put(`${BASE}/me/picture`).set({ Origin: 'https://evil.example', Cookie: cookie, 'Content-Type': 'image/png' }).send(PNG)
    assert.equal(badOrigin.status, 403)
    const anonymous = await agent.put(`${BASE}/me/picture`).set({ Origin: TEST_ORIGIN, 'Content-Type': 'image/png' }).send(PNG)
    assert.equal(anonymous.status, 401)
    assert.equal((await agent.delete(`${BASE}/me/picture`).set({ Cookie: cookie })).status, 403)
    assert.equal((await agent.delete(`${BASE}/me/picture`).set({ Origin: TEST_ORIGIN })).status, 401)
    assert.deepEqual(calls, [])
    assert.deepEqual(storage.calls, [])
  })

  it('answers 503 STORAGE_UNAVAILABLE with Retry-After before any mutation when no provider is configured, and never decodes', async () => {
    const calls: Array<{ type: string; length: number }> = []
    const h = createAuthHarness({ processPicture: fakeProcessor(calls) })
    assert.equal(h.profile.storage.provider, 'none')
    const { cookie, accountId } = await signUp(h, 'member@example.test')
    const api = client(h, cookie)
    const upload = await api.upload(PNG)
    assert.equal(upload.status, 503)
    assert.equal(errorOf(upload).code, PROFILE_ERROR_CODES.storageUnavailable)
    assert.equal(upload.headers['retry-after'], String(STORAGE_RETRY_AFTER_SECONDS))
    assert.deepEqual(calls, [])
    assert.equal(h.profileStore.pictures.size, 0)
    // A row that exists (seeded) is neither served nor removed while the provider is absent.
    h.profileStore.pictures.set(accountId, { accountId, version: V1, objectKey: key(accountId, V1), contentType: 'image/jpeg', byteSize: 10, width: 256, height: 256, createdAt: TEST_EPOCH, updatedAt: TEST_EPOCH })
    const get = await api.picture(V1)
    assert.equal(get.status, 503)
    assert.equal(errorOf(get).code, PROFILE_ERROR_CODES.storageUnavailable)
    const remove = await api.remove()
    assert.equal(remove.status, 503)
    assert.equal(h.profileStore.pictures.has(accountId), true, 'no mutation without a provider')
    assert.deepEqual(h.profileStore.writes, [])
    assert.equal((await api.picture(V2)).status, 404, "a version that is not the row's is 404 regardless of the provider")
    assert.equal((await api.me()).status, 200, 'the profile itself is unaffected')
  })

  it('refuses a content-encoded body (415) and a type outside the allowlist (415), and an upload without a body (400), without decoding', async () => {
    const { calls, api, storage } = await member()
    for (const encoding of ['gzip', 'br', 'deflate', 'GZIP', 'identity, gzip']) {
      const res = await api.upload(PNG, 'image/png', { 'Content-Encoding': encoding })
      assert.equal(res.status, 415, encoding)
      assert.equal(errorOf(res).code, 'UNSUPPORTED_MEDIA_TYPE')
    }
    for (const type of ['image/gif', 'image/svg+xml', 'application/octet-stream', 'text/plain', 'image/jpg', 'multipart/form-data; boundary=x']) {
      const res = await api.upload(PNG, type)
      assert.equal(res.status, 415, type)
      assert.equal(errorOf(res).code, 'UNSUPPORTED_MEDIA_TYPE')
    }
    const noBody = await api.upload('', 'image/png')
    assert.equal(noBody.status, 400)
    assert.equal(errorOf(noBody).code, PROFILE_ERROR_CODES.pictureInvalid)
    assert.deepEqual(errorOf(noBody).details, [{ path: 'picture', message: PICTURE_REJECTION_MESSAGES.malformed }])
    assert.deepEqual(calls, [])
    assert.deepEqual(storage.calls, [])
    // `identity` is not an encoding; parameters on the type are fine.
    assert.equal((await api.upload(PNG, 'image/png', { 'Content-Encoding': 'identity' })).status, 200)
    assert.equal((await api.upload(PNG, 'image/jpeg; charset=binary')).status, 200)
    assert.equal(calls.length, 2)
  })

  it('refuses a body above the upload ceiling with 413 before decoding', async () => {
    const { calls, api, storage } = await member()
    const res = await api.upload(Buffer.alloc(PROFILE_PICTURE_LIMITS.maxUploadBytes + 1, 0x89), 'image/jpeg')
    assert.equal(res.status, 413)
    assert.equal(errorOf(res).code, 'PAYLOAD_TOO_LARGE')
    assert.deepEqual(calls, [])
    assert.deepEqual(storage.calls, [])
    assert.equal((await api.upload(Buffer.alloc(PROFILE_PICTURE_LIMITS.maxUploadBytes, 0x89), 'image/jpeg')).status, 200, 'exactly the ceiling is accepted')
  })

  it('rate-limits uploads per client on their own counter, before the session and the body', async () => {
    const clock = createManualClock(TEST_EPOCH)
    const picturesPerIp = createRateLimiter({ rule: { limit: 2, windowMs: 3_600_000 }, clock })
    const { calls, api } = await member({ profileLimiters: { picturesPerIp } })
    assert.equal((await api.upload(PNG)).status, 200)
    assert.equal((await api.upload(PNG)).status, 200)
    const limited = await api.upload(PNG)
    assert.equal(limited.status, 429)
    assert.equal(errorOf(limited).code, 'RATE_LIMITED')
    assert.equal(calls.length, 2)
    const removal = await api.remove()
    assert.equal(removal.status, 429, 'removal is a picture write and shares the counter')
    assert.equal(errorOf(removal).code, 'RATE_LIMITED')
    assert.equal((await api.me()).status, 200, 'reads are not counted')
  })

  it('bounds concurrent decoding: when the slots and the queue are full the request is refused with 503 SERVER_BUSY and Retry-After, and the running one completes', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    let started!: () => void
    const firstStarted = new Promise<void>((resolve) => {
      started = resolve
    })
    const { calls, api, storage } = await member({
      pictureProcessing: createWorkLimiter({ maxConcurrent: 1, maxQueued: 0, retryAfterSeconds: 7 }),
      hook: async () => {
        started()
        await gate
      },
    })
    // supertest sends a request only once it is awaited or chained.
    const first = api.upload(PNG).then((res) => res)
    await firstStarted
    const busy = await api.upload(PNG)
    assert.equal(busy.status, 503)
    assert.equal(errorOf(busy).code, 'SERVER_BUSY')
    assert.equal(busy.headers['retry-after'], '7')
    assert.equal(calls.length, 1, 'the refused request never reached the pipeline')
    release()
    const done = await first
    assert.equal(done.status, 200)
    assert.equal(storage.keys().length, 1)
  })
})

describe('profile picture: upload admission (receiving the body)', () => {
  it('bounds concurrent body readers separately from decoding: a slow sender holds one reader, the next upload is refused 503 at once, nothing of it is read, and the slow one still completes', async () => {
    const uploads = createWorkLimiter({ maxConcurrent: 1, maxQueued: 0, retryAfterSeconds: 3 })
    const decoding = createWorkLimiter({ maxConcurrent: 2, maxQueued: 4, retryAfterSeconds: 5 })
    const { h, calls, cookie, api, storage } = await member({ pictureUploads: uploads, pictureProcessing: decoding })
    const server = await listening(h)
    try {
      const slow = rawUpload(server.port, cookie, PNG.byteLength)
      slow.socket.write(PNG.subarray(0, 4))
      await until(() => uploads.running === 1, 'the slow upload to take the reader')
      assert.equal(decoding.running, 0, 'no decoding slot is held while a body is being received')

      const busy = await api.upload(PNG)
      assert.equal(busy.status, 503)
      assert.equal(errorOf(busy).code, 'SERVER_BUSY')
      assert.equal(busy.headers['retry-after'], '3')
      assert.equal(calls.length, 0, 'the refused request never reached the pipeline')

      slow.socket.write(PNG.subarray(4))
      const done = await slow.response
      assert.equal(done.status, 200, done.body)
      assert.equal(uploads.running, 0, 'the reader is released with the response')
      assert.equal(calls.length, 1)
      assert.equal(storage.keys().length, 1)
      slow.socket.destroy()
    } finally {
      await server.close()
    }
  })

  it('applies an absolute deadline to receiving the body: a trickle never extends it, the request is answered 408 with the connection closed, and the reader is released', async () => {
    const uploads = createWorkLimiter({ maxConcurrent: 1, maxQueued: 0, retryAfterSeconds: 3 })
    const { h, calls, cookie, api } = await member({ pictureUploads: uploads, pictureUploadDeadlineMs: 200 })
    const server = await listening(h)
    try {
      const started = Date.now()
      const stalled = rawUpload(server.port, cookie, 5_000)
      stalled.socket.write(PNG)
      const trickle = setInterval(() => stalled.socket.write(Buffer.alloc(1)), 40)
      let answer: RawResponse
      try {
        answer = await stalled.response
      } finally {
        clearInterval(trickle)
      }
      const elapsed = Date.now() - started
      assert.equal(answer.status, 408, answer.body)
      assert.equal((JSON.parse(answer.body) as ErrorResponseBody).error.code, 'REQUEST_TIMEOUT')
      assert.ok(elapsed >= 180 && elapsed < 1_500, `answered at the deadline, not after the trickle stopped (${elapsed} ms)`)
      assert.equal(uploads.running, 0, 'the reader is released with the answer, before the connection is closed')
      await stalled.closed
      assert.ok(Date.now() - started < 1_500 + UPLOAD_CLOSE_GRACE_MS, 'the connection is closed after the fixed grace, trickle or not')
      assert.equal(calls.length, 0, 'nothing was decoded')
      assert.equal((await api.upload(PNG)).status, 200, 'the next upload gets the reader')
    } finally {
      await server.close()
    }
  })

  it('releases the reader when the client disconnects mid-body, and never decodes the partial body', async () => {
    const uploads = createWorkLimiter({ maxConcurrent: 1, maxQueued: 0, retryAfterSeconds: 3 })
    const { h, calls, cookie, api } = await member({ pictureUploads: uploads })
    const server = await listening(h)
    try {
      const partial = rawUpload(server.port, cookie, PNG.byteLength)
      partial.socket.write(PNG.subarray(0, 8))
      await until(() => uploads.running === 1, 'the upload to take the reader')
      partial.socket.destroy()
      await until(() => uploads.running === 0, 'the reader to be released after the disconnect')
      assert.equal(calls.length, 0)
      assert.equal((await api.upload(PNG)).status, 200)
      assert.equal(calls.length, 1)
    } finally {
      await server.close()
    }
  })

  it('refuses an oversized body with 413 without decoding, and a client that has already sent it all still receives the answer', async () => {
    const uploads = createWorkLimiter({ maxConcurrent: 1, maxQueued: 0, retryAfterSeconds: 3 })
    const { calls, api } = await member({ pictureUploads: uploads })
    const res = await api.upload(Buffer.alloc(PROFILE_PICTURE_LIMITS.maxUploadBytes + 1))
    assert.equal(res.status, 413)
    assert.equal(errorOf(res).code, 'PAYLOAD_TOO_LARGE')
    assert.equal(calls.length, 0)
    assert.equal(uploads.running, 0)
  })

  it('a refused body that never completes is drained only until the deadline, then the connection is closed', async () => {
    const uploads = createWorkLimiter({ maxConcurrent: 1, maxQueued: 0, retryAfterSeconds: 3 })
    const { h, cookie, api, calls } = await member({ pictureUploads: uploads, pictureUploadDeadlineMs: 300 })
    const server = await listening(h)
    try {
      const started = Date.now()
      const oversized = rawUpload(server.port, cookie, PROFILE_PICTURE_LIMITS.maxUploadBytes + 1)
      oversized.socket.write(PNG)
      await sleep(50)
      assert.equal(uploads.running, 0, 'refused on the declared length and the reader released at once, while the discard goes on')
      assert.equal((await api.upload(PNG)).status, 200, 'the one reader is free for the next member during the discard')
      assert.equal(calls.length, 1)
      const answer = await oversized.response
      const answered = Date.now() - started
      assert.equal(answer.status, 413, answer.body)
      assert.ok(answered >= 280 && answered < 1_000, `answered at the deadline, once the body can no longer arrive (${answered} ms)`)
      await oversized.closed
      const closed = Date.now() - started
      assert.ok(closed >= 280 + UPLOAD_CLOSE_GRACE_MS - 50 && closed < 1_000 + UPLOAD_CLOSE_GRACE_MS, `closed a grace after the deadline (${closed} ms)`)
    } finally {
      await server.close()
    }
  })
})

describe('profile picture: storage consistency under failures', () => {
  it('a refused upload to storage: 503, no row, no object, a warning naming the reason but never the key', async () => {
    const { h, storage, accountId, api } = await member()
    storage.failNext.put = new StorageError('unavailable', { status: 503, retryAfterSeconds: 9 })
    const res = await api.upload(PNG)
    assert.equal(res.status, 503)
    assert.equal(errorOf(res).code, PROFILE_ERROR_CODES.storageUnavailable)
    assert.equal(res.headers['retry-after'], String(STORAGE_RETRY_AFTER_SECONDS))
    assert.equal(h.profileStore.pictures.has(accountId), false)
    assert.deepEqual(storage.keys(), [])
    assert.deepEqual(
      storage.calls.map((c) => c.op),
      ['put'],
      'a definite refusal leaves nothing to clean up',
    )
    const [warning] = logsWith(h, 'profile.picture.put')
    assert.ok(warning)
    assert.deepEqual(warning['storage'], { reason: 'unavailable', accepted: 'no', status: 503, retryAfterSeconds: 9 })
    assert.equal(warning['objectKey'], undefined)
    assert.ok(!h.logs.raw().includes(MARKER))
    for (const reason of ['unauthorized', 'conflict', 'too_large', 'rate_limited', 'rejected', 'network', 'redirect'] as const) {
      storage.failNext.put = new StorageError(reason)
      assert.equal((await api.upload(PNG)).status, 503, reason)
    }
    assert.equal(h.profileStore.pictures.has(accountId), false)
  })

  it('an upload whose outcome is unknown (timeout after the bytes may have landed): 503, the new key deleted best-effort, no row', async () => {
    const { h, storage, accountId, api } = await member()
    storage.putAcceptedThenFail = new StorageError('timeout')
    const res = await api.upload(PNG)
    assert.equal(res.status, 503)
    assert.deepEqual(storage.calls, [
      { op: 'put', key: key(accountId, V1) },
      { op: 'delete', key: key(accountId, V1) },
    ])
    assert.deepEqual(storage.keys(), [])
    assert.equal(h.profileStore.pictures.has(accountId), false)
    const [cleanup] = logsWith(h, 'profile.picture.put.cleanup')
    assert.equal(cleanup?.['result'], 'deleted')
    // The same for an unreadable success answer.
    storage.putAcceptedThenFail = new StorageError('malformed_response', { status: 200 })
    assert.equal((await api.upload(PNG)).status, 503)
    assert.deepEqual(storage.keys(), [])
  })

  it('a definite transaction failure after the object was stored: the new object is deleted, the previous picture is untouched, the error surfaces', async () => {
    const { h, storage, accountId, api } = await member()
    await api.upload(PNG)
    h.profileStore.failNextWith = new Error('simulated statement failure')
    const res = await api.upload(PNG)
    assert.equal(res.status, 500)
    assert.deepEqual(storage.keys(), [key(accountId, V1)], 'the previous object survives, the new one is gone')
    assert.deepEqual(storage.calls.slice(1), [
      { op: 'put', key: key(accountId, V2) },
      { op: 'delete', key: key(accountId, V2) },
    ])
    assert.equal(h.profileStore.pictures.get(accountId)!.version, V1)
    assert.equal(logsWith(h, 'profile.picture.replace.rollback_cleanup').length, 1)
    assert.equal((await api.picture(V1)).status, 200)
  })

  it('an account that became inactive between the session check and the lock: 403, the new object deleted, nothing stored', async () => {
    const { h, storage, accountId, api } = await member({
      hook: () => {
        const account = h.store.accounts.get(accountId)!
        h.store.accounts.set(accountId, { ...account, status: 'suspended' })
      },
    })
    const res = await api.upload(PNG)
    assert.equal(res.status, 403)
    assert.equal(errorOf(res).code, AUTH_ERROR_CODES.accountInactive)
    assert.deepEqual(storage.keys(), [])
    assert.deepEqual(
      storage.calls.map((c) => c.op),
      ['put', 'delete'],
    )
    assert.equal(h.profileStore.pictures.has(accountId), false)
    assert.equal(logsWith(h, 'profile.picture.replace.refused_cleanup').length, 1)
  })

  it('an uncertain commit that was in fact applied: the row is re-read, the request succeeds, and the previous object is preserved for reconciliation', async () => {
    const { h, storage, accountId, api } = await member()
    await api.upload(PNG)
    h.profileStore.uncertainNextCommit = 'applied'
    const res = await api.upload(PNG)
    assert.equal(res.status, 200)
    assert.equal(pictureOf(res).version, V2)
    assert.equal(h.profileStore.pictures.get(accountId)!.version, V2)
    assert.deepEqual(storage.keys(), [key(accountId, V1), key(accountId, V2)], 'nothing is deleted when the previous key was lost with the answer')
    assert.deepEqual(
      storage.calls.map((c) => c.op),
      ['put', 'put'],
    )
    const [line] = logsWith(h, 'profile.picture.replace').filter((l) => l['outcome'] === 'committed_after_uncertain')
    assert.ok(line)
    assert.equal(line['objectKey'], undefined)
    assert.equal(logsWith(h, 'profile.picture.orphan_preserved').length, 0)
    assert.equal(h.profileStore.pictureReads.at(-1), accountId, 'exactly one re-read settles the uncertain commit')
    assert.equal((await api.picture(V2)).status, 200)
  })

  it('an uncertain commit that went through is answered from the single re-read: a replacement racing in afterwards never turns it into a failure', async () => {
    const { h, accountId, api } = await member()
    await api.upload(PNG)
    h.profileStore.uncertainNextCommit = 'applied'
    const readsBefore = h.profileStore.pictureReads.length
    // Another tab replaces the row the moment it has been re-read (the row then references V3).
    h.profileStore.afterNextPictureRead = () => {
      h.profileStore.pictures.set(accountId, { ...h.profileStore.pictures.get(accountId)!, version: V3, objectKey: key(accountId, V3) })
    }
    const res = await api.upload(PNG)
    assert.equal(res.status, 200, 'the commit went through, so the upload succeeded')
    assert.equal(pictureOf(res).version, V2, 'answered with the row the re-read saw')
    assert.equal(h.profileStore.pictureReads.length - readsBefore, 1, 'the commit was settled by one read and nothing was read again')
    assert.equal(logsWith(h, 'profile.picture.orphan_preserved').length, 0)
  })

  it('an uncertain commit that was lost: the error surfaces, the new object is preserved (never blindly deleted), and the orphan is logged without its key', async () => {
    const { h, storage, accountId, api } = await member()
    await api.upload(PNG)
    h.profileStore.uncertainNextCommit = 'lost'
    const res = await api.upload(PNG)
    assert.equal(res.status, 500)
    assert.equal(h.profileStore.pictures.get(accountId)!.version, V1, 'the committed row is the old one')
    assert.deepEqual(storage.keys(), [key(accountId, V1), key(accountId, V2)])
    assert.deepEqual(
      storage.calls.map((c) => c.op),
      ['put', 'put'],
    )
    const [orphan] = logsWith(h, 'profile.picture.orphan_preserved')
    assert.ok(orphan)
    assert.equal(orphan['level'], 50, 'error level')
    assert.equal(orphan['objectKey'], undefined)
    assert.ok(!h.logs.raw().includes(accountId), 'the account id never appears in the log')
    assert.ok(!h.logs.raw().includes(V2), 'the picture version never appears in the log')
    assert.equal(orphan['reference'], 'unreferenced')
    assert.equal((await api.picture(V1)).status, 200, 'the member still has the previous picture')
  })

  it('an uncertain commit whose re-read fails: the object is preserved and the reference is reported as unknown', async () => {
    const { h, storage, accountId, api } = await member()
    h.profileStore.uncertainNextCommit = 'lost'
    h.profileStore.failNextPictureReadWith = new Error('simulated read failure')
    const res = await api.upload(PNG)
    assert.equal(res.status, 500)
    assert.deepEqual(storage.keys(), [key(accountId, V1)])
    const [orphan] = logsWith(h, 'profile.picture.orphan_preserved')
    assert.equal(orphan?.['reference'], 'unknown')
    assert.equal(logsWith(h, 'profile.picture.verify_reference').length, 1)
  })

  it('removal under an uncertain commit: applied means the object is deleted once the row is seen gone; lost means it is preserved and logged', async () => {
    const applied = await member()
    await applied.api.upload(PNG)
    applied.h.profileStore.uncertainNextCommit = 'applied'
    assert.equal((await applied.api.remove()).status, 204)
    assert.deepEqual(applied.storage.keys(), [])
    assert.equal(logsWith(applied.h, 'profile.picture.remove').filter((l) => l['outcome'] === 'committed_after_uncertain').length, 1)
    assert.equal(logsWith(applied.h, 'profile.picture.remove.cleanup').length, 1)

    const lost = await member()
    await lost.api.upload(PNG)
    lost.h.profileStore.uncertainNextCommit = 'lost'
    assert.equal((await lost.api.remove()).status, 500)
    assert.deepEqual(lost.storage.keys(), [key(lost.accountId, V1)], 'the object a committed row still references is never deleted')
    assert.equal(lost.h.profileStore.pictures.has(lost.accountId), true)
    const [orphan] = logsWith(lost.h, 'profile.picture.orphan_preserved')
    assert.equal(orphan?.['reference'], 'referenced')
    assert.equal(orphan?.['objectKey'], undefined)
    assert.equal((await lost.api.picture(V1)).status, 200)
  })

  it('a failed cleanup never fails the request: the replacement and the removal succeed and the leftover key is logged for reconciliation', async () => {
    const { h, storage, accountId, api } = await member()
    await api.upload(PNG)
    storage.failNext.delete = new StorageError('unavailable', { status: 500 })
    const replaced = await api.upload(PNG)
    assert.equal(replaced.status, 200)
    assert.deepEqual(storage.keys(), [key(accountId, V1), key(accountId, V2)])
    const [failed] = logsWith(h, 'profile.picture.cleanup_failed')
    assert.ok(failed)
    assert.equal(failed['objectKey'], undefined)
    assert.equal(failed['cleanup'], 'profile.picture.replace.previous_cleanup')
    assert.deepEqual(failed['storage'], { reason: 'unavailable', accepted: 'no', status: 500 })
    storage.failNext.delete = new StorageError('timeout')
    assert.equal((await api.remove()).status, 204)
    assert.equal(h.profileStore.pictures.has(accountId), false)
    assert.deepEqual(storage.keys(), [key(accountId, V1), key(accountId, V2)], 'both leftovers await reconciliation')
    assert.equal(logsWith(h, 'profile.picture.cleanup_failed').length, 2)
  })

  it('a row whose object is missing from storage answers 404 and logs the event without the key; a storage failure on retrieval answers 503', async () => {
    const { h, storage, accountId, api } = await member()
    await api.upload(PNG)
    storage.objects.delete(key(accountId, V1))
    const missing = await api.picture(V1)
    assert.equal(missing.status, 404)
    assert.equal(errorOf(missing).code, PROFILE_ERROR_CODES.pictureNotFound)
    const [line] = logsWith(h, 'profile.picture.missing_object')
    assert.ok(line)
    assert.equal(line['objectKey'], undefined)
    assert.ok(!h.logs.raw().includes(accountId), 'the account id never appears in the log')
    storage.failNext.get = new StorageError('unavailable', { status: 502 })
    const failed = await api.picture(V1)
    assert.equal(failed.status, 503)
    assert.equal(errorOf(failed).code, PROFILE_ERROR_CODES.storageUnavailable)
    assert.equal(failed.headers['retry-after'], String(STORAGE_RETRY_AFTER_SECONDS))
    assert.equal(failed.headers['content-type']?.startsWith('application/json'), true, 'an error body, never partial image bytes')
    assert.equal(logsWith(h, 'profile.picture.get').length, 1)
  })

  it('never writes a credential-like or storage-detail field to the logs: only closed reasons and object keys', async () => {
    const { h, storage, api } = await member()
    storage.failNext.put = new StorageError('unauthorized', { status: 401 })
    await api.upload(PNG)
    await api.upload(PNG)
    storage.failNext.get = new StorageError('network')
    await api.picture(V2)
    const raw = h.logs.raw()
    for (const forbidden of ['sb_secret', 'apikey', 'supabase.co', 'profile-pictures', MARKER, 'Authorization']) assert.ok(!raw.includes(forbidden), forbidden)
    for (const line of h.logs.lines()) {
      const storageField = line['storage'] as Record<string, unknown> | undefined
      if (storageField) assert.deepEqual(Object.keys(storageField).filter((k) => !['reason', 'accepted', 'status', 'retryAfterSeconds'].includes(k)), [])
    }
  })
})
