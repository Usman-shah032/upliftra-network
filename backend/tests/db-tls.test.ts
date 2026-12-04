import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { rootCertificates } from 'node:tls'
import { after, before, describe, it } from 'node:test'
import { EnvValidationError } from '../src/config/env.js'
import { loadVerifiedTls, parseCaBundle } from '../src/db/tls.js'

/**
 * Fixtures are Node's own bundled public root certificates: real, parseable
 * X.509 PEM blocks that contain no secret and are never committed.
 */
const [FIXTURE_ONE, FIXTURE_TWO] = rootCertificates as readonly string[]

let dir: string
before(() => {
  dir = mkdtempSync(join(tmpdir(), 'upliftra-tls-'))
})
after(() => {
  rmSync(dir, { recursive: true, force: true })
})

function expectFailure(fn: () => unknown): EnvValidationError {
  try {
    fn()
  } catch (error) {
    if (error instanceof EnvValidationError) return error
    throw error
  }
  assert.fail('expected EnvValidationError')
}

describe('loadVerifiedTls', () => {
  it('builds verified options from a single PEM certificate', () => {
    const path = join(dir, 'single.crt')
    writeFileSync(path, `${FIXTURE_ONE}\n`)
    const tls = loadVerifiedTls(path, 'db.example.test')
    assert.equal(tls.ca.length, 1)
    assert.equal(tls.rejectUnauthorized, true)
    assert.equal(tls.servername, 'db.example.test')
    assert.ok(tls.ca[0]!.startsWith('-----BEGIN CERTIFICATE-----'))
  })

  it('accepts a bundle of several certificates', () => {
    const path = join(dir, 'bundle.crt')
    writeFileSync(path, `# comment line\n${FIXTURE_ONE}\n${FIXTURE_TWO}\n`)
    assert.equal(loadVerifiedTls(path, 'h').ca.length, 2)
  })

  it('fails safely when the file is missing, naming only the variable', () => {
    const missing = join(dir, 'missing-dummy-path-secret.crt')
    const error = expectFailure(() => loadVerifiedTls(missing, 'h'))
    assert.deepEqual(error.issues, [{ variable: 'DATABASE_SSL_CA_PATH', message: 'could not be read' }])
    assert.ok(!error.message.includes('dummy-path-secret'))
  })

  it('rejects files with no PEM certificate', () => {
    const path = join(dir, 'empty.crt')
    writeFileSync(path, 'not a certificate\n')
    const error = expectFailure(() => loadVerifiedTls(path, 'h'))
    assert.equal(error.issues[0]!.message, 'contains no PEM certificate')
  })

  it('rejects a PEM block whose body is not a parseable certificate', () => {
    const corrupted = FIXTURE_ONE.replace(/\n[A-Za-z0-9+/=]{20}/, '\nAAAAAAAAAAAAAAAAAAAA')
    const path = join(dir, 'corrupt.crt')
    writeFileSync(path, corrupted)
    const error = expectFailure(() => loadVerifiedTls(path, 'h'))
    assert.equal(error.issues[0]!.message, 'contains a certificate that could not be parsed')
    assert.ok(!error.message.includes('BEGIN CERTIFICATE'))
  })

  it('rejects a bundle in which any certificate is malformed', () => {
    const corrupted = FIXTURE_TWO.replace(/\n[A-Za-z0-9+/=]{20}/, '\nAAAAAAAAAAAAAAAAAAAA')
    expectFailure(() => parseCaBundle(`${FIXTURE_ONE}\n${corrupted}`))
  })

  it('does not treat a PEM header alone as a valid certificate', () => {
    expectFailure(() => parseCaBundle('-----BEGIN CERTIFICATE-----\nZHVtbXk=\n-----END CERTIFICATE-----\n'))
  })
})
