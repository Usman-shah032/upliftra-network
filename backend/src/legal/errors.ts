import type { LegalDocument } from '../db/constants.js'
import { AppError } from '../lib/errors.js'

/** Error codes specific to legal compliance; authentication codes are reused from `auth/errors.ts`. */
export const LEGAL_ERROR_CODES = {
  /** Signed in, but the current legal documents have not been explicitly accepted (403). */
  acceptanceRequired: 'LEGAL_ACCEPTANCE_REQUIRED',
  /** A declaration names a version that is not the current one (409); fetch the requirements and accept again. */
  versionMismatch: 'LEGAL_VERSION_MISMATCH',
} as const

/**
 * The restricted legal-compliance state: the member is authenticated but may
 * only inspect the session, read the requirements, accept them, sign out or
 * recover the account until every current document is accepted. `details`
 * names the outstanding documents so the client can show exactly what is
 * missing; it never carries a version the member has not been shown.
 */
export function legalAcceptanceRequired(outstanding: readonly LegalDocument[]): AppError {
  return new AppError(LEGAL_ERROR_CODES.acceptanceRequired, 403, 'The current legal documents must be accepted before continuing.', {
    details: outstanding.map((document) => ({ path: document, message: 'the current version must be accepted' })),
  })
}

/** `pathPrefix` places the detail paths inside a larger body (`legal.` for registration). */
export function legalVersionMismatch(documents: readonly LegalDocument[], pathPrefix = ''): AppError {
  return new AppError(LEGAL_ERROR_CODES.versionMismatch, 409, 'A legal document has changed since it was shown. Review the current version and accept again.', {
    details: documents.map((document) => ({ path: `${pathPrefix}${document}.version`, message: 'is not the current version' })),
  })
}
