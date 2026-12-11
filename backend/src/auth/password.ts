import { randomBytes, scrypt as scryptCallback, timingSafeEqual, type ScryptOptions } from 'node:crypto'
import { promisify } from 'node:util'
import { PASSWORD_HASH_MAX_LENGTH } from '../db/constants.js'
import { createPasswordBlocklist, type BlockReason, type PasswordBlocklist, type PasswordContext } from './blocklist.js'
import { ALLOWED_SCRYPT_PARAMS, HASHING_LIMITS, PASSWORD_POLICY, SCRYPT_PARAMS } from './policy.js'
import { createWorkLimiter, type WorkLimiter } from './workLimiter.js'

/* ------------------------------------------------------------------------ */
/* Policy                                                                    */
/* ------------------------------------------------------------------------ */

export type PasswordRejection =
  | 'too_short'
  | 'too_long'
  | 'too_many_bytes'
  | 'control_characters'
  | BlockReason

export type PasswordCheck =
  | { readonly ok: true; readonly normalized: string }
  | { readonly ok: false; readonly reason: PasswordRejection }

/** Generic, value-free wording for each rejection, safe to return to a client. */
export const PASSWORD_REJECTION_MESSAGES: Readonly<Record<PasswordRejection, string>> = {
  too_short: `must be at least ${PASSWORD_POLICY.minCodePoints} characters long`,
  too_long: `must be at most ${PASSWORD_POLICY.maxCodePoints} characters long`,
  too_many_bytes: 'is too long',
  control_characters: 'must not contain control characters',
  common: 'is too common; choose a longer or less predictable passphrase',
  repetition: 'repeats the same characters; choose a less predictable passphrase',
  sequence: 'is a simple sequence; choose a less predictable passphrase',
  contains_email: 'must not contain your e-mail address',
  contains_name: 'must not contain your name',
  contains_product: 'must not contain the product name',
}

/** C0 and C1 control characters and DEL. Ordinary spaces and any printable script are allowed. */
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f]/u

/** NFC so that visually identical input always hashes to the same bytes. */
export function normalizePassword(raw: string): string {
  return raw.normalize('NFC')
}

/**
 * Applies the approved new-password rules in order: length in code points
 * (15..128 after NFC), explicit UTF-8 byte bound (never truncated), no
 * control characters, then the offline blocklist with the caller's context.
 * Spaces and passphrases are allowed; there are no composition rules.
 */
export function checkPasswordPolicy(
  raw: string,
  context: PasswordContext = {},
  blocklist: PasswordBlocklist = defaultBlocklist,
): PasswordCheck {
  if (raw.length > PASSWORD_POLICY.maxRawLength) return { ok: false, reason: 'too_long' }
  const normalized = normalizePassword(raw)
  const codePoints = Array.from(normalized).length
  if (codePoints < PASSWORD_POLICY.minCodePoints) return { ok: false, reason: 'too_short' }
  if (codePoints > PASSWORD_POLICY.maxCodePoints) return { ok: false, reason: 'too_long' }
  if (Buffer.byteLength(normalized, 'utf8') > PASSWORD_POLICY.maxUtf8Bytes) return { ok: false, reason: 'too_many_bytes' }
  if (CONTROL_CHARACTERS.test(normalized)) return { ok: false, reason: 'control_characters' }
  const blocked = blocklist.check(normalized, context)
  if (blocked) return { ok: false, reason: blocked }
  return { ok: true, normalized }
}

const defaultBlocklist = createPasswordBlocklist()

/* ------------------------------------------------------------------------ */
/* PHC string format: $scrypt$ln=17,r=8,p=1$<salt b64>$<key b64>            */
/* ------------------------------------------------------------------------ */

export interface ParsedPhc {
  readonly ln: number
  readonly r: number
  readonly p: number
  readonly salt: Buffer
  readonly key: Buffer
}

/** PHC uses unpadded standard base64 for the salt and hash fields. */
const B64 = '[A-Za-z0-9+/]+'
const PHC_PATTERN = new RegExp(`^\\$scrypt\\$ln=(\\d{1,2}),r=(\\d{1,3}),p=(\\d{1,3})\\$(${B64})\\$(${B64})$`)

function b64Encode(bytes: Buffer): string {
  return bytes.toString('base64').replace(/=+$/, '')
}

function b64Decode(text: string): Buffer | undefined {
  const bytes = Buffer.from(text, 'base64')
  return b64Encode(bytes) === text ? bytes : undefined
}

export function formatPhc(parsed: ParsedPhc): string {
  return `$scrypt$ln=${parsed.ln},r=${parsed.r},p=${parsed.p}$${b64Encode(parsed.salt)}$${b64Encode(parsed.key)}`
}

/**
 * Strict parser: exact field layout, canonical base64, salt and key of the
 * approved sizes, and a parameter set from `ALLOWED_SCRYPT_PARAMS`. A stored
 * hash that fails any rule is treated as "no valid credential" by the
 * verifier; it is never passed to scrypt.
 */
export function parsePhc(value: string): ParsedPhc | undefined {
  if (value.length > PASSWORD_HASH_MAX_LENGTH) return undefined
  const match = PHC_PATTERN.exec(value)
  if (!match) return undefined
  const ln = Number(match[1])
  const r = Number(match[2])
  const p = Number(match[3])
  if (!ALLOWED_SCRYPT_PARAMS.some((set) => set.ln === ln && set.r === r && set.p === p)) return undefined
  const salt = b64Decode(match[4]!)
  const key = b64Decode(match[5]!)
  if (!salt || !key) return undefined
  if (salt.length !== SCRYPT_PARAMS.saltBytes || key.length !== SCRYPT_PARAMS.keyBytes) return undefined
  return { ln, r, p, salt, key }
}

/* ------------------------------------------------------------------------ */
/* Hasher                                                                    */
/* ------------------------------------------------------------------------ */

export type VerifyResult = 'match' | 'mismatch' | 'invalid_hash'

export interface PasswordHasher {
  /** Hashes an already policy-checked, NFC-normalised password. */
  hash(password: string): Promise<string>
  /** Verifies against a stored PHC string. `invalid_hash` means the stored value failed `parsePhc`. */
  verify(stored: string, password: string): Promise<VerifyResult>
  /**
   * Performs one verification of equal cost against a fixed dummy hash and
   * discards the result. Used when no account (or no credential) exists so
   * the unknown-address path does the same work as the known-address path.
   * This narrows, but does not eliminate, timing differences: database
   * round trips and scheduling still vary. No stronger claim is made.
   */
  verifyDummy(password: string): Promise<void>
  readonly limiter: WorkLimiter
}

export type ScryptFunction = (password: string, salt: Buffer, keylen: number, options: ScryptOptions) => Promise<Buffer>

export interface CreateHasherOptions {
  readonly random?: (size: number) => Buffer
  readonly scrypt?: ScryptFunction
  readonly limiter?: WorkLimiter
}

const nativeScrypt = promisify(scryptCallback) as unknown as ScryptFunction

/** Minimum `maxmem` scrypt needs for the configured parameters (128 * N * r), used by tests and the guard below. */
export function scryptMemoryRequirement(ln: number, r: number): number {
  return 128 * 2 ** ln * r
}

export function createScryptHasher({ random = randomBytes, scrypt = nativeScrypt, limiter }: CreateHasherOptions = {}): PasswordHasher {
  if (SCRYPT_PARAMS.maxmem <= scryptMemoryRequirement(SCRYPT_PARAMS.ln, SCRYPT_PARAMS.r)) {
    throw new RangeError('SCRYPT_PARAMS.maxmem must exceed 128 * N * r')
  }
  const work = limiter ?? createWorkLimiter(HASHING_LIMITS)

  function derive(password: string, salt: Buffer, params: { ln: number; r: number; p: number }): Promise<Buffer> {
    return work.run(() =>
      scrypt(password, salt, SCRYPT_PARAMS.keyBytes, {
        N: 2 ** params.ln,
        r: params.r,
        p: params.p,
        maxmem: SCRYPT_PARAMS.maxmem,
      }),
    )
  }

  let dummy: Promise<ParsedPhc> | undefined
  function dummyHash(): Promise<ParsedPhc> {
    if (!dummy) {
      const salt = Buffer.alloc(SCRYPT_PARAMS.saltBytes, 0x5a)
      dummy = derive('upliftra-dummy-credential-for-unknown-accounts', salt, SCRYPT_PARAMS).then((key) => ({
        ln: SCRYPT_PARAMS.ln,
        r: SCRYPT_PARAMS.r,
        p: SCRYPT_PARAMS.p,
        salt,
        key,
      }))
      dummy.catch(() => {
        dummy = undefined
      })
    }
    return dummy
  }

  return {
    limiter: work,
    async hash(password) {
      const salt = random(SCRYPT_PARAMS.saltBytes)
      if (salt.length !== SCRYPT_PARAMS.saltBytes) throw new RangeError('random source returned the wrong number of bytes')
      const key = await derive(password, salt, SCRYPT_PARAMS)
      return formatPhc({ ...SCRYPT_PARAMS, salt, key })
    },
    async verify(stored, password) {
      const parsed = parsePhc(stored)
      if (!parsed) return 'invalid_hash'
      const key = await derive(password, parsed.salt, parsed)
      return key.length === parsed.key.length && timingSafeEqual(key, parsed.key) ? 'match' : 'mismatch'
    },
    async verifyDummy(password) {
      const parsed = await dummyHash()
      const key = await derive(password, parsed.salt, parsed)
      timingSafeEqual(key, parsed.key)
    },
  }
}
