import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { EnvValidationError } from '../src/config/env.js'
import { createNoneStorage } from '../src/storage/none.js'
import { createObjectStorage, parseStorageEnv, STORAGE_ENV_VARIABLES, type StorageHttpTransport } from '../src/storage/index.js'
import { StorageError } from '../src/storage/types.js'
import { offlineGuard } from './helpers.js'

/**
 * Object storage configuration: explicit variables only, exact shapes, no
 * provider fallback, nothing configured means the explicit "none" provider
 * outside production. Every value below is a shape, never a credential.
 */

const URL_OK = 'https://abcdefghijklmnopqrst.supabase.co'
const KEY_OK = `sb_secret_${'a'.repeat(40)}`
const BUCKET_OK = 'profile-pictures'
const VALID = { STORAGE_PROVIDER: 'supabase', SUPABASE_STORAGE_URL: URL_OK, SUPABASE_STORAGE_KEY: KEY_OK, STORAGE_BUCKET: BUCKET_OK }

function issues(run: () => unknown): string[] {
  try {
    run()
  } catch (error) {
    assert.ok(error instanceof EnvValidationError, 'an EnvValidationError')
    return error.issues.map((issue) => issue.variable)
  }
  assert.fail('expected an EnvValidationError')
}

function messagesOf(run: () => unknown): string[] {
  try {
    run()
  } catch (error) {
    assert.ok(error instanceof EnvValidationError)
    return [error.message, ...error.issues.map((issue) => issue.message)]
  }
  assert.fail('expected an EnvValidationError')
}

describe('parseStorageEnv', () => {
  it('runs under the offline network guard', () => {
    assert.equal(offlineGuard().installed, true)
  })

  it('names exactly the four storage variables and reads nothing else', () => {
    assert.deepEqual([...STORAGE_ENV_VARIABLES], ['STORAGE_PROVIDER', 'SUPABASE_STORAGE_URL', 'SUPABASE_STORAGE_KEY', 'STORAGE_BUCKET'])
  })

  it('means "none" when unset or blank outside production, and accepts an explicit none', () => {
    for (const nodeEnv of ['development', 'test'] as const) {
      assert.deepEqual(parseStorageEnv({}, nodeEnv), { provider: 'none' })
      assert.deepEqual(parseStorageEnv({ STORAGE_PROVIDER: '' }, nodeEnv), { provider: 'none' })
      assert.deepEqual(parseStorageEnv({ STORAGE_PROVIDER: '  none ' }, nodeEnv), { provider: 'none' })
      // With no provider the Supabase variables are ignored entirely, even when present.
      assert.deepEqual(parseStorageEnv({ SUPABASE_STORAGE_URL: 'nonsense', SUPABASE_STORAGE_KEY: 'nonsense', STORAGE_BUCKET: 'x' }, nodeEnv), { provider: 'none' })
    }
  })

  it('requires supabase in production: unset, blank and none are refused on STORAGE_PROVIDER', () => {
    for (const source of [{}, { STORAGE_PROVIDER: '' }, { STORAGE_PROVIDER: 'none' }]) {
      assert.deepEqual(issues(() => parseStorageEnv(source, 'production')), ['STORAGE_PROVIDER'])
      assert.ok(messagesOf(() => parseStorageEnv(source, 'production')).some((m) => m.includes('must be supabase in production')))
    }
  })

  it('refuses every other provider name in every environment (no local-file provider, no fallback, case-sensitive)', () => {
    for (const nodeEnv of ['development', 'test', 'production'] as const) {
      for (const provider of ['local', 'file', 's3', 'Supabase', 'SUPABASE', 'supa base', 'memory']) {
        assert.deepEqual(issues(() => parseStorageEnv({ ...VALID, STORAGE_PROVIDER: provider }, nodeEnv)), ['STORAGE_PROVIDER'], `${nodeEnv}: ${provider}`)
      }
    }
    // Trimmed, exact 'supabase' is accepted.
    assert.equal(parseStorageEnv({ ...VALID, STORAGE_PROVIDER: ' supabase ' }, 'test').provider, 'supabase')
  })

  it('accepts supabase with the exact project origin, a secret-key-shaped credential and a bucket name, trimmed, in every environment', () => {
    const expected = { provider: 'supabase', url: URL_OK, key: KEY_OK, bucket: BUCKET_OK }
    for (const nodeEnv of ['development', 'test', 'production'] as const) {
      assert.deepEqual(parseStorageEnv(VALID, nodeEnv), expected)
      assert.deepEqual(parseStorageEnv({ ...VALID, SUPABASE_STORAGE_URL: ` ${URL_OK} `, SUPABASE_STORAGE_KEY: `\t${KEY_OK}\n`, STORAGE_BUCKET: ` ${BUCKET_OK} ` }, nodeEnv), expected)
    }
  })

  it('reports every missing Supabase variable at once, in declaration order', () => {
    assert.deepEqual(issues(() => parseStorageEnv({ STORAGE_PROVIDER: 'supabase' }, 'test')), ['SUPABASE_STORAGE_URL', 'SUPABASE_STORAGE_KEY', 'STORAGE_BUCKET'])
    assert.deepEqual(issues(() => parseStorageEnv({ STORAGE_PROVIDER: 'supabase', SUPABASE_STORAGE_URL: URL_OK, STORAGE_BUCKET: '' }, 'test')), ['SUPABASE_STORAGE_KEY', 'STORAGE_BUCKET'])
    const required = messagesOf(() => parseStorageEnv({ STORAGE_PROVIDER: 'supabase' }, 'test'))
    assert.equal(required.filter((m) => m.startsWith('is required;')).length, 3)
  })

  it('accepts only the exact Supabase project origin: https, twenty lowercase letters, supabase.co, no path, port, query, slash or other host', () => {
    for (const bad of [
      'http://abcdefghijklmnopqrst.supabase.co',
      `${URL_OK}/`,
      `${URL_OK}/storage/v1`,
      `${URL_OK}?x=1`,
      `${URL_OK}:443`,
      'https://ABCDEFGHIJKLMNOPQRST.supabase.co',
      'https://abcdefghijklmnopqrs.supabase.co',
      'https://abcdefghijklmnopqrstu.supabase.co',
      'https://abcdefghijklmnopqrst.supabase.in',
      'https://abcdefghijklmnopqrst.supabase.com',
      'https://evil.example/abcdefghijklmnopqrst.supabase.co',
      'https://abcdefghijklmnopqrst.supabase.co.evil.example',
      'https://user:pw@abcdefghijklmnopqrst.supabase.co',
      'abcdefghijklmnopqrst.supabase.co',
      'https://abcdefghijklmnopqrst.pooler.supabase.co',
    ]) {
      assert.deepEqual(issues(() => parseStorageEnv({ ...VALID, SUPABASE_STORAGE_URL: bad }, 'test')), ['SUPABASE_STORAGE_URL'], bad)
    }
  })

  it('accepts only a secret API key shape and refuses legacy JWT keys, publishable keys and malformed values', () => {
    for (const bad of [
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.signature',
      `sb_publishable_${'a'.repeat(40)}`,
      'sb_secret_short',
      `sb_secret_${'a'.repeat(19)}`,
      `sb_secret_${'a'.repeat(201)}`,
      `${KEY_OK} extra`,
      `sb_secret_${'a'.repeat(20)}!`,
      'SB_SECRET_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
      'service_role',
      KEY_OK.slice(1),
    ]) {
      assert.deepEqual(issues(() => parseStorageEnv({ ...VALID, SUPABASE_STORAGE_KEY: bad }, 'test')), ['SUPABASE_STORAGE_KEY'], bad)
    }
    for (const ok of [`sb_secret_${'A'.repeat(20)}`, `sb_secret_${'z9_-'.repeat(50)}`]) {
      assert.equal(parseStorageEnv({ ...VALID, SUPABASE_STORAGE_KEY: ok }, 'test').provider, 'supabase', ok)
    }
  })

  it('accepts only a well-formed bucket name', () => {
    for (const bad of ['Profile-Pictures', 'ab', 'a'.repeat(64), '-pictures', 'pictures-', 'profile_pictures', 'profile pictures', 'profile.pictures', 'profile/pictures', 'pröfile']) {
      assert.deepEqual(issues(() => parseStorageEnv({ ...VALID, STORAGE_BUCKET: bad }, 'test')), ['STORAGE_BUCKET'], bad)
    }
    for (const ok of ['abc', 'a-1', 'a'.repeat(63), 'profile-pictures-2026']) {
      const config = parseStorageEnv({ ...VALID, STORAGE_BUCKET: ok }, 'test')
      assert.equal(config.provider === 'supabase' && config.bucket, ok)
    }
  })

  it('never reads the Supabase CLI or dashboard variable names, so a legacy service-role key can never become the storage credential', () => {
    const legacy = {
      STORAGE_PROVIDER: 'supabase',
      SUPABASE_URL: URL_OK,
      SUPABASE_KEY: KEY_OK,
      SUPABASE_SERVICE_ROLE_KEY: 'eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.sig',
      SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.sig',
      SUPABASE_BUCKET: BUCKET_OK,
    }
    assert.deepEqual(issues(() => parseStorageEnv(legacy, 'test')), ['SUPABASE_STORAGE_URL', 'SUPABASE_STORAGE_KEY', 'STORAGE_BUCKET'])
  })

  it('never includes a value in a validation message, only the variable name and the rule', () => {
    const secrets = ['eyJhbGciOiJIUzI1NiJ9.leaky.value', 'sb_secret_leakyvalue_000000000000!', 'Leaky-Bucket', 'https://leakyleakyleakyleaky.supabase.co/']
    const source = { STORAGE_PROVIDER: 'supabase', SUPABASE_STORAGE_URL: secrets[3], SUPABASE_STORAGE_KEY: secrets[1], STORAGE_BUCKET: secrets[2] }
    const messages = messagesOf(() => parseStorageEnv(source, 'production'))
    assert.equal(messages.length, 4)
    for (const message of messages) for (const secret of secrets) assert.ok(!message.includes(secret), message)
    for (const message of messagesOf(() => parseStorageEnv({ ...VALID, SUPABASE_STORAGE_KEY: secrets[0] }, 'test'))) assert.ok(!message.includes('eyJ'))
    for (const message of messagesOf(() => parseStorageEnv({ STORAGE_PROVIDER: 'my-secret-provider' }, 'test'))) assert.ok(!message.includes('my-secret-provider'))
  })
})

describe('createObjectStorage and the explicit "none" provider', () => {
  it('builds the none provider for a none configuration: unconfigured, and every operation refuses before doing anything', async () => {
    for (const storage of [createObjectStorage({ provider: 'none' }), createNoneStorage()]) {
      assert.equal(storage.provider, 'none')
      assert.equal(storage.configured, false)
      const key = '0f5b7a1e-2c3d-4e5f-8a9b-0c1d2e3f4a5b/0123456789abcdef0123456789abcdef.jpg'
      for (const attempt of [() => storage.put(key, Buffer.from('x'), 'image/jpeg'), () => storage.get(key), () => storage.delete(key)]) {
        await assert.rejects(attempt, (error: unknown) => error instanceof StorageError && error.reason === 'unconfigured' && error.accepted === 'no')
      }
    }
  })

  it('builds the Supabase provider for a supabase configuration and uses the injected transport', async () => {
    let calls = 0
    const transport: StorageHttpTransport = async () => {
      calls += 1
      return new Response(null, { status: 404 })
    }
    const storage = createObjectStorage({ provider: 'supabase', url: URL_OK, key: KEY_OK, bucket: BUCKET_OK }, { transport })
    assert.equal(storage.provider, 'supabase')
    assert.equal(storage.configured, true)
    assert.equal(await storage.delete('0f5b7a1e-2c3d-4e5f-8a9b-0c1d2e3f4a5b/0123456789abcdef0123456789abcdef.jpg'), 'missing')
    assert.equal(calls, 1)
  })
})
