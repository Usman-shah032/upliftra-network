import { AppError } from '../lib/errors.js'

export const MEMBERS_ERROR_CODES = {
  memberNotFound: 'MEMBER_NOT_FOUND',
} as const

/**
 * The same answer for an account that does not exist, one that is not
 * active, one whose profile is private and an id that is not a UUID, so a
 * request can never tell a private member from a missing one.
 */
export function memberNotFound(): AppError {
  return new AppError(MEMBERS_ERROR_CODES.memberNotFound, 404, 'This member profile is not available.')
}
