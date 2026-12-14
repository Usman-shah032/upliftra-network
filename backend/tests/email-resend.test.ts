import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createEmailSender } from '../src/email/index.js'
import {
  createResendEmailSender,
  describeDeliveryFailure,
  EmailDeliveryError,
  formatSender,
  RESEND_ENDPOINT,
  RESEND_MAX_RESPONSE_BYTES,
  type HttpRequest,
  type HttpTransport,
} from '../src/email/resend.js'
import { passwordResetEmail, registrationEmail } from '../src/email/templates.js'
import { createManualClock } from '../src/lib/clock.js'
import { offlineGuard, TEST_EPOCH } from './helpers.js'

/**
 * OFFLINE: the provider is driven through an injected transport that records
 * every request and answers with synthetic `Response` objects. No request
 * ever leaves the process; the real `fetch` is never called.
 */

const API_KEY = 're_synthetic_0000_aaaaaaaaaaaaaaaaaaaaaaaa'
const FROM = 'no-reply@mail.example.test'
const TO = 'member@example.test'
const LINK = 'http://localhost:5173/verify-email#t=synthetic-token-value'

type Answer = Response | Error | 'hang'

interface Recorded {
  readonly url: string
  readonly request: HttpRequest
}

function transportWith(answers: Answer[]): { transport: HttpTransport; calls: Recorded[] } {
  const calls: Recorded[] = []
  const transport: HttpTransport = (url, request) => {
    calls.push({ url, request })
    const answer = answers.shift()
    if (answer === undefined) throw new Error('no synthetic answer left')
    if (answer === 'hang') {
      return new Promise((_resolve, reject) => {
        request.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
      })
    }
    if (answer instanceof Error) return Promise.reject(answer)
    return Promise.resolve(answer)
  }
  return { transport, calls }
}

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })
}

function sender(answers: Answer[], extra: Partial<Parameters<typeof createResendEmailSender>[0]> = {}) {
  const { transport, calls } = transportWith(answers)
  let keys = 0
  const resend = createResendEmailSender({ apiKey: API_KEY, from: FROM, transport, idempotencyKey: () => `key-${++keys}`, ...extra })
  return { resend, calls }
}

async function failure(promise: Promise<unknown>): Promise<EmailDeliveryError> {
  try {
    await promise
  } catch (error) {
    assert.ok(error instanceof EmailDeliveryError, 'an EmailDeliveryError')
    return error
  }
  assert.fail('expected the send to fail')
}

function assertNothingSensitive(error: EmailDeliveryError): void {
  const text = `${error.message} ${JSON.stringify(error)} ${JSON.stringify(describeDeliveryFailure(error))}`
  for (const secret of [API_KEY, TO, LINK, 'synthetic-token-value', 'Bearer']) {
    assert.ok(!text.includes(secret), `must not carry ${secret.slice(0, 12)}`)
  }
}

describe('Resend provider (synthetic transport only)', () => {
  it('runs under the offline network guard', () => {
    assert.equal(offlineGuard().installed, true)
  })

  it('posts one JSON message to the Resend endpoint with the key, an idempotency key and no redirects', async () => {
    const { resend, calls } = sender([json(200, { id: 'synthetic-id' })])
    const message = registrationEmail(TO, LINK)
    await resend.send(message)

    assert.equal(resend.provider, 'resend')
    assert.equal(calls.length, 1)
    const [call] = calls
    assert.equal(call!.url, RESEND_ENDPOINT)
    assert.equal(RESEND_ENDPOINT, 'https://api.resend.com/emails')
    assert.equal(call!.request.method, 'POST')
    assert.equal(call!.request.redirect, 'error')
    assert.ok(call!.request.signal instanceof AbortSignal)
    assert.deepEqual(call!.request.headers, {
      Authorization: `Bearer ${API_KEY}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'Idempotency-Key': 'key-1',
    })
    const body = JSON.parse(call!.request.body) as Record<string, unknown>
    assert.deepEqual(Object.keys(body).sort(), ['from', 'html', 'subject', 'text', 'to'])
    assert.equal(body['from'], 'Upliftra Network <no-reply@mail.example.test>')
    assert.equal(formatSender(FROM), body['from'])
    assert.deepEqual(body['to'], [TO])
    assert.equal(body['subject'], message.subject)
    assert.equal(body['text'], message.text)
    assert.equal(body['html'], message.html)
  })

  it('omits html when the message has none and flattens line breaks in the subject', async () => {
    const { resend, calls } = sender([json(200, { id: 'x' })])
    await resend.send({ kind: 'registration', to: TO, subject: 'Hi\r\nBcc: x', text: 'body' })
    const body = JSON.parse(calls[0]!.request.body) as Record<string, unknown>
    assert.equal('html' in body, false)
    assert.equal(body['subject'], 'Hi Bcc: x')
  })

  it('refuses an address with whitespace or control characters without sending anything', async () => {
    const { resend, calls } = sender([])
    const error = await failure(resend.send({ kind: 'registration', to: 'a@example.test\nBcc: b@example.test', subject: 's', text: 't' }))
    assert.equal(error.reason, 'invalid_message')
    assert.equal(error.attempts, 0)
    assert.equal(calls.length, 0)
  })

  it('maps 401 and 403 to unauthorized, 429 to rate_limited with Retry-After, other 4xx to rejected, and never retries them', async () => {
    for (const [status, reason] of [
      [401, 'unauthorized'],
      [403, 'unauthorized'],
      [422, 'rejected'],
      [400, 'rejected'],
    ] as const) {
      const { resend, calls } = sender([json(status, { name: 'validation_error', message: `dummy provider text ${TO}` })])
      const error = await failure(resend.send(passwordResetEmail(TO, LINK)))
      assert.equal(error.reason, reason, String(status))
      assert.equal(error.status, status)
      assert.equal(error.attempts, 1)
      assert.equal(error.accepted, 'no')
      assert.equal(calls.length, 1, 'no retry on a 4xx answer')
      assertNothingSensitive(error)
    }
    const limited = sender([json(429, { name: 'rate_limit_exceeded' }, { 'retry-after': '30' })])
    const error = await failure(limited.resend.send(passwordResetEmail(TO, LINK)))
    assert.equal(error.reason, 'rate_limited')
    assert.equal(error.status, 429)
    assert.equal(error.retryAfterSeconds, 30)
    assert.equal(limited.calls.length, 1)
    assert.deepEqual(describeDeliveryFailure(error), { delivery: { reason: 'rate_limited', attempts: 1, accepted: 'no', status: 429, retryAfterSeconds: 30 } })
  })

  it('retries exactly once after a 5xx answer, reusing the same idempotency key', async () => {
    const { resend, calls } = sender([json(503, { name: 'internal_server_error' }), json(200, { id: 'x' })])
    await resend.send(registrationEmail(TO, LINK))
    assert.equal(calls.length, 2)
    assert.equal(calls[0]!.request.headers['Idempotency-Key'], 'key-1')
    assert.equal(calls[1]!.request.headers['Idempotency-Key'], 'key-1')
    assert.equal(calls[0]!.request.body, calls[1]!.request.body)

    const twice = sender([json(500, {}), json(502, {})])
    const error = await failure(twice.resend.send(registrationEmail(TO, LINK)))
    assert.equal(error.reason, 'unavailable')
    assert.equal(error.status, 502)
    assert.equal(error.attempts, 2)
    assert.equal(twice.calls.length, 2, 'bounded: never a third attempt')
  })

  it('retries once after a connection failure, with the same key, and reports network when it fails again', async () => {
    const { resend, calls } = sender([Object.assign(new TypeError('fetch failed'), { cause: new Error('ECONNRESET dummy-host-secret') }), json(200, { id: 'x' })])
    await resend.send(registrationEmail(TO, LINK))
    assert.equal(calls.length, 2)
    assert.equal(calls[1]!.request.headers['Idempotency-Key'], calls[0]!.request.headers['Idempotency-Key'])

    const down = sender([new TypeError('fetch failed'), new TypeError('fetch failed')])
    const error = await failure(down.resend.send(registrationEmail(TO, LINK)))
    assert.equal(error.reason, 'network')
    assert.equal(error.attempts, 2)
    assert.equal(error.accepted, 'no')
    assertNothingSensitive(error)
  })

  it('aborts after the timeout, reports the outcome as unknown and does not retry', async () => {
    const { resend, calls } = sender(['hang'], { timeoutMs: 20 })
    const error = await failure(resend.send(registrationEmail(TO, LINK)))
    assert.equal(error.reason, 'timeout')
    assert.equal(error.accepted, 'unknown', 'the request may have reached Resend')
    assert.equal(error.attempts, 1)
    assert.equal(calls.length, 1)
    assert.ok(calls[0]!.request.signal.aborted)
  })

  it('refuses redirects, whether the transport reports one or answers with 3xx', async () => {
    const reported = sender([Object.assign(new TypeError('fetch failed'), { cause: new Error('unexpected redirect') })])
    const first = await failure(reported.resend.send(registrationEmail(TO, LINK)))
    assert.equal(first.reason, 'redirect')
    assert.equal(reported.calls.length, 1)

    const answered = sender([new Response(null, { status: 302, headers: { location: 'https://evil.example.test/' } })])
    const second = await failure(answered.resend.send(registrationEmail(TO, LINK)))
    assert.equal(second.reason, 'redirect')
    assert.equal(second.status, 302)
    assert.equal(answered.calls.length, 1)
  })

  it('treats a 2xx answer without a JSON id, or one that is too large, as malformed with an unknown outcome', async () => {
    for (const answer of [
      new Response('<html>not json</html>', { status: 200 }),
      json(200, { ok: true }),
      new Response('', { status: 200 }),
      new Response('x'.repeat(RESEND_MAX_RESPONSE_BYTES + 1), { status: 200 }),
    ]) {
      const { resend, calls } = sender([answer])
      const error = await failure(resend.send(registrationEmail(TO, LINK)))
      assert.equal(error.reason, 'malformed_response')
      assert.equal(error.accepted, 'unknown')
      assert.equal(calls.length, 1, 'never retried: a duplicate could follow')
    }
  })

  it('requires an https endpoint and is selectable through the configuration without any fallback', () => {
    assert.throws(() => createResendEmailSender({ apiKey: API_KEY, from: FROM, endpoint: 'http://api.resend.com/emails' }), RangeError)
    const { transport } = transportWith([])
    const configured = createEmailSender({ provider: 'resend', from: FROM, apiKey: API_KEY }, createManualClock(TEST_EPOCH), { transport })
    assert.equal(configured.provider, 'resend')
    assert.equal(describeDeliveryFailure(new Error('other')), undefined)
  })
})
