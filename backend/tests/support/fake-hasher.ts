import type { PasswordHasher, VerifyResult } from '../../src/auth/password.js'
import { createWorkLimiter } from '../../src/auth/workLimiter.js'

export interface FakeHasher extends PasswordHasher {
  readonly calls: { hash: number; verify: number; dummy: number }
}

/**
 * Deterministic, instant stand-in for scrypt in service and router tests:
 * the "hash" is a reversible marker so tests can assert what was stored
 * without running a key derivation. Verification semantics (match,
 * mismatch, invalid format) mirror the real hasher's contract.
 */
export function createFakeHasher(): FakeHasher {
  const calls = { hash: 0, verify: 0, dummy: 0 }
  return {
    calls,
    limiter: createWorkLimiter({ maxConcurrent: 1, maxQueued: 100, retryAfterSeconds: 1 }),
    async hash(password) {
      calls.hash += 1
      return `$fake$${Buffer.from(password, 'utf8').toString('base64url')}`
    },
    async verify(stored, password): Promise<VerifyResult> {
      calls.verify += 1
      if (!stored.startsWith('$fake$')) return 'invalid_hash'
      return stored === `$fake$${Buffer.from(password, 'utf8').toString('base64url')}` ? 'match' : 'mismatch'
    },
    async verifyDummy() {
      calls.dummy += 1
    },
  }
}
