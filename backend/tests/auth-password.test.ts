import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createPasswordBlocklist } from '../src/auth/blocklist.js'
import { COMMON_PASSWORDS } from '../src/auth/commonPasswords.js'
import {
  checkPasswordPolicy,
  createScryptHasher,
  formatPhc,
  normalizePassword,
  parsePhc,
  scryptMemoryRequirement,
  type ScryptFunction,
} from '../src/auth/password.js'
import { ALLOWED_SCRYPT_PARAMS, HASHING_LIMITS, PASSWORD_POLICY, SCRYPT_PARAMS } from '../src/auth/policy.js'
import { createWorkLimiter } from '../src/auth/workLimiter.js'
import { isAppError } from '../src/lib/errors.js'

const GOOD = 'correct horse battery stapler 42'
/** Non-repeating, non-sequential filler of a given code-point length. */
const varied = (length: number) => Array.from({ length }, (_, i) => String.fromCharCode(97 + ((i * 7) % 26))).join('')
const EMOJI = ['😀', '🚀', '🌍', '🎉', '🐘']
const variedEmoji = (length: number) => Array.from({ length }, (_, i) => EMOJI[i % EMOJI.length]).join('')

describe('password policy', () => {
  it('accepts a 15-code-point passphrase with spaces and no composition rules', () => {
    const result = checkPasswordPolicy('fifteen chars x')
    assert.equal(result.ok, true)
    assert.equal(checkPasswordPolicy('ALLLOWERCASEWORDS').ok, true)
    assert.equal(checkPasswordPolicy('123456789012345x').ok, true)
  })

  it('counts code points after NFC, not UTF-16 units or bytes', () => {
    // 14 code points: e + combining acute composes to one code point under NFC.
    const decomposed = 'cafe\u0301 passphrase'
    assert.equal(decomposed.length, 16)
    assert.equal(Array.from(decomposed.normalize('NFC')).length, 15)
    assert.equal(checkPasswordPolicy(decomposed).ok, true)
    // Astral characters are one code point each though two UTF-16 units.
    const astral = variedEmoji(14)
    assert.equal(astral.length, 28)
    const short = checkPasswordPolicy(astral)
    assert.deepEqual(short, { ok: false, reason: 'too_short' })
    assert.equal(checkPasswordPolicy(variedEmoji(15)).ok, true)
  })

  it('normalises to NFC so equivalent inputs hash identically', () => {
    const composed = 'café passphrase!'
    const decomposed = 'cafe\u0301 passphrase!'
    assert.notEqual(composed, decomposed)
    assert.equal(normalizePassword(composed), normalizePassword(decomposed))
    const a = checkPasswordPolicy(composed)
    const b = checkPasswordPolicy(decomposed)
    assert.ok(a.ok && b.ok)
    assert.equal(a.normalized, b.normalized)
  })

  it('rejects below 15 and above 128 code points, and over-long raw input cheaply', () => {
    assert.deepEqual(checkPasswordPolicy(varied(14)), { ok: false, reason: 'too_short' })
    assert.equal(checkPasswordPolicy(varied(128)).ok, true)
    assert.deepEqual(checkPasswordPolicy(varied(129)), { ok: false, reason: 'too_long' })
    assert.deepEqual(checkPasswordPolicy(varied(PASSWORD_POLICY.maxRawLength + 1)), { ok: false, reason: 'too_long' })
  })

  it('enforces the explicit UTF-8 byte bound without truncating', () => {
    // 128 four-byte code points = 512 bytes: the maximum, accepted whole.
    const maximal = variedEmoji(128)
    assert.equal(Buffer.byteLength(maximal, 'utf8'), PASSWORD_POLICY.maxUtf8Bytes)
    const result = checkPasswordPolicy(maximal)
    assert.ok(result.ok)
    assert.equal(result.normalized, maximal)
    assert.equal(result.normalized.length, maximal.length)
  })

  it('rejects control characters but allows other scripts', () => {
    assert.deepEqual(checkPasswordPolicy('tab\tseparated passphrase'), { ok: false, reason: 'control_characters' })
    assert.deepEqual(checkPasswordPolicy('nul\u0000inside passphrase'), { ok: false, reason: 'control_characters' })
    assert.equal(checkPasswordPolicy('这个密码短语足够长了吧十五个字').ok, true)
    assert.equal(checkPasswordPolicy('یہ ایک کافی لمبا پاس جملہ ہے').ok, true)
  })

  it('blocks common entries case-insensitively and with spaces removed', () => {
    assert.deepEqual(checkPasswordPolicy('PasswordPassword'), { ok: false, reason: 'common' })
    assert.deepEqual(checkPasswordPolicy('correct horse battery staple'), { ok: false, reason: 'common' })
    assert.deepEqual(checkPasswordPolicy('qwertyuiopasdfghjkl'), { ok: false, reason: 'common' })
  })

  it('blocks product terms, the e-mail address, its local part and the display name', () => {
    assert.deepEqual(checkPasswordPolicy('my Upliftra passphrase'), { ok: false, reason: 'contains_product' })
    const context = { email: 'anita.khan@example.test', displayName: 'Anita Khan' }
    assert.deepEqual(checkPasswordPolicy('anita.khan@example.test!', context), { ok: false, reason: 'contains_email' })
    assert.deepEqual(checkPasswordPolicy('xx Anita rest of it', context), { ok: false, reason: 'contains_email' })
    assert.deepEqual(checkPasswordPolicy('xx KHAN more words here', context), { ok: false, reason: 'contains_email' })
    assert.deepEqual(checkPasswordPolicy('loves the colour green', { displayName: 'Green Lantern' }), { ok: false, reason: 'contains_name' })
    assert.equal(checkPasswordPolicy('loves the colour green', { email: 'bo@example.test', displayName: 'Bo Li' }).ok, true)
  })

  it('blocks repetition and sequences', () => {
    assert.deepEqual(checkPasswordPolicy('aaaaaaaaaaaaaaaa'), { ok: false, reason: 'repetition' })
    assert.deepEqual(checkPasswordPolicy('abababababababab'), { ok: false, reason: 'repetition' })
    assert.deepEqual(checkPasswordPolicy('abcdabcdabcdabcd'), { ok: false, reason: 'repetition' })
    assert.deepEqual(checkPasswordPolicy('abcdefghijklmnopq'), { ok: false, reason: 'common' })
    assert.deepEqual(checkPasswordPolicy('bcdefghijklmnopq'), { ok: false, reason: 'sequence' })
    assert.deepEqual(checkPasswordPolicy('zyxwvutsrqponmlk'), { ok: false, reason: 'sequence' })
    assert.deepEqual(checkPasswordPolicy('123456789012345'), { ok: false, reason: 'common' })
    assert.equal(checkPasswordPolicy('2345678901234567').ok, true, 'a wrap from 9 to 0 is not a strict sequence; the common list covers it')
  })

  it('ships a curated list whose entries all meet the minimum length', () => {
    assert.ok(COMMON_PASSWORDS.length >= 100)
    for (const entry of COMMON_PASSWORDS) assert.ok(Array.from(entry).length >= PASSWORD_POLICY.minCodePoints, entry)
    assert.equal(new Set(COMMON_PASSWORDS).size, COMMON_PASSWORDS.length, 'duplicate entry')
  })

  it('accepts a custom list for the mechanism', () => {
    const blocklist = createPasswordBlocklist(['Custom Blocked Phrase'])
    assert.equal(blocklist.check('custom blocked phrase'), 'common')
    assert.equal(blocklist.check(GOOD), undefined)
  })
})

describe('PHC format', () => {
  const salt = Buffer.alloc(16, 1)
  const key = Buffer.alloc(32, 2)

  it('round-trips the approved parameters', () => {
    const phc = formatPhc({ ...SCRYPT_PARAMS, salt, key })
    assert.match(phc, /^\$scrypt\$ln=17,r=8,p=1\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$/)
    assert.ok(!phc.split('$').slice(3).join('$').includes('='), 'salt and hash fields are unpadded')
    const parsed = parsePhc(phc)
    assert.ok(parsed)
    assert.deepEqual(parsed, { ln: 17, r: 8, p: 1, salt, key })
    assert.ok(phc.length <= 512)
  })

  it('refuses parameters outside the allowlist before any derivation', () => {
    assert.deepEqual(ALLOWED_SCRYPT_PARAMS, [{ ln: 17, r: 8, p: 1 }])
    assert.equal(parsePhc(formatPhc({ ln: 14, r: 8, p: 1, salt, key })), undefined)
    assert.equal(parsePhc(formatPhc({ ln: 17, r: 16, p: 1, salt, key })), undefined)
    assert.equal(parsePhc(formatPhc({ ln: 17, r: 8, p: 2, salt, key })), undefined)
    assert.equal(parsePhc(formatPhc({ ln: 20, r: 8, p: 1, salt, key })), undefined)
  })

  it('refuses wrong field layout, sizes and non-canonical base64', () => {
    const good = formatPhc({ ...SCRYPT_PARAMS, salt, key })
    assert.equal(parsePhc(good.replace('$scrypt$', '$argon2id$')), undefined)
    assert.equal(parsePhc(good + '$extra'), undefined)
    assert.equal(parsePhc(formatPhc({ ...SCRYPT_PARAMS, salt: Buffer.alloc(8, 1), key })), undefined)
    assert.equal(parsePhc(formatPhc({ ...SCRYPT_PARAMS, salt, key: Buffer.alloc(64, 2) })), undefined)
    assert.equal(parsePhc(good + '='), undefined)
    assert.equal(parsePhc(good.slice(0, -1) + '!'), undefined)
    assert.equal(parsePhc('x'.repeat(600)), undefined)
    assert.equal(parsePhc(''), undefined)
  })
})

describe('scrypt hasher', () => {
  it('keeps maxmem explicitly above the 128 * N * r requirement', () => {
    const required = scryptMemoryRequirement(SCRYPT_PARAMS.ln, SCRYPT_PARAMS.r)
    assert.equal(required, 128 * 2 ** 17 * 8)
    assert.ok(SCRYPT_PARAMS.maxmem > required)
    assert.equal(SCRYPT_PARAMS.saltBytes, 16)
    assert.equal(SCRYPT_PARAMS.keyBytes, 32)
  })

  it('hashes with the native scrypt and verifies a round trip', async () => {
    const hasher = createScryptHasher()
    const stored = await hasher.hash(GOOD)
    const parsed = parsePhc(stored)
    assert.ok(parsed)
    assert.equal(parsed.ln, 17)
    assert.equal(await hasher.verify(stored, GOOD), 'match')
    assert.equal(await hasher.verify(stored, GOOD + '!'), 'mismatch')
    const again = await hasher.hash(GOOD)
    assert.notEqual(again, stored, 'salt must be random')
  })

  it('reports an unaccepted stored format without deriving', async () => {
    let derivations = 0
    const scrypt: ScryptFunction = async () => {
      derivations += 1
      return Buffer.alloc(32, 7)
    }
    const hasher = createScryptHasher({ scrypt })
    assert.equal(await hasher.verify('$argon2id$v=19$m=65536,t=3,p=4$c2FsdA$aGFzaA', GOOD), 'invalid_hash')
    assert.equal(await hasher.verify('not a hash', GOOD), 'invalid_hash')
    assert.equal(derivations, 0)
  })

  it('passes the approved parameters and maxmem to scrypt', async () => {
    const seen: unknown[] = []
    const scrypt: ScryptFunction = async (_password, _salt, keylen, options) => {
      seen.push({ keylen, options })
      return Buffer.alloc(keylen, 9)
    }
    const hasher = createScryptHasher({ scrypt, random: (n) => Buffer.alloc(n, 3) })
    await hasher.hash(GOOD)
    assert.deepEqual(seen, [{ keylen: 32, options: { N: 131072, r: 8, p: 1, maxmem: SCRYPT_PARAMS.maxmem } }])
  })

  it('performs an equal-cost dummy derivation for unknown accounts', async () => {
    const calls: Array<{ salt: string; options: unknown }> = []
    const scrypt: ScryptFunction = async (_password, salt, keylen, options) => {
      calls.push({ salt: salt.toString('hex'), options })
      return Buffer.alloc(keylen, 1)
    }
    const hasher = createScryptHasher({ scrypt })
    await hasher.verifyDummy('whatever the client typed')
    await hasher.verifyDummy('another attempt')
    // One derivation builds the dummy hash, then one per verification.
    assert.equal(calls.length, 3)
    assert.equal(new Set(calls.map((c) => c.salt)).size, 1)
    assert.deepEqual(calls[1]!.options, { N: 131072, r: 8, p: 1, maxmem: SCRYPT_PARAMS.maxmem })
  })

  it('bounds concurrent and queued derivations and answers 503 beyond them', async () => {
    const pending: Array<() => void> = []
    const scrypt: ScryptFunction = (_p, _s, keylen) =>
      new Promise((resolve) => {
        pending.push(() => resolve(Buffer.alloc(keylen, 4)))
      })
    const limiter = createWorkLimiter({ maxConcurrent: 1, maxQueued: 1, retryAfterSeconds: 2 })
    const hasher = createScryptHasher({ scrypt, limiter })
    const first = hasher.hash('first passphrase here')
    const second = hasher.hash('second passphrase here')
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(limiter.running, 1)
    assert.equal(limiter.queued, 1)
    await assert.rejects(hasher.hash('third passphrase here'), (error: unknown) => {
      assert.ok(isAppError(error))
      assert.equal(error.code, 'SERVER_BUSY')
      assert.equal(error.statusCode, 503)
      assert.deepEqual(error.headers, { 'Retry-After': '2' })
      return true
    })
    pending.shift()!()
    await first
    await new Promise((resolve) => setImmediate(resolve))
    pending.shift()!()
    await second
    assert.equal(limiter.running, 0)
    assert.equal(limiter.queued, 0)
    assert.deepEqual(HASHING_LIMITS, { maxConcurrent: 2, maxQueued: 16, retryAfterSeconds: 2 })
  })
})
