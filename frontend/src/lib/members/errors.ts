import { ApiError, NetworkError, isAbortError } from '../api/client.ts'
import { GENERIC_ERROR_MESSAGE, NETWORK_ERROR_MESSAGE } from '../auth/errors.ts'
import { MEMBERS_ERROR_CODES } from './types.ts'

/**
 * What the person sees when a members request fails: fixed sentences,
 * never the server's own message, never a request id. The one 404 of the
 * routes is described without guessing why (the backend does not say, by
 * design), and a rate limit says when to try again.
 */

export const MEMBER_NOT_AVAILABLE_MESSAGE = 'This member profile is not available. It may be private, or the link may be out of date.'
export const SESSION_ENDED_MESSAGE = 'Your session has ended. Please sign in again to continue.'
export const LEGAL_ACCEPTANCE_REQUIRED_MESSAGE = 'The current legal documents must be accepted before continuing.'
export const DIRECTORY_PAGE_INVALID_MESSAGE = 'This page of the directory could not be loaded. Start again from the first page.'

function retryIn(seconds: number | undefined): string {
  if (seconds === undefined || seconds <= 0) return 'Please try again in a moment.'
  if (seconds < 90) return `Please try again in ${seconds} second${seconds === 1 ? '' : 's'}.`
  const minutes = Math.ceil(seconds / 60)
  return `Please try again in about ${minutes} minute${minutes === 1 ? '' : 's'}.`
}

/** True for the uniform 404: the member does not exist, is not active, or has not chosen to be visible. */
export function isMemberNotFound(error: unknown): boolean {
  return error instanceof ApiError && error.code === MEMBERS_ERROR_CODES.memberNotFound
}

/** True for the 401 that means the cookie session is gone. */
export function isSessionEnded(error: unknown): boolean {
  return error instanceof ApiError && error.code === MEMBERS_ERROR_CODES.authenticationRequired
}

/** True for the 403 of the restricted legal state. */
export function isLegalAcceptanceRequired(error: unknown): boolean {
  return error instanceof ApiError && error.code === MEMBERS_ERROR_CODES.legalAcceptanceRequired
}

/** A page-level sentence for a failed request, or `undefined` for an abort (nothing to show). */
export function describeMembersError(error: unknown): string | undefined {
  if (isAbortError(error)) return undefined
  if (error instanceof NetworkError) return NETWORK_ERROR_MESSAGE
  if (!(error instanceof ApiError)) return GENERIC_ERROR_MESSAGE
  switch (error.code) {
    case MEMBERS_ERROR_CODES.memberNotFound:
      return MEMBER_NOT_AVAILABLE_MESSAGE
    case MEMBERS_ERROR_CODES.authenticationRequired:
      return SESSION_ENDED_MESSAGE
    case MEMBERS_ERROR_CODES.legalAcceptanceRequired:
      return LEGAL_ACCEPTANCE_REQUIRED_MESSAGE
    case MEMBERS_ERROR_CODES.validationFailed:
      return DIRECTORY_PAGE_INVALID_MESSAGE
    case MEMBERS_ERROR_CODES.rateLimited:
    case MEMBERS_ERROR_CODES.serverBusy:
      return `Too many requests right now. ${retryIn(error.retryAfterSeconds)}`
    default:
      return GENERIC_ERROR_MESSAGE
  }
}
