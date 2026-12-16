import { PICTURE_ACCEPTED_TYPES, PROFILE_PICTURE_LIMITS, type PictureAcceptedType, type ProfilePicture } from './types.ts'

/**
 * Profile-picture rules the browser applies before anything is sent, and
 * the one address an avatar loads from. Everything here is a pure
 * function of values; the editor component drives the DOM. The limits
 * mirror the backend's and are a courtesy: the backend decides.
 */

export const PROFILE_PICTURE_PATH = '/api/v1/profile/me/picture'

/**
 * The same-origin URL an `<img>` loads the stored picture from. The
 * version is part of the address so a replaced picture never shows an old
 * one; the backend answers `Cache-Control: private, no-store`, so nothing
 * is kept by the browser after the page is gone. `undefined` without a
 * picture, so the avatar shows initials.
 */
export function profilePictureUrl(picture: ProfilePicture | null | undefined): string | undefined {
  return picture ? `${PROFILE_PICTURE_PATH}?v=${encodeURIComponent(picture.version)}` : undefined
}

export type PictureSelectionRejection = 'unsupported_type' | 'too_large' | 'empty'
export type PictureDimensionRejection = 'too_small' | 'too_big' | 'too_many_pixels' | 'undecodable'

export const PICTURE_SELECTION_MESSAGES: Readonly<Record<PictureSelectionRejection | PictureDimensionRejection, string>> = {
  unsupported_type: 'Choose a JPEG, PNG or WebP image.',
  too_large: `The image must be smaller than ${Math.floor(PROFILE_PICTURE_LIMITS.maxUploadBytes / (1024 * 1024))} MB.`,
  empty: 'The chosen file is empty.',
  too_small: `The image must be at least ${PROFILE_PICTURE_LIMITS.minSide} pixels on each side.`,
  too_big: `The image must be at most ${PROFILE_PICTURE_LIMITS.maxSide} pixels on each side.`,
  too_many_pixels: 'The image has too many pixels. Choose a smaller one.',
  undecodable: 'This file could not be read as an image. Choose another one.',
}

export function isPictureAcceptedType(type: string): type is PictureAcceptedType {
  return (PICTURE_ACCEPTED_TYPES as readonly string[]).includes(type)
}

/** The declared type and the size, checked before the file is read at all. */
export function checkPictureSelection(file: { readonly type: string; readonly size: number }): PictureSelectionRejection | undefined {
  if (!isPictureAcceptedType(file.type)) return 'unsupported_type'
  if (file.size <= 0) return 'empty'
  if (file.size > PROFILE_PICTURE_LIMITS.maxUploadBytes) return 'too_large'
  return undefined
}

/** The decoded dimensions, checked against the same bounds the backend reads from the image header. */
export function checkPictureDimensions(width: number, height: number): PictureDimensionRejection | undefined {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) return 'undecodable'
  if (width < PROFILE_PICTURE_LIMITS.minSide || height < PROFILE_PICTURE_LIMITS.minSide) return 'too_small'
  if (width > PROFILE_PICTURE_LIMITS.maxSide || height > PROFILE_PICTURE_LIMITS.maxSide) return 'too_big'
  if (width * height > PROFILE_PICTURE_LIMITS.maxPixels) return 'too_many_pixels'
  return undefined
}

/** The `accept` attribute of the file input, from the same allowlist. */
export const PICTURE_INPUT_ACCEPT = PICTURE_ACCEPTED_TYPES.join(',')
