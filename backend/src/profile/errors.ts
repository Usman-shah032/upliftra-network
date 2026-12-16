import { AppError } from '../lib/errors.js'

/** Error codes specific to the profile endpoints; authentication codes are reused from `auth/errors.ts`. */
export const PROFILE_ERROR_CODES = {
  recordNotFound: 'PROFILE_RECORD_NOT_FOUND',
  limitReached: 'PROFILE_LIMIT_REACHED',
  pictureNotFound: 'PROFILE_PICTURE_NOT_FOUND',
  pictureInvalid: 'PROFILE_PICTURE_INVALID',
  storageUnavailable: 'STORAGE_UNAVAILABLE',
} as const

/** Seconds a client should wait before retrying a picture request refused because storage is unavailable. */
export const STORAGE_RETRY_AFTER_SECONDS = 30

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

/** The same answer for no picture, a stale or malformed version, and an object that is missing from storage. */
export function profilePictureNotFound(): AppError {
  return new AppError(PROFILE_ERROR_CODES.pictureNotFound, 404, 'There is no such profile picture.')
}

/** The upload was refused by the image pipeline; `message` is one of the fixed `PICTURE_REJECTION_MESSAGES`, never input. */
export function profilePictureInvalid(message: string): AppError {
  return new AppError(PROFILE_ERROR_CODES.pictureInvalid, 400, 'The picture could not be accepted.', {
    details: [{ path: 'picture', message }],
  })
}

/** Object storage is unconfigured or did not answer usefully; nothing was changed. */
export function storageUnavailable(cause?: unknown): AppError {
  return new AppError(PROFILE_ERROR_CODES.storageUnavailable, 503, 'Profile pictures are temporarily unavailable. Try again later.', {
    headers: { 'Retry-After': String(STORAGE_RETRY_AFTER_SECONDS) },
    ...(cause === undefined ? {} : { cause }),
  })
}

/** A picture upload whose body is not one of the accepted image types, or is content-encoded. */
export function pictureMediaTypeUnsupported(): AppError {
  return new AppError('UNSUPPORTED_MEDIA_TYPE', 415, 'The picture must be sent as image/jpeg, image/png or image/webp without a content encoding.')
}
