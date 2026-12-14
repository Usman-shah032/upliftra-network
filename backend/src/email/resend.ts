import { randomUUID } from 'node:crypto'
import type { EmailSender, OutboundEmail } from './types.js'

/**
 * Resend provider over Node's built-in `fetch` (no SDK, no dependency).
 *
 * One `POST https://api.resend.com/emails` per message, authenticated with
 * the server-only API key, under a bounded timeout, with redirects refused
 * and the response body read up to a fixed size. Every message carries an
 * `Idempotency-Key`, so the single retry allowed for a transport failure or
 * a 5xx answer can never produce a duplicate e-mail; nothing else is
 * retried (a 4xx answer, a 429 rate limit or a timeout is reported as is).
 *
 * The provider logs nothing and throws `EmailDeliveryError`, whose fields
 * are a closed vocabulary (reason, HTTP status, Retry-After seconds,
 * whether Resend may have accepted the message). The API key, recipient,
 * subject, body, links, request headers and the raw provider response never
 * appear in an error, a message or a log line. Acceptance by the API means
 * Resend queued the message; it does not guarantee inbox delivery.
 */

export const RESEND_ENDPOINT = 'https://api.resend.com/emails'
export const RESEND_TIMEOUT_MS = 10_000
export const RESEND_MAX_RESPONSE_BYTES = 64 * 1024
export const RESEND_MAX_ATTEMPTS = 2
export const SENDER_DISPLAY_NAME = 'Upliftra Network'

export type EmailDeliveryReason =
  /** The message itself was unusable (control characters in the address); nothing was sent. */
  | 'invalid_message'
  /** No answer within the timeout; the request may or may not have reached Resend. */
  | 'timeout'
  /** The connection failed or was reset before an answer arrived. */
  | 'network'
  /** The endpoint answered with a redirect, which is never followed. */
  | 'redirect'
  /** 401 or 403: the API key was refused. */
  | 'unauthorized'
  /** 429: the account's sending rate was exceeded. */
  | 'rate_limited'
  /** Any other 4xx: Resend refused the message (sender, recipient or content). */
  | 'rejected'
  /** 5xx: Resend could not process the request. */
  | 'unavailable'
  /** A 2xx answer whose body was not the expected JSON; the message may have been queued. */
  | 'malformed_response'

export interface EmailDeliveryErrorOptions {
  readonly status?: number
  readonly retryAfterSeconds?: number
  readonly attempts?: number
  readonly cause?: unknown
}

export class EmailDeliveryError extends Error {
  readonly reason: EmailDeliveryReason
  readonly status: number | undefined
  readonly retryAfterSeconds: number | undefined
  /** How many requests were made before giving up (0 when the message was never sent). */
  readonly attempts: number
  /** `unknown` when Resend may already have queued the message, so a retry could duplicate it. */
  readonly accepted: 'no' | 'unknown'

  constructor(reason: EmailDeliveryReason, options: EmailDeliveryErrorOptions = {}) {
    super(`e-mail delivery failed (${reason})`, options.cause === undefined ? undefined : { cause: options.cause })
    this.name = 'EmailDeliveryError'
    this.reason = reason
    this.status = options.status
    this.retryAfterSeconds = options.retryAfterSeconds
    this.attempts = options.attempts ?? 0
    this.accepted = reason === 'timeout' || reason === 'malformed_response' ? 'unknown' : 'no'
  }
}

/** Safe log fields for a delivery failure; `undefined` for any other error. */
export function describeDeliveryFailure(error: unknown): { delivery: DeliveryDiagnostic } | undefined {
  if (!(error instanceof EmailDeliveryError)) return undefined
  return {
    delivery: {
      reason: error.reason,
      attempts: error.attempts,
      accepted: error.accepted,
      ...(error.status === undefined ? {} : { status: error.status }),
      ...(error.retryAfterSeconds === undefined ? {} : { retryAfterSeconds: error.retryAfterSeconds }),
    },
  }
}

export interface DeliveryDiagnostic {
  readonly reason: EmailDeliveryReason
  readonly attempts: number
  readonly accepted: 'no' | 'unknown'
  readonly status?: number
  readonly retryAfterSeconds?: number
}

export interface HttpRequest {
  readonly method: 'POST'
  readonly headers: Readonly<Record<string, string>>
  readonly body: string
  readonly signal: AbortSignal
  readonly redirect: 'error'
}

/** The slice of `fetch` the provider uses; tests inject a fake, production uses `globalThis.fetch`. */
export type HttpTransport = (url: string, request: HttpRequest) => Promise<Response>

export interface ResendOptions {
  readonly apiKey: string
  /** Bare sender address on the verified sending domain; the display name is fixed. */
  readonly from: string
  readonly transport?: HttpTransport
  readonly timeoutMs?: number
  readonly maxAttempts?: number
  readonly endpoint?: string
  readonly idempotencyKey?: () => string
}

const RETRYABLE: ReadonlySet<EmailDeliveryReason> = new Set(['network', 'unavailable'])

function hasControlCharacters(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

/** `Upliftra Network <address>`; the address is validated by the configuration, the name is a constant. */
export function formatSender(from: string): string {
  return `${SENDER_DISPLAY_NAME} <${from}>`
}

function retryAfter(response: Response): number | undefined {
  const raw = response.headers.get('retry-after')
  if (raw === null || !/^\d{1,6}$/.test(raw.trim())) return undefined
  return Number(raw.trim())
}

function isRedirectFailure(error: unknown): boolean {
  if (!(error instanceof TypeError)) return false
  const cause = (error as { cause?: unknown }).cause
  return typeof cause === 'object' && cause !== null && (cause as { message?: unknown }).message === 'unexpected redirect'
}

/** Reads at most `limit` bytes; `undefined` when the body is larger. */
async function readBounded(response: Response, limit: number): Promise<string | undefined> {
  const body = response.body
  if (!body) return ''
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
  return Buffer.concat(chunks).toString('utf8')
}

function acceptedId(text: string | undefined): boolean {
  if (text === undefined) return false
  try {
    const parsed: unknown = JSON.parse(text)
    return typeof parsed === 'object' && parsed !== null && typeof (parsed as { id?: unknown }).id === 'string'
  } catch {
    return false
  }
}

export function createResendEmailSender(options: ResendOptions): EmailSender {
  const endpoint = options.endpoint ?? RESEND_ENDPOINT
  if (!endpoint.startsWith('https://')) throw new RangeError('the Resend endpoint must be an https URL')
  const transport: HttpTransport = options.transport ?? ((url, request) => fetch(url, request))
  const timeoutMs = options.timeoutMs ?? RESEND_TIMEOUT_MS
  const maxAttempts = Math.max(1, options.maxAttempts ?? RESEND_MAX_ATTEMPTS)
  const newKey = options.idempotencyKey ?? randomUUID
  const from = formatSender(options.from)

  async function attempt(body: string, key: string, attempts: number): Promise<void> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    let response: Response
    try {
      response = await transport(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${options.apiKey}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'Idempotency-Key': key,
        },
        body,
        signal: controller.signal,
        redirect: 'error',
      })
    } catch (error) {
      if (controller.signal.aborted) throw new EmailDeliveryError('timeout', { attempts, cause: error })
      if (isRedirectFailure(error)) throw new EmailDeliveryError('redirect', { attempts, cause: error })
      throw new EmailDeliveryError('network', { attempts, cause: error })
    } finally {
      clearTimeout(timer)
    }

    const status = response.status
    if (status >= 200 && status <= 299) {
      let text: string | undefined
      try {
        text = await readBounded(response, RESEND_MAX_RESPONSE_BYTES)
      } catch (error) {
        throw new EmailDeliveryError('malformed_response', { status, attempts, cause: error })
      }
      if (!acceptedId(text)) throw new EmailDeliveryError('malformed_response', { status, attempts })
      return
    }
    // The body of a failure answer is never read: it could echo the request.
    await response.body?.cancel().catch(() => undefined)
    if (status >= 300 && status <= 399) throw new EmailDeliveryError('redirect', { status, attempts })
    if (status === 401 || status === 403) throw new EmailDeliveryError('unauthorized', { status, attempts })
    if (status === 429) throw new EmailDeliveryError('rate_limited', { status, attempts, retryAfterSeconds: retryAfter(response) })
    if (status >= 500) throw new EmailDeliveryError('unavailable', { status, attempts, retryAfterSeconds: retryAfter(response) })
    throw new EmailDeliveryError('rejected', { status, attempts })
  }

  return {
    provider: 'resend',
    async send(message: OutboundEmail) {
      if (hasControlCharacters(message.to) || /\s/.test(message.to)) throw new EmailDeliveryError('invalid_message')
      const body = JSON.stringify({
        from,
        to: [message.to],
        subject: message.subject.replace(/[\r\n]+/g, ' '),
        text: message.text,
        ...(message.html === undefined ? {} : { html: message.html }),
      })
      const key = newKey()
      for (let attempts = 1; ; attempts += 1) {
        try {
          await attempt(body, key, attempts)
          return
        } catch (error) {
          if (error instanceof EmailDeliveryError && RETRYABLE.has(error.reason) && attempts < maxAttempts) continue
          throw error
        }
      }
    },
  }
}
