import type { IncomingMessage } from 'node:http'
import { AppError } from '../lib/errors.js'

/**
 * Bounded receiver for a raw upload body (the profile picture). What it
 * guarantees for a 5 MiB body, beyond what the JSON parser does:
 *
 * - an **absolute deadline** runs from the moment receiving starts and is
 *   never extended by incoming data, so a client that trickles bytes can
 *   hold neither the buffer nor the request for longer than the deadline;
 * - every refusal (size, length mismatch, deadline, disconnect) **settles
 *   `body` at once**, which releases the caller's admission slot, and drops
 *   the buffered chunks; nothing of the body is kept afterwards;
 * - the rest of the body is then **discarded, not buffered**, until it ends
 *   or the deadline passes (`drained`). The route answers only then, so a
 *   client that is still sending receives the answer instead of a
 *   connection reset (closing on a half-sent body resets it before the
 *   client can read the response). A request whose body has not ended by
 *   the deadline is destroyed a short fixed grace after it, which closes
 *   the connection, once the answer has had its chance to reach the client.
 *
 * The receiver never inflates (a `Content-Encoding` is refused before it is
 * called), never inspects the bytes, and holds at most `maxBytes` plus one
 * chunk before refusing. Admission (how many bodies are received at once)
 * is the caller's: the picture route starts receiving only inside a slot of
 * its upload limiter, and the slot is released the moment `body` settles,
 * so neither the discard nor the grace holds one.
 */

export interface UploadBodyLimits {
  /** Largest accepted body (bytes); more is 413 `PAYLOAD_TOO_LARGE`. */
  readonly maxBytes: number
  /** Time allowed for the whole body from the start (ms); more is 408 `REQUEST_TIMEOUT`. */
  readonly deadlineMs: number
  /** How long after the deadline a request whose body never ended is destroyed (ms); default `UPLOAD_CLOSE_GRACE_MS`. */
  readonly closeGraceMs?: number
}

/** The default grace between the deadline and the destruction of a request whose body never ended. */
export const UPLOAD_CLOSE_GRACE_MS = 1_000

export interface UploadBody {
  /** The complete body, or the refusal as an `AppError`; settles as soon as either is known. */
  readonly body: Promise<Buffer>
  /** Resolves once the body has ended or the deadline has passed: the moment to answer a refusal. Never rejects. */
  readonly drained: Promise<void>
}

export function uploadTooLarge(): AppError {
  return new AppError('PAYLOAD_TOO_LARGE', 413, 'Request body exceeds the allowed size.')
}

export function uploadTimedOut(): AppError {
  return new AppError('REQUEST_TIMEOUT', 408, 'The request body was not received in time.')
}

export function uploadAborted(): AppError {
  return new AppError('REQUEST_ABORTED', 400, 'The request ended before the body was received.')
}

export function uploadLengthInvalid(): AppError {
  return new AppError('BAD_REQUEST', 400, 'The request body length is invalid.')
}

/** The declared length, `undefined` when absent, `null` when malformed. */
export function declaredLength(req: Pick<IncomingMessage, 'headers'>): number | undefined | null {
  const raw = req.headers['content-length']
  if (raw === undefined) return undefined
  if (Array.isArray(raw) || !/^\d{1,15}$/.test(raw.trim())) return null
  return Number(raw.trim())
}

/** The subset of the request the receiver uses, so tests can drive it with a plain stream. */
export type UploadRequest = Pick<IncomingMessage, 'headers' | 'on' | 'removeListener' | 'resume' | 'destroy' | 'destroyed' | 'complete' | 'readableEnded'>

/** Receives the body within `limits`; see the module comment for what settles when. */
export function receiveUploadBody(req: UploadRequest, limits: UploadBodyLimits): UploadBody {
  return track(req, limits, true)
}

/**
 * Discards a body that will not be read (the request was refused before
 * receiving started, for instance by the admission limiter) with the same
 * bound: resolves once the body has ended or the deadline has passed, and
 * destroys the request a grace after the deadline if the body never ended.
 */
export function discardUploadBody(req: UploadRequest, limits: Pick<UploadBodyLimits, 'deadlineMs' | 'closeGraceMs'>): Promise<void> {
  const { drained } = track(req, { maxBytes: 0, ...limits }, false)
  return drained
}

function track(req: UploadRequest, limits: UploadBodyLimits, buffer: boolean): UploadBody {
  let finishDrain!: () => void
  const drained = new Promise<void>((resolve) => {
    finishDrain = resolve
  })
  const body = new Promise<Buffer>((resolve, reject) => {
    if (req.destroyed) {
      reject(uploadAborted())
      finishDrain()
      return
    }
    if (req.complete || req.readableEnded) {
      resolve(Buffer.alloc(0))
      finishDrain()
      return
    }

    const declared = declaredLength(req)
    const chunks: Buffer[] = []
    let total = 0
    let settled = false
    let over = false
    let timer: NodeJS.Timeout | undefined

    const onData = (chunk: Buffer) => {
      total += chunk.byteLength
      if (total > limits.maxBytes) {
        refuse(uploadTooLarge())
        return
      }
      chunks.push(chunk)
    }
    const onEnd = () => {
      if (!settled) {
        if (declared !== undefined && total !== declared) {
          refuse(uploadLengthInvalid())
        } else {
          settled = true
          resolve(Buffer.concat(chunks, total))
        }
      }
      finish()
    }
    const onClose = () => {
      // `close` after `end` has already settled the body; before it, the client went away.
      refuse(uploadAborted())
      finish()
    }
    const onError = (error: unknown) => {
      refuse(error instanceof AppError ? error : uploadAborted())
      finish()
    }
    const onDeadline = () => {
      timer = undefined
      refuse(uploadTimedOut())
      finishDrain()
      timer = setTimeout(() => {
        timer = undefined
        if (!over) {
          finish()
          req.destroy()
        }
      }, limits.closeGraceMs ?? UPLOAD_CLOSE_GRACE_MS)
    }

    /** Settles the body with a refusal, drops the buffer and switches to discarding the rest. */
    function refuse(error: unknown): void {
      if (settled) return
      settled = true
      chunks.length = 0
      req.removeListener('data', onData)
      req.resume()
      reject(error)
    }
    /** The request is over (ended, closed or destroyed): nothing of it is kept or awaited. */
    function finish(): void {
      over = true
      if (timer !== undefined) clearTimeout(timer)
      timer = undefined
      req.removeListener('data', onData)
      req.removeListener('end', onEnd)
      req.removeListener('close', onClose)
      req.removeListener('error', onError)
      finishDrain()
    }

    if (!buffer) {
      settled = true
      resolve(Buffer.alloc(0))
      req.resume()
    } else if (declared === null) {
      refuse(uploadLengthInvalid())
    } else if (declared !== undefined && declared > limits.maxBytes) {
      refuse(uploadTooLarge())
    } else {
      req.on('data', onData)
    }
    req.on('end', onEnd)
    req.on('close', onClose)
    req.on('error', onError)
    timer = setTimeout(onDeadline, limits.deadlineMs)
  })
  return { body, drained }
}
