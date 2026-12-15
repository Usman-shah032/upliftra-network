import { AppError } from '../lib/errors.js'

/** Error codes specific to the profile endpoints; authentication codes are reused from `auth/errors.ts`. */
export const PROFILE_ERROR_CODES = {
  recordNotFound: 'PROFILE_RECORD_NOT_FOUND',
  limitReached: 'PROFILE_LIMIT_REACHED',
} as const

export type ProfileCollection = 'education' | 'experience' | 'skills' | 'achievements'

/** The same answer for a record that does not exist and one that belongs to another account. */
export function profileRecordNotFound(): AppError {
  return new AppError(PROFILE_ERROR_CODES.recordNotFound, 404, 'This record does not exist.')
}

/** The approved ceiling of a section is reached; the message names the section and the limit, never any value. */
export function profileLimitReached(collection: ProfileCollection, limit: number): AppError {
  return new AppError(PROFILE_ERROR_CODES.limitReached, 409, 'This section already holds the maximum number of records.', {
    details: [{ path: collection, message: `allows at most ${limit} records` }],
  })
}
