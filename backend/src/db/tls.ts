import { X509Certificate } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { EnvValidationError } from '../config/env.js'

/**
 * Verified-TLS options for node-postgres, built from an explicit CA file.
 *
 * `rejectUnauthorized` is a literal `true` in the type so nothing can set it
 * to false; `servername` pins hostname verification to the configured host.
 * The certificate file is read once, every PEM block must parse as an X.509
 * certificate, and a bundle of several CA certificates is accepted. Failures
 * name `DATABASE_SSL_CA_PATH` only; the path and the file contents are never
 * placed in the error.
 */
export interface VerifiedTlsOptions {
  readonly ca: readonly string[]
  readonly rejectUnauthorized: true
  readonly servername: string
}

const PEM_CERTIFICATE_PATTERN = /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g
const VARIABLE = 'DATABASE_SSL_CA_PATH'

function fail(message: string): never {
  throw new EnvValidationError([{ variable: VARIABLE, message }])
}

export function parseCaBundle(pem: string): string[] {
  const blocks = pem.match(PEM_CERTIFICATE_PATTERN) ?? []
  if (blocks.length === 0) fail('contains no PEM certificate')
  for (const block of blocks) {
    try {
      new X509Certificate(block)
    } catch {
      fail('contains a certificate that could not be parsed')
    }
  }
  return blocks
}

export function loadVerifiedTls(caPath: string, servername: string): VerifiedTlsOptions {
  let pem: string
  try {
    pem = readFileSync(caPath, 'utf8')
  } catch {
    fail('could not be read')
  }
  return { ca: parseCaBundle(pem), rejectUnauthorized: true, servername }
}
