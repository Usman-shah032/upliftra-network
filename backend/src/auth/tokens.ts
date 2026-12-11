import { createHash, randomBytes } from 'node:crypto'
import { TOKEN_HASH_BYTES } from '../db/constants.js'

/** Raw token entropy: 32 bytes (256 bits), encoded as 43 base64url characters. */
export const TOKEN_BYTES = 32
export const TOKEN_ENCODED_LENGTH = 43
export const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/

export interface IssuedToken {
  /** Base64url string that travels in a link or cookie; never stored or logged. */
  readonly raw: string
  /** SHA-256 of the raw bytes; the only form that reaches the database. */
  readonly hash: Buffer
}

export type RandomBytes = (size: number) => Buffer

/**
 * Generates an opaque token. The same shape serves registration links,
 * password-reset links and session cookies; what differs is only where the
 * hash is stored and for how long.
 */
export function generateToken(random: RandomBytes = randomBytes): IssuedToken {
  const bytes = random(TOKEN_BYTES)
  if (bytes.length !== TOKEN_BYTES) throw new RangeError('random source returned the wrong number of bytes')
  const raw = bytes.toString('base64url')
  return { raw, hash: hashTokenBytes(bytes) }
}

/**
 * Strict parser for a token received from a client. Accepts exactly the
 * canonical encoding of 32 bytes: fixed length, base64url alphabet, no
 * padding, and the trailing bits of the last character must be zero (so two
 * strings can never decode to the same bytes). Anything else is `undefined`.
 */
export function parseToken(value: unknown): string | undefined {
  if (typeof value !== 'string' || !TOKEN_PATTERN.test(value)) return undefined
  const bytes = Buffer.from(value, 'base64url')
  if (bytes.length !== TOKEN_BYTES) return undefined
  if (bytes.toString('base64url') !== value) return undefined
  return value
}

/** SHA-256 of a parsed token, as stored in `token_hash` columns. */
export function hashToken(raw: string): Buffer {
  return hashTokenBytes(Buffer.from(raw, 'base64url'))
}

function hashTokenBytes(bytes: Buffer): Buffer {
  const digest = createHash('sha256').update(bytes).digest()
  if (digest.length !== TOKEN_HASH_BYTES) throw new RangeError('unexpected digest length')
  return digest
}
