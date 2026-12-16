import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  DEFAULT_DEV_APP_ORIGIN,
  DEFAULT_HOST,
  DEFAULT_PORT,
  DEFAULT_SHUTDOWN_TIMEOUT_MS,
  EnvValidationError,
  parseEnv,
} from '../src/config/env.js'

const DEV = { NODE_ENV: 'development' } as const

/** Parses with an explicit development mode unless the case supplies its own. */
function failure(source: Record<string, string | undefined>): EnvValidationError {
  try {
    parseEnv({ ...DEV, ...source })
  } catch (error) {
    if (error instanceof EnvValidationError) return error
    throw error
  }
  assert.fail('expected parseEnv to throw EnvValidationError')
}

function variables(error: EnvValidationError): string[] {
  return error.issues.map((issue) => issue.variable).sort()
}

describe('parseEnv', () => {
  it('requires NODE_ENV instead of assuming development', () => {
    const missing = (source: Record<string, string | undefined>) => {
      try {
        parseEnv(source)
      } catch (error) {
        if (error instanceof EnvValidationError) return error
        throw error
      }
      assert.fail('expected parseEnv to throw EnvValidationError')
    }
    for (const source of [{}, { NODE_ENV: '' }, { NODE_ENV: '   ' }, { PORT: '5000', APP_ORIGIN: 'http://localhost:5173' }]) {
      const error = missing(source)
      assert.deepEqual(variables(error), ['NODE_ENV'], JSON.stringify(source))
      assert.match(error.issues[0]!.message, /is required \(development, test, production\)/)
    }
    assert.match(missing({ NODE_ENV: 'staging' }).issues[0]!.message, /must be one of development, test, production/)
  })

  it('applies development defaults once the mode is explicit', () => {
    const config = parseEnv({ NODE_ENV: 'development' })
    assert.deepEqual(config, {
      nodeEnv: 'development',
      host: DEFAULT_HOST,
      port: DEFAULT_PORT,
      appOrigin: DEFAULT_DEV_APP_ORIGIN,
      logLevel: 'info',
      trustProxy: false,
      shutdownTimeoutMs: DEFAULT_SHUTDOWN_TIMEOUT_MS,
    })
  })

  it('accepts explicitly supplied valid configuration', () => {
    const config = parseEnv({
      NODE_ENV: 'production',
      PORT: '8080',
      HOST: '0.0.0.0',
      APP_ORIGIN: 'https://app.example.test',
      LOG_LEVEL: 'warn',
      TRUST_PROXY: '1',
      SHUTDOWN_TIMEOUT_MS: '5000',
    })
    assert.deepEqual(config, {
      nodeEnv: 'production',
      host: '0.0.0.0',
      port: 8080,
      appOrigin: 'https://app.example.test',
      logLevel: 'warn',
      trustProxy: 1,
      shutdownTimeoutMs: 5000,
    })
  })

  it('treats empty strings as unset and ignores unrelated variables', () => {
    const config = parseEnv({ ...DEV, PORT: '', LOG_LEVEL: '  ', DATABASE_URL: 'postgres://ignored', UNRELATED: 'x' })
    assert.equal(config.port, DEFAULT_PORT)
    assert.equal(config.logLevel, 'info')
  })

  it('rejects invalid ports', () => {
    for (const PORT of ['0', '65536', 'abc', '5000.5', '-1', '80 80']) {
      assert.deepEqual(variables(failure({ PORT })), ['PORT'], `PORT=${JSON.stringify(PORT)}`)
    }
  })

  it('rejects invalid environment modes', () => {
    for (const NODE_ENV of ['staging', 'Production', 'dev']) {
      assert.deepEqual(variables(failure({ NODE_ENV })), ['NODE_ENV'])
    }
  })

  it('rejects origins that are not exact http(s) origins', () => {
    for (const APP_ORIGIN of [
      'localhost:5173',
      'http://localhost:5173/',
      'http://localhost:5173/app',
      'http://Localhost:5173',
      'ftp://localhost:5173',
      'null',
      '*',
      'http://localhost:5173, http://other.test',
      'http://user:secret@localhost:5173',
      'http://localhost:5173?x=1',
      'http://localhost:5173#section',
    ]) {
      assert.deepEqual(variables(failure({ APP_ORIGIN })), ['APP_ORIGIN'], APP_ORIGIN)
    }
  })

  it('requires an https origin in production and allows http origins elsewhere', () => {
    const error = failure({ NODE_ENV: 'production', APP_ORIGIN: 'http://app.example.test', TRUST_PROXY: '1' })
    assert.deepEqual(variables(error), ['APP_ORIGIN'])
    assert.match(error.issues[0]!.message, /https origin in production/)
    assert.equal(parseEnv({ NODE_ENV: 'production', APP_ORIGIN: 'https://app.example.test', TRUST_PROXY: '1' }).appOrigin, 'https://app.example.test')
    assert.equal(parseEnv({ NODE_ENV: 'development', APP_ORIGIN: 'http://127.0.0.1:5173' }).appOrigin, 'http://127.0.0.1:5173')
    assert.equal(parseEnv({ NODE_ENV: 'test', APP_ORIGIN: 'http://[::1]:5173' }).appOrigin, 'http://[::1]:5173')
  })

  it('rejects invalid log levels', () => {
    for (const LOG_LEVEL of ['verbose', 'INFO', 'warning']) {
      assert.deepEqual(variables(failure({ LOG_LEVEL })), ['LOG_LEVEL'])
    }
  })

  it('requires APP_ORIGIN in production instead of falling back to the development origin', () => {
    const error = failure({ NODE_ENV: 'production', TRUST_PROXY: '1' })
    assert.deepEqual(variables(error), ['APP_ORIGIN'])
    assert.match(error.issues[0]!.message, /required in production/)
    assert.doesNotThrow(() => parseEnv({ NODE_ENV: 'production', APP_ORIGIN: 'https://app.example.test', TRUST_PROXY: '1' }))
  })

  it('accepts only explicit trusted-proxy hop counts', () => {
    assert.equal(parseEnv({ ...DEV, TRUST_PROXY: 'false' }).trustProxy, false)
    assert.equal(parseEnv({ ...DEV, TRUST_PROXY: '0' }).trustProxy, false)
    assert.equal(parseEnv({ ...DEV, TRUST_PROXY: '2' }).trustProxy, 2)
    for (const TRUST_PROXY of ['true', 'yes', '1.5', 'loopback', '-1']) {
      assert.deepEqual(variables(failure({ TRUST_PROXY })), ['TRUST_PROXY'], TRUST_PROXY)
    }
  })

  it('requires TRUST_PROXY to be stated in production and keeps the default elsewhere', () => {
    const PROD = { NODE_ENV: 'production', APP_ORIGIN: 'https://app.example.test' }
    const error = failure(PROD)
    assert.deepEqual(variables(error), ['TRUST_PROXY'])
    assert.match(error.issues[0]!.message, /must be set explicitly in production/)
    assert.match(error.issues[0]!.message, /exact number of trusted reverse-proxy hops/)
    assert.deepEqual(variables(failure({ ...PROD, TRUST_PROXY: '' })), ['TRUST_PROXY'], 'an empty value counts as unset')
    assert.equal(parseEnv({ ...PROD, TRUST_PROXY: 'false' }).trustProxy, false, 'a direct topology is an explicit choice')
    assert.equal(parseEnv({ ...PROD, TRUST_PROXY: '1' }).trustProxy, 1)
    assert.equal(parseEnv({ ...PROD, TRUST_PROXY: '2' }).trustProxy, 2)
    assert.deepEqual(variables(failure({ ...PROD, TRUST_PROXY: 'true' })), ['TRUST_PROXY'], 'unrestricted trust stays refused')
    assert.equal(parseEnv({ NODE_ENV: 'development' }).trustProxy, false)
    assert.equal(parseEnv({ NODE_ENV: 'test' }).trustProxy, false)
  })

  it('reports every missing production value together', () => {
    const error = failure({ NODE_ENV: 'production' })
    assert.deepEqual(variables(error), ['APP_ORIGIN', 'TRUST_PROXY'])
  })

  it('bounds the shutdown timeout', () => {
    for (const SHUTDOWN_TIMEOUT_MS of ['0', '999', '120001', 'soon']) {
      assert.deepEqual(variables(failure({ SHUTDOWN_TIMEOUT_MS })), ['SHUTDOWN_TIMEOUT_MS'])
    }
  })

  it('reports every invalid variable at once, by name, without echoing values', () => {
    const error = failure({
      PORT: 'port-secret-value-1',
      APP_ORIGIN: 'origin-secret-value-2',
      LOG_LEVEL: 'level-secret-value-3',
      TRUST_PROXY: 'proxy-secret-value-4',
    })
    assert.deepEqual(variables(error), ['APP_ORIGIN', 'LOG_LEVEL', 'PORT', 'TRUST_PROXY'])
    const text = error.message + JSON.stringify(error.issues)
    for (const secret of ['secret-value-1', 'secret-value-2', 'secret-value-3', 'secret-value-4']) {
      assert.ok(!text.includes(secret), `value leaked: ${secret}`)
    }
  })
})
