import { ApiError, NetworkError, isAbortError } from '../api/client.ts'
import { GENERIC_ERROR_MESSAGE, NETWORK_ERROR_MESSAGE } from '../auth/errors.ts'
import { LEGAL_DOCUMENT_KEYS, LEGAL_ERROR_CODES, type LegalDeclarations, type LegalDocumentKey, type LegalRequirements, type LegalStanding } from './types.ts'

/**
 * Building the declarations the backend expects, and reading its answers.
 * Pure functions, tested without React.
 */

/** What each document is called wherever a person is asked to accept it. */
export const LEGAL_DOCUMENT_LABELS: Readonly<Record<LegalDocumentKey, string>> = {
  terms: 'Terms of Service',
  privacy: 'Privacy Policy',
  adult_eligibility: 'Adult eligibility declaration',
}

/** The public page of each document that has one; the adult eligibility declaration is a statement, not a document. */
export const LEGAL_DOCUMENT_PATHS: Readonly<Partial<Record<LegalDocumentKey, string>>> = {
  terms: '/terms',
  privacy: '/privacy',
}

/**
 * The declarations for accepting exactly the versions the backend currently
 * requires. `accepted` is always `true` here because the function is only
 * called once every control has been ticked: a declaration is never sent
 * for a document the person did not confirm, and a false declaration is
 * not a thing the backend records.
 */
export function buildDeclarations(requirements: LegalRequirements): LegalDeclarations {
  return {
    terms: { version: requirements.documents.terms.version, accepted: true },
    privacy: { version: requirements.documents.privacy.version, accepted: true },
    adult_eligibility: { version: requirements.documents.adult_eligibility.version, accepted: true },
  }
}

/** True when every document is confirmed; the submit control stays disabled otherwise. */
export function allConfirmed(confirmed: Readonly<Partial<Record<LegalDocumentKey, boolean>>>): boolean {
  return LEGAL_DOCUMENT_KEYS.every((key) => confirmed[key] === true)
}

/** The documents whose current version the standing reports as not accepted, in the fixed order. */
export function outstandingDocuments(standing: LegalStanding): LegalDocumentKey[] {
  return LEGAL_DOCUMENT_KEYS.filter((key) => !standing.documents[key].accepted)
}

/**
 * True when the member must accept before continuing. An unknown standing
 * (`null`) is not treated as compliant: the caller asks the backend first.
 */
export function needsAcceptance(standing: LegalStanding | null): boolean {
  return standing !== null && !standing.compliant
}

/** True for the 403 of a protected route in the restricted state. */
export function isLegalAcceptanceRequired(error: unknown): boolean {
  return error instanceof ApiError && error.code === LEGAL_ERROR_CODES.acceptanceRequired
}

/** True for the 409 that says the declarations name a version that is no longer current. */
export function isLegalVersionMismatch(error: unknown): boolean {
  return error instanceof ApiError && error.code === LEGAL_ERROR_CODES.versionMismatch
}

export const LEGAL_ACCEPTANCE_REQUIRED_MESSAGE = 'The current legal documents must be accepted before continuing.'
export const LEGAL_VERSION_CHANGED_MESSAGE =
  'The documents were updated while this page was open. Please review the current versions below and confirm them again.'
export const LEGAL_REQUIREMENTS_UNAVAILABLE_MESSAGE = 'The current legal documents could not be loaded. Please try again.'

function retryIn(seconds: number | undefined): string {
  if (seconds === undefined || seconds <= 0) return 'Please try again in a moment.'
  if (seconds < 90) return `Please try again in ${seconds} second${seconds === 1 ? '' : 's'}.`
  const minutes = Math.ceil(seconds / 60)
  return `Please try again in about ${minutes} minute${minutes === 1 ? '' : 's'}.`
}

/**
 * The page-level message for a failed legal request. Fixed sentences only:
 * never the server's own message, a request id or a version value.
 * `undefined` for an aborted request (the page moved on).
 */
export function describeLegalError(error: unknown): string | undefined {
  if (isAbortError(error)) return undefined
  if (error instanceof NetworkError) return NETWORK_ERROR_MESSAGE
  if (!(error instanceof ApiError)) return GENERIC_ERROR_MESSAGE
  switch (error.code) {
    case LEGAL_ERROR_CODES.versionMismatch:
      return LEGAL_VERSION_CHANGED_MESSAGE
    case LEGAL_ERROR_CODES.acceptanceRequired:
      return LEGAL_ACCEPTANCE_REQUIRED_MESSAGE
    case 'AUTHENTICATION_REQUIRED':
      return 'Your session has ended. Please sign in again.'
    case 'ACCOUNT_INACTIVE':
      return 'This account is not active. If you think this is a mistake, contact Upliftra Network.'
    case 'VALIDATION_FAILED':
      return 'Please confirm each of the documents to continue.'
    case 'ORIGIN_NOT_TRUSTED':
      return 'The request was not accepted. Reload the page and try again.'
    case 'RATE_LIMITED':
      return `Too many attempts. ${retryIn(error.retryAfterSeconds)}`
    default:
      return error.status >= 500 ? 'The server had a problem. Nothing was recorded. Please try again in a moment.' : GENERIC_ERROR_MESSAGE
  }
}
