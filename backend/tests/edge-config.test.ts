import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  EDGE_ENV_VARIABLES,
  EDGE_KEY_HEADER,
  EDGE_OFF,
  EDGE_PROTECTION_MODES,
  EDGE_SECRET_MAX_LENGTH,
  EDGE_SECRET_MIN_DISTINCT,
  EDGE_SECRET_MIN_LENGTH,
  isWellFormedEdgeSecret,
  parseEdgeEnv,
} from '../src/config/edge.js'
import { EnvValidationError } from '../src/config/env.js'

/** 64 hex characters, the shape of `openssl rand -hex 32` (a fixed test value, never a real secret). */
export const TEST_EDGE_SECRET = '3f9a1c7e5b2d8046a9e1f3c5d7b9024681357a9bcdef0123456789abcdef0123'
export const TEST_EDGE_SECRET_PREVIOUS = 'b7e2d9c4a1f6083e5d2c9b7a4f1e6d3c8b5a2f9e6d3c0b7a4f1e8d5c2b9a6f3e'

function failure(source: Record<string, string | undefined>, nodeEnv: 'development' | 'test' | 'production' = 'production'): EnvValidationError {
  try {
    parseEdgeEnv(source, nodeEnv)
  } catch (error) {
    if (error instanceof EnvValidationError) return error
    throw error
  }
  assert.fail('expected EnvValidationError')
}

const variables = (error: EnvValidationError) => error.issues.map((issue) => issue.variable).sort()

describe('parseEdgeEnv', () => {
  it('publishes its variable names, modes and header', () => {
    assert.deepEqual(EDGE_ENV_VARIABLES, ['EDGE_PROTECTION', 'EDGE_SHARED_SECRET', 'EDGE_SHARED_SECRET_PREVIOUS'])
    assert.deepEqual(EDGE_PROTECTION_MODES, ['off', 'observe', 'enforce'])
    assert.equal(EDGE_KEY_HEADER, 'x-upliftra-edge-key')
    assert.equal(EDGE_SECRET_MIN_LENGTH, 32)
    assert.equal(EDGE_SECRET_MAX_LENGTH, 256)
    assert.equal(EDGE_SECRET_MIN_DISTINCT, 10)
  })

  it('defaults to off outside production and requires an explicit mode in production', () => {
    assert.deepEqual(parseEdgeEnv({}, 'development'), EDGE_OFF)
    assert.deepEqual(parseEdgeEnv({}, 'test'), EDGE_OFF)
    const error = failure({})
    assert.deepEqual(variables(error), ['EDGE_PROTECTION'])
    assert.match(error.issues[0]!.message, /must be set explicitly in production/)
    assert.deepEqual(variables(failure({ EDGE_PROTECTION: 'on' })), ['EDGE_PROTECTION'])
    assert.deepEqual(variables(failure({ EDGE_PROTECTION: 'Enforce', EDGE_SHARED_SECRET: TEST_EDGE_SECRET })), ['EDGE_PROTECTION'])
  })

  it('never turns protection on without a well-formed secret (fail-closed)', () => {
    for (const mode of ['observe', 'enforce'] as const) {
      const missing = failure({ EDGE_PROTECTION: mode })
      assert.deepEqual(variables(missing), ['EDGE_SHARED_SECRET'])
      assert.match(missing.issues[0]!.message, /is required when EDGE_PROTECTION is observe or enforce/)
      assert.deepEqual(variables(failure({ EDGE_PROTECTION: mode, EDGE_SHARED_SECRET: '   ' })), ['EDGE_SHARED_SECRET'])
      assert.deepEqual(variables(failure({ EDGE_PROTECTION: mode, EDGE_SHARED_SECRET: 'short' }, 'development')), ['EDGE_SHARED_SECRET'])
    }
  })

  it('accepts a 64-hex secret, keeps the current one first and the previous one second', () => {
    assert.deepEqual(parseEdgeEnv({ EDGE_PROTECTION: 'enforce', EDGE_SHARED_SECRET: TEST_EDGE_SECRET }, 'production'), {
      mode: 'enforce',
      secrets: [TEST_EDGE_SECRET],
    })
    assert.deepEqual(
      parseEdgeEnv({ EDGE_PROTECTION: 'observe', EDGE_SHARED_SECRET: ` ${TEST_EDGE_SECRET} `, EDGE_SHARED_SECRET_PREVIOUS: TEST_EDGE_SECRET_PREVIOUS }, 'production'),
      { mode: 'observe', secrets: [TEST_EDGE_SECRET, TEST_EDGE_SECRET_PREVIOUS] },
    )
  })

  it('validates a secret by shape only and never echoes it', () => {
    const cases: Array<[string, boolean]> = [
      [TEST_EDGE_SECRET, true],
      ['a'.repeat(32), false], // one distinct character
      ['abcdefghij'.repeat(3) + 'ab', true], // 32 chars, 10 distinct
      ['abcdefghi'.repeat(4), false], // 36 chars, 9 distinct
      ['x'.repeat(31) + 'abcdefghij', true],
      ['$EDGE_SHARED_SECRET_0123456789abcdefghij', false], // an unexpanded Vercel placeholder
      [`${TEST_EDGE_SECRET.slice(0, 20)} ${TEST_EDGE_SECRET.slice(21)}`, false], // a space
      [`${TEST_EDGE_SECRET.slice(0, 20)},${TEST_EDGE_SECRET.slice(21)}`, false], // a comma
      [`${TEST_EDGE_SECRET.slice(0, 20)}é${TEST_EDGE_SECRET.slice(21)}`, false], // non-ASCII
      ['0123456789abcdef'.repeat(16), true], // exactly 256
      ['0123456789abcdef'.repeat(16) + '0', false], // 257
      ['0123456789abcdef0123456789abcde', false], // 31
    ]
    for (const [value, expected] of cases) assert.equal(isWellFormedEdgeSecret(value), expected, JSON.stringify(value.slice(0, 12)))

    const error = failure({ EDGE_PROTECTION: 'enforce', EDGE_SHARED_SECRET: 'a'.repeat(40) })
    assert.deepEqual(variables(error), ['EDGE_SHARED_SECRET'])
    assert.ok(!error.message.includes('aaaa') && !error.issues[0]!.message.includes('aaaa'), 'the value never appears')
    assert.match(error.issues[0]!.message, /distinct characters/)
  })

  it('validates the previous secret and refuses one equal to the current', () => {
    assert.deepEqual(
      variables(failure({ EDGE_PROTECTION: 'enforce', EDGE_SHARED_SECRET: TEST_EDGE_SECRET, EDGE_SHARED_SECRET_PREVIOUS: TEST_EDGE_SECRET })),
      ['EDGE_SHARED_SECRET_PREVIOUS'],
    )
    assert.deepEqual(
      variables(failure({ EDGE_PROTECTION: 'enforce', EDGE_SHARED_SECRET: TEST_EDGE_SECRET, EDGE_SHARED_SECRET_PREVIOUS: 'short' })),
      ['EDGE_SHARED_SECRET_PREVIOUS'],
    )
  })

  it('allows the secrets to be present while off, so the staged activation can set them first', () => {
    assert.deepEqual(parseEdgeEnv({ EDGE_PROTECTION: 'off', EDGE_SHARED_SECRET: TEST_EDGE_SECRET }, 'production'), EDGE_OFF)
    // A malformed value is still reported, so a typo is found before the switch to observe.
    assert.deepEqual(variables(failure({ EDGE_PROTECTION: 'off', EDGE_SHARED_SECRET: 'short' })), ['EDGE_SHARED_SECRET'])
  })

  it('reports every issue at once', () => {
    assert.deepEqual(variables(failure({ EDGE_PROTECTION: 'maybe', EDGE_SHARED_SECRET: 'short', EDGE_SHARED_SECRET_PREVIOUS: 'short' })), [
      'EDGE_PROTECTION',
      'EDGE_SHARED_SECRET',
      'EDGE_SHARED_SECRET_PREVIOUS',
    ])
  })
})
