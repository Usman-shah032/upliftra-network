import { ApiError, NetworkError, isAbortError } from './api.ts'
import { AUTH_ERROR_CODES } from './types.ts'

/**
 * Turns a failed request into what the person sees. Messages are generic
 * on purpose: they never echo input, never say whether an address exists
 * (the backend already answers those routes uniformly), and never include
 * request ids, stack traces or server wording beyond the backend's own
 * fixed field rules.
 */

export const GENERIC_ERROR_MESSAGE = 'Something went wrong. Please try again.'
export const NETWORK_ERROR_MESSAGE = 'The server could not be reached. Check your connection and try again.'

export type FieldErrors = Readonly<Record<string, string>>

/** Field-level messages from a `VALIDATION_FAILED` or `PASSWORD_REJECTED` answer, keyed by field name. */
export function fieldErrorsFrom(error: unknown): FieldErrors {
  if (!(error instanceof ApiError)) return {}
  if (error.code !== AUTH_ERROR_CODES.validationFailed && error.code !== AUTH_ERROR_CODES.passwordRejected) return {}
  const result: Record<string, string> = {}
  for (const detail of error.details) {
    if (detail.path !== 'body' && !(detail.path in result)) result[detail.path] = capitalise(detail.message)
  }
  return result
}

function capitalise(message: string): string {
  // The backend's rules read "must be ...": shown as a sentence under the field.
  const text = message.trim()
  if (text.length === 0) return GENERIC_ERROR_MESSAGE
  const sentence = text.charAt(0).toUpperCase() + text.slice(1)
  return sentence.endsWith('.') ? sentence : `${sentence}.`
}

function retryIn(seconds: number | undefined): string {
  if (seconds === undefined || seconds <= 0) return 'Please try again in a moment.'
  if (seconds < 90) return `Please try again in ${seconds} second${seconds === 1 ? '' : 's'}.`
  const minutes = Math.ceil(seconds / 60)
  return `Please try again in about ${minutes} minute${minutes === 1 ? '' : 's'}.`
}

const INVALID_DETAILS_MESSAGE = 'Some of the details entered are not valid. Check the form and try again.'

/**
 * The message for the page-level alert. Returns `undefined` for an aborted
 * request (the page moved on) and for errors whose whole meaning is carried
 * by field errors the form can show, so the caller shows nothing twice.
 * `shownFields` lists the field names the form renders errors for; a
 * detail on any other field (or none at all) keeps the page-level message
 * so a rejected request never passes silently.
 */
export function describeAuthError(error: unknown, shownFields: readonly string[] = []): string | undefined {
  if (isAbortError(error)) return undefined
  if (error instanceof NetworkError) return NETWORK_ERROR_MESSAGE
  if (!(error instanceof ApiError)) return GENERIC_ERROR_MESSAGE

  switch (error.code) {
    case AUTH_ERROR_CODES.invalidCredentials:
      return 'The email address or password is incorrect.'
    case AUTH_ERROR_CODES.accountInactive:
      return 'This account is not active. If you think this is a mistake, contact Upliftra Network.'
    case AUTH_ERROR_CODES.authenticationRequired:
      return 'Your session has ended. Please sign in again.'
    case AUTH_ERROR_CODES.forbidden:
      return 'Your account does not have access to this.'
    case AUTH_ERROR_CODES.registrationTokenInvalid:
      return 'This link is no longer valid. It may have expired, been used already, or been replaced by a newer link.'
    case AUTH_ERROR_CODES.resetTokenInvalid:
      return 'This reset link is no longer valid. It may have expired, been used already, or been replaced by a newer link.'
    case AUTH_ERROR_CODES.accountExists:
      return 'An account already exists for this email address. Sign in instead, or reset your password if you have forgotten it.'
    case AUTH_ERROR_CODES.validationFailed:
    case AUTH_ERROR_CODES.passwordRejected: {
      const fields = Object.keys(fieldErrorsFrom(error))
      const allShown = fields.length > 0 && fields.every((field) => shownFields.includes(field))
      return allShown ? undefined : INVALID_DETAILS_MESSAGE
    }
    case AUTH_ERROR_CODES.legalAcceptanceRequired:
      return 'The current legal documents must be accepted before continuing.'
    case AUTH_ERROR_CODES.legalVersionMismatch:
      return 'The documents were updated while this page was open. Please review the current versions and confirm them again.'
    case AUTH_ERROR_CODES.registrationClosed:
      return 'Public registration is not open yet. Existing members can still sign in.'
    case AUTH_ERROR_CODES.registrationCategoryClosed:
      return 'Registration is not open for that role yet. Choose one of the roles offered; your link is still valid.'
    case AUTH_ERROR_CODES.originNotTrusted:
      return 'The request was not accepted. Reload the page and try again.'
    case AUTH_ERROR_CODES.rateLimited:
      return `Too many attempts. ${retryIn(error.retryAfterSeconds)}`
    case AUTH_ERROR_CODES.serverBusy:
      return `The server is busy right now. ${retryIn(error.retryAfterSeconds)}`
    default:
      return error.status >= 500 ? 'The server had a problem. Please try again in a moment.' : GENERIC_ERROR_MESSAGE
  }
}
