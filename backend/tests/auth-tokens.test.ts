import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { describe, it } from 'node:test'
import { generateToken, hashToken, parseToken, TOKEN_ENCODED_LENGTH, TOKEN_PATTERN } from '../src/auth/tokens.js'

describe('opaque tokens', () => {
  it('generates 32 random bytes as 43 base64url characters with a 32-byte SHA-256', () => {
    const token = generateToken()
    assert.equal(token.raw.length, TOKEN_ENCODED_LENGTH)
    assert.match(token.raw, TOKEN_PATTERN)
    assert.equal(token.hash.length, 32)
    assert.deepEqual(token.hash, createHash('sha256').update(Buffer.from(token.raw, 'base64url')).digest())
    assert.notEqual(generateToken().raw, token.raw)
  })

  it('uses the injected random source and refuses a short one', () => {
    const token = generateToken((n) => Buffer.alloc(n, 0xab))
    assert.equal(token.raw, Buffer.alloc(32, 0xab).toString('base64url'))
    assert.throws(() => generateToken(() => Buffer.alloc(16)), RangeError)
  })

  it('parses only the canonical encoding', () => {
    const { raw } = generateToken()
    assert.equal(parseToken(raw), raw)
    assert.equal(parseToken(raw + '='), undefined)
    assert.equal(parseToken(raw.slice(0, 42)), undefined)
    assert.equal(parseToken(raw + 'A'), undefined)
    assert.equal(parseToken(raw.replace(/./, '+')), undefined)
    assert.equal(parseToken(42), undefined)
    assert.equal(parseToken(undefined), undefined)
    // Non-canonical trailing bits: the last character of 43 encodes only 2 payload bits.
    const nonCanonical = raw.slice(0, 42) + (raw.endsWith('B') ? 'C' : 'B')
    const canonical = Buffer.from(nonCanonical, 'base64url').toString('base64url') === nonCanonical
    if (!canonical) assert.equal(parseToken(nonCanonical), undefined)
  })

  it('hashes deterministically', () => {
    const { raw, hash } = generateToken()
    assert.deepEqual(hashToken(raw), hash)
    assert.notDeepEqual(hashToken(generateToken().raw), hash)
  })
})
