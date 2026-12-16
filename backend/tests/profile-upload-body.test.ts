import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { PassThrough } from 'node:stream'
import { isAppError } from '../src/lib/errors.js'
import { discardUploadBody, receiveUploadBody, type UploadRequest } from '../src/profile/uploadBody.js'

/** A request double: a stream with headers, as the receiver sees `IncomingMessage`; `destroyed` then means the receiver destroyed it. */
function fakeRequest(headers: Record<string, string> = {}): PassThrough & UploadRequest {
  const stream = new PassThrough({ autoDestroy: false })
  return Object.assign(stream, { headers, complete: false }) as PassThrough & UploadRequest
}

const LIMITS = { maxBytes: 16, deadlineMs: 5_000, closeGraceMs: 50 } as const

function listeners(req: PassThrough): number {
  return ['data', 'end', 'close', 'error'].reduce((n, event) => n + req.listenerCount(event), 0)
}

async function refusal(promise: Promise<unknown>): Promise<{ code: string; status: number; headers: Record<string, string> | undefined }> {
  try {
    await promise
  } catch (error) {
    assert.ok(isAppError(error), 'an AppError is expected')
    return { code: error.code, status: error.statusCode, headers: error.headers as Record<string, string> | undefined }
  }
  assert.fail('a refusal was expected')
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

describe('profile picture: bounded upload body receiver', () => {
  it('collects the chunks of a body within the limits and lets go of the stream afterwards', async () => {
    const req = fakeRequest({ 'content-length': '6' })
    const upload = receiveUploadBody(req, LIMITS)
    req.write(Buffer.from('ab'))
    req.write(Buffer.from('cd'))
    req.end(Buffer.from('ef'))
    assert.deepEqual(await upload.body, Buffer.from('abcdef'))
    await upload.drained
    assert.equal(listeners(req), 0, 'every listener is removed once the body is complete')
    assert.equal(req.destroyed, false)
  })

  it('refuses a declared length above the ceiling before reading a byte, then discards the body so the client can read the answer', async () => {
    const req = fakeRequest({ 'content-length': String(LIMITS.maxBytes + 1) })
    const upload = receiveUploadBody(req, LIMITS)
    const result = await refusal(upload.body)
    assert.deepEqual(result, { code: 'PAYLOAD_TOO_LARGE', status: 413, headers: undefined })
    assert.equal(req.listenerCount('data'), 0, 'nothing buffers the body')
    assert.equal(req.readableFlowing, true, 'the body is discarded as it arrives')
    let drained = false
    void upload.drained.then(() => {
      drained = true
    })
    req.write(Buffer.alloc(LIMITS.maxBytes))
    await sleep(0)
    assert.equal(drained, false, 'the answer waits for the body to end')
    req.end(Buffer.alloc(1))
    await upload.drained
    assert.equal(listeners(req), 0, 'every listener is gone once the body has been discarded')
    assert.equal(req.destroyed, false, 'a client that finishes its body keeps its connection')
  })

  it('refuses a body that grows past the ceiling without a declared length, drops what was buffered and buffers nothing further', async () => {
    const req = fakeRequest()
    const upload = receiveUploadBody(req, LIMITS)
    req.write(Buffer.alloc(10))
    req.write(Buffer.alloc(10))
    const result = await refusal(upload.body)
    assert.equal(result.code, 'PAYLOAD_TOO_LARGE')
    assert.equal(result.status, 413)
    assert.equal(req.listenerCount('data'), 0, 'later chunks are discarded, not buffered')
    req.end(Buffer.alloc(10))
    await upload.drained
    assert.equal(listeners(req), 0)
  })

  it('a refused body that never ends is discarded only until the deadline, and the request is destroyed a grace later', async () => {
    const req = fakeRequest({ 'content-length': String(LIMITS.maxBytes + 1) })
    const started = Date.now()
    const upload = receiveUploadBody(req, { ...LIMITS, deadlineMs: 60 })
    assert.equal((await refusal(upload.body)).status, 413)
    req.write(Buffer.alloc(4))
    await upload.drained
    const elapsed = Date.now() - started
    assert.ok(elapsed >= 50 && elapsed < 500, `the answer goes out at the deadline (${elapsed} ms)`)
    assert.equal(req.destroyed, false, 'the answer is given the grace to reach the client')
    await sleep(LIMITS.closeGraceMs + 50)
    assert.equal(req.destroyed, true, 'then the request is destroyed')
    assert.equal(listeners(req), 0)
  })

  it('refuses a malformed declared length, and a body that ends short of its declared length', async () => {
    const malformed = await refusal(receiveUploadBody(fakeRequest({ 'content-length': 'ten' }), LIMITS).body)
    assert.equal(malformed.code, 'BAD_REQUEST')
    assert.equal(malformed.status, 400)

    const req = fakeRequest({ 'content-length': '8' })
    const upload = receiveUploadBody(req, LIMITS)
    req.end(Buffer.from('abc'))
    const short = await refusal(upload.body)
    assert.equal(short.code, 'BAD_REQUEST')
    assert.equal(short.status, 400)
    await upload.drained
    assert.equal(listeners(req), 0)
  })

  it('applies an absolute deadline that a trickle of chunks never extends, answers at once and destroys the request a grace later', async () => {
    const req = fakeRequest({ 'content-length': '1000' })
    const started = Date.now()
    const upload = receiveUploadBody(req, { maxBytes: 2_000, deadlineMs: 120, closeGraceMs: 50 })
    // A byte every 20 ms: an idle timeout would never fire; the absolute deadline does.
    const trickle = setInterval(() => {
      if (!req.destroyed) req.write(Buffer.alloc(1))
    }, 20)
    try {
      const result = await refusal(upload.body)
      const elapsed = Date.now() - started
      assert.deepEqual(result, { code: 'REQUEST_TIMEOUT', status: 408, headers: undefined })
      assert.ok(elapsed >= 100 && elapsed < 1_000, `the deadline fired on time (${elapsed} ms)`)
      await upload.drained
      assert.ok(Date.now() - started < 1_000, 'the answer does not wait for the trickle to stop')
      assert.equal(req.listenerCount('data'), 0, 'nothing is buffered any more')
      assert.equal(req.destroyed, false, 'the answer is given the grace to reach the client')
      await sleep(100)
      assert.equal(req.destroyed, true, 'then the request is destroyed, trickle or not')
      assert.equal(listeners(req), 0, 'the listeners are gone')
    } finally {
      clearInterval(trickle)
    }
  })

  it('reports a client that goes away before the body is complete, and releases everything', async () => {
    const req = fakeRequest({ 'content-length': '10' })
    const upload = receiveUploadBody(req, LIMITS)
    req.write(Buffer.from('abc'))
    req.destroy()
    const result = await refusal(upload.body)
    assert.equal(result.code, 'REQUEST_ABORTED')
    assert.equal(result.status, 400)
    await upload.drained
    assert.equal(listeners(req), 0)
  })

  it('answers an empty body for a request whose body has already been consumed, and a refusal for one already destroyed', async () => {
    const consumed = fakeRequest()
    consumed.complete = true
    const done = receiveUploadBody(consumed, LIMITS)
    assert.deepEqual(await done.body, Buffer.alloc(0))
    await done.drained
    const gone = fakeRequest()
    gone.destroy()
    await sleep(0)
    const refused = receiveUploadBody(gone, LIMITS)
    assert.equal((await refusal(refused.body)).code, 'REQUEST_ABORTED')
    await refused.drained
  })

  it('discards a body that will not be read, with the same deadline and grace', async () => {
    const ended = fakeRequest({ 'content-length': '3' })
    const discardEnded = discardUploadBody(ended, LIMITS)
    assert.equal(ended.listenerCount('data'), 0, 'nothing buffers')
    ended.end(Buffer.from('abc'))
    await discardEnded
    assert.equal(listeners(ended), 0)
    assert.equal(ended.destroyed, false)

    const stalled = fakeRequest({ 'content-length': '3' })
    const started = Date.now()
    await discardUploadBody(stalled, { deadlineMs: 60, closeGraceMs: 50 })
    assert.ok(Date.now() - started >= 50, 'resolved at the deadline')
    assert.equal(stalled.destroyed, false)
    await sleep(100)
    assert.equal(stalled.destroyed, true, 'destroyed a grace after the deadline')
    assert.equal(listeners(stalled), 0)
  })
})
