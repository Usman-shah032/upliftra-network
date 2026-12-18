import { ApiError, NetworkError, isAbortError } from '../api/client.ts'
import { GENERIC_ERROR_MESSAGE, NETWORK_ERROR_MESSAGE } from '../auth/errors.ts'
import { PROFILE_ERROR_CODES, PROFILE_RECORD_LIMITS } from './types.ts'

/**
 * Turns a failed profile request into what the person sees. The same
 * principles as the authentication errors: fixed sentences, never the
 * server's own message, never a request id, stack trace or SQL detail.
 * The only backend text shown is the fixed, value-free field rule of a
 * `VALIDATION_FAILED` answer, under the field it names.
 */

export type ProfileFieldErrors = Readonly<Record<string, string>>

const SECTION_LABELS: Readonly<Record<keyof typeof PROFILE_RECORD_LIMITS, string>> = {
  education: 'education records',
  experience: 'experience records',
  skills: 'skills',
  achievements: 'achievements',
}

const INVALID_DETAILS_MESSAGE = 'Some of the details entered are not valid. Check the form and try again.'
export const RECORD_NOT_FOUND_MESSAGE = 'This record no longer exists. Your profile has been refreshed.'
export const SESSION_ENDED_MESSAGE = 'Your session has ended. Please sign in again to continue.'

function capitalise(message: string): string {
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

/** True for the 401 that means the cookie session is gone. */
export function isSessionEnded(error: unknown): boolean {
  return error instanceof ApiError && error.code === PROFILE_ERROR_CODES.authenticationRequired
}

/** True for the 403 of the restricted legal state: the member must accept the current documents before any profile route answers. */
export function isLegalAcceptanceRequired(error: unknown): boolean {
  return error instanceof ApiError && error.code === PROFILE_ERROR_CODES.legalAcceptanceRequired
}

export const LEGAL_ACCEPTANCE_REQUIRED_MESSAGE = 'The current legal documents must be accepted before continuing.'

/** True for the 404 of a record the person (or another session) already removed. */
export function isRecordNotFound(error: unknown): boolean {
  return error instanceof ApiError && error.code === PROFILE_ERROR_CODES.recordNotFound
}

/** True for the 404 of a picture that is already gone. */
export function isPictureNotFound(error: unknown): boolean {
  return error instanceof ApiError && error.code === PROFILE_ERROR_CODES.pictureNotFound
}

export const PICTURE_NOT_FOUND_MESSAGE = 'There is no picture to remove any more. Your profile has been refreshed.'
export const PICTURE_UNAVAILABLE_MESSAGE = 'Profile pictures are temporarily unavailable.'

/**
 * Field-level messages from a `VALIDATION_FAILED` answer, keyed by the
 * backend's field path (`headline`, `startYear`, `skills.2.skill`), and
 * from a `PROFILE_PICTURE_INVALID` answer (always at `picture`). The
 * `body` path (unknown fields, nothing to change) is never a field and is
 * reported at page level instead. The first rule per field wins.
 */
export function profileFieldErrorsFrom(error: unknown): ProfileFieldErrors {
  if (!(error instanceof ApiError)) return {}
  if (error.code !== PROFILE_ERROR_CODES.validationFailed && error.code !== PROFILE_ERROR_CODES.pictureInvalid) return {}
  const result: Record<string, string> = {}
  for (const detail of error.details) {
    if (detail.path !== 'body' && !(detail.path in result)) result[detail.path] = capitalise(detail.message)
  }
  return result
}

/** The section a `PROFILE_LIMIT_REACHED` answer names, read from its details; `undefined` when it names none. */
export function limitSectionOf(error: unknown): keyof typeof PROFILE_RECORD_LIMITS | undefined {
  if (!(error instanceof ApiError) || error.code !== PROFILE_ERROR_CODES.limitReached) return undefined
  for (const detail of error.details) {
    if (detail.path in PROFILE_RECORD_LIMITS) return detail.path as keyof typeof PROFILE_RECORD_LIMITS
  }
  return undefined
}

/**
 * The page-level message for a failed request, or `undefined` for an
 * aborted request and for a validation failure whose every field the form
 * shows (`shownFields`), so nothing is said twice.
 */
export function describeProfileError(error: unknown, shownFields: readonly string[] = []): string | undefined {
  if (isAbortError(error)) return undefined
  if (error instanceof NetworkError) return NETWORK_ERROR_MESSAGE
  if (!(error instanceof ApiError)) return GENERIC_ERROR_MESSAGE

  switch (error.code) {
    case PROFILE_ERROR_CODES.authenticationRequired:
      return SESSION_ENDED_MESSAGE
    case PROFILE_ERROR_CODES.legalAcceptanceRequired:
      return LEGAL_ACCEPTANCE_REQUIRED_MESSAGE
    case PROFILE_ERROR_CODES.accountInactive:
      return 'This account is not active. If you think this is a mistake, contact Upliftra Network.'
    case PROFILE_ERROR_CODES.validationFailed: {
      const fields = Object.keys(profileFieldErrorsFrom(error))
      const allShown = fields.length > 0 && fields.every((field) => shownFields.includes(field))
      return allShown ? undefined : INVALID_DETAILS_MESSAGE
    }
    case PROFILE_ERROR_CODES.pictureInvalid: {
      const fields = Object.keys(profileFieldErrorsFrom(error))
      const allShown = fields.length > 0 && fields.every((field) => shownFields.includes(field))
      return allShown ? undefined : 'The image could not be accepted. Choose a JPEG, PNG or WebP photo and try again.'
    }
    case PROFILE_ERROR_CODES.pictureNotFound:
      return PICTURE_NOT_FOUND_MESSAGE
    case PROFILE_ERROR_CODES.payloadTooLarge:
      return 'The image is too large to upload. Choose a smaller file.'
    case PROFILE_ERROR_CODES.unsupportedMediaType:
      return 'This file type is not accepted. Choose a JPEG, PNG or WebP image.'
    case PROFILE_ERROR_CODES.storageUnavailable:
      return `${PICTURE_UNAVAILABLE_MESSAGE} ${retryIn(error.retryAfterSeconds)}`
    case PROFILE_ERROR_CODES.recordNotFound:
      return RECORD_NOT_FOUND_MESSAGE
    case PROFILE_ERROR_CODES.limitReached: {
      const section = limitSectionOf(error)
      return section === undefined
        ? 'This section is full. Remove an entry before adding another.'
        : `Your profile can hold at most ${PROFILE_RECORD_LIMITS[section]} ${SECTION_LABELS[section]}. Remove one before adding another.`
    }
    case PROFILE_ERROR_CODES.originNotTrusted:
      return 'The request was not accepted. Reload the page and try again.'
    case PROFILE_ERROR_CODES.rateLimited:
      return `Too many changes in a short time. ${retryIn(error.retryAfterSeconds)}`
    case PROFILE_ERROR_CODES.serverBusy:
      return `The server is busy right now. ${retryIn(error.retryAfterSeconds)}`
    default:
      return error.status >= 500 ? 'The server had a problem. Your changes were not saved. Please try again in a moment.' : GENERIC_ERROR_MESSAGE
  }
}
