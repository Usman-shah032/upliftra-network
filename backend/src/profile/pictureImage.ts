import sharp, { type Metadata, type OutputInfo, type SharpOptions } from 'sharp'
import { PROFILE_PICTURE_LIMITS } from '../db/constants.js'

/**
 * The profile-picture image pipeline: accept a JPEG, PNG or WebP upload,
 * verify it cheaply before decoding, decode it once under the decoder's
 * safety limits, and produce the only thing that is ever stored: a square
 * 256 x 256 baseline JPEG, oriented by its EXIF tag, flattened onto white,
 * in sRGB, with every metadata block (EXIF, ICC, XMP, IPTC, comments)
 * dropped. The source bytes are never stored.
 *
 * Checks before decoding, in order: the declared type is one of the three
 * accepted; the magic bytes agree with it; the container is not animated
 * (PNG `acTL` chunk, WebP `VP8X` animation flag or `ANIM`/`ANMF` chunk,
 * checked by hand because a page count from the decoder is not a proof
 * for every container); the decoder's own header read agrees on the
 * format, reports a single page, and gives dimensions within the approved
 * bounds (64..6000 pixels a side, at most 25 million pixels). Only then is
 * the image decoded, with `limitInputPixels`, `limitInputChannels`,
 * `failOn: 'error'` (truncated and corrupt data are refused), `animated:
 * false`, `pages: 1` and `unlimited: false`. These limits reduce the
 * decoder's memory but are not an absolute bound on process memory; the
 * router therefore also admission-controls decoding.
 *
 * Nothing from the upload (bytes, dimensions, metadata) reaches an error
 * message or a log line: a refusal is one of the fixed reasons below.
 */

export const ACCEPTED_PICTURE_TYPES = PROFILE_PICTURE_LIMITS.acceptedContentTypes
export type AcceptedPictureType = (typeof ACCEPTED_PICTURE_TYPES)[number]

export type PictureRejection =
  | 'unsupported_type'
  | 'type_mismatch'
  | 'animated'
  | 'malformed'
  | 'too_small'
  | 'too_large'
  | 'too_many_pixels'
  | 'output_too_large'

export const PICTURE_REJECTION_MESSAGES: Readonly<Record<PictureRejection, string>> = {
  unsupported_type: 'must be a JPEG, PNG or WebP image',
  type_mismatch: 'does not match the declared image type',
  animated: 'must not be an animated image',
  malformed: 'is not a valid image or is truncated',
  too_small: `must be at least ${PROFILE_PICTURE_LIMITS.minSide} pixels on each side`,
  too_large: `must be at most ${PROFILE_PICTURE_LIMITS.maxSide} pixels on each side`,
  too_many_pixels: `must have at most ${PROFILE_PICTURE_LIMITS.maxPixels / 1_000_000} million pixels`,
  output_too_large: 'could not be reduced to the stored size',
}

export class PictureRejectedError extends Error {
  readonly reason: PictureRejection
  constructor(reason: PictureRejection, cause?: unknown) {
    super(`picture rejected (${reason})`, cause === undefined ? undefined : { cause })
    this.name = 'PictureRejectedError'
    this.reason = reason
  }
}

export interface ProcessedPicture {
  readonly bytes: Buffer
  readonly width: number
  readonly height: number
  readonly contentType: 'image/jpeg'
}

export type PictureProcessor = (bytes: Uint8Array, declaredType: string) => Promise<ProcessedPicture>

/** The approved limits with plain numeric fields, so a test can tighten one without redefining the policy. */
export type PictureLimits = { readonly [K in keyof typeof PROFILE_PICTURE_LIMITS]: (typeof PROFILE_PICTURE_LIMITS)[K] extends number ? number : (typeof PROFILE_PICTURE_LIMITS)[K] }

export function isAcceptedPictureType(value: string): value is AcceptedPictureType {
  return (ACCEPTED_PICTURE_TYPES as readonly string[]).includes(value)
}

/* ------------------------------------------------------------------------ */
/* Container checks (no decoding)                                             */
/* ------------------------------------------------------------------------ */

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
/** Upper bound on chunks walked; a real still image reaches IDAT or the first VP8 payload long before. */
const MAX_CHUNKS = 256

/** The image type the first bytes declare, or `undefined` for anything else (GIF, BMP, SVG, text...). */
export function sniffPictureType(bytes: Uint8Array): AcceptedPictureType | undefined {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (b.length >= 8 && b.subarray(0, 8).equals(PNG_SIGNATURE)) return 'image/png'
  if (b.length >= 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp'
  return undefined
}

/**
 * `true` when the PNG carries an `acTL` (animation control) chunk, which
 * the APNG specification places before the first `IDAT`. The walk stops at
 * `IDAT`, `IEND`, a malformed length or the chunk budget; anything it
 * cannot read is left to the decoder, which refuses malformed data.
 */
export function isAnimatedPng(bytes: Uint8Array): boolean {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (b.length < 8 || !b.subarray(0, 8).equals(PNG_SIGNATURE)) return false
  let offset = 8
  for (let chunks = 0; chunks < MAX_CHUNKS && offset + 8 <= b.length; chunks += 1) {
    const length = b.readUInt32BE(offset)
    const type = b.toString('latin1', offset + 4, offset + 8)
    if (type === 'acTL' || type === 'fcTL' || type === 'fdAT') return true
    if (type === 'IDAT' || type === 'IEND') return false
    if (length > 0x7fffffff) return false
    offset += 12 + length
  }
  return false
}

/**
 * `true` when the WebP container is animated: an extended header (`VP8X`)
 * with the animation flag (bit 1 of the first flags byte), or an `ANIM` or
 * `ANMF` chunk anywhere in the RIFF chunk list. A simple (`VP8 `) or
 * lossless (`VP8L`) first chunk is a still image by definition.
 */
export function isAnimatedWebp(bytes: Uint8Array): boolean {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (b.length < 12 || b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 12) !== 'WEBP') return false
  let offset = 12
  for (let chunks = 0; chunks < MAX_CHUNKS && offset + 8 <= b.length; chunks += 1) {
    const fourcc = b.toString('latin1', offset, offset + 4)
    const length = b.readUInt32LE(offset + 4)
    if (fourcc === 'ANIM' || fourcc === 'ANMF') return true
    if (fourcc === 'VP8X') {
      if (offset + 9 > b.length) return false
      if ((b[offset + 8]! & 0x02) !== 0) return true
    } else if (fourcc === 'VP8 ' || fourcc === 'VP8L') {
      return false
    }
    if (length > 0x7fffffff) return false
    offset += 8 + length + (length % 2)
  }
  return false
}

/** Every refusal that needs no decoding, or `undefined` when the bytes may go to the decoder. */
export function inspectPicture(bytes: Uint8Array, declaredType: string): PictureRejection | undefined {
  if (!isAcceptedPictureType(declaredType)) return 'unsupported_type'
  const sniffed = sniffPictureType(bytes)
  if (sniffed === undefined) return 'malformed'
  if (sniffed !== declaredType) return 'type_mismatch'
  if (sniffed === 'image/png' && isAnimatedPng(bytes)) return 'animated'
  if (sniffed === 'image/webp' && isAnimatedWebp(bytes)) return 'animated'
  return undefined
}

/* ------------------------------------------------------------------------ */
/* Decoding and re-encoding                                                   */
/* ------------------------------------------------------------------------ */

const FORMAT_BY_TYPE: Readonly<Record<AcceptedPictureType, string>> = {
  'image/jpeg': 'jpeg',
  'image/png': 'png',
  'image/webp': 'webp',
}

function decoderOptions(limits: PictureLimits): SharpOptions {
  return {
    limitInputPixels: limits.maxPixels,
    // RGB(A) and CMYK sources only; anything with more channels is refused by the decoder.
    limitInputChannels: 4,
    sequentialRead: true,
    failOn: 'error',
    animated: false,
    pages: 1,
    unlimited: false,
  }
}

/** Dimension rules on the header the decoder read; `undefined` when the source may be decoded. */
export function checkDimensions(width: number | undefined, height: number | undefined, limits: PictureLimits = PROFILE_PICTURE_LIMITS): PictureRejection | undefined {
  if (width === undefined || height === undefined || !Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) return 'malformed'
  if (width < limits.minSide || height < limits.minSide) return 'too_small'
  if (width > limits.maxSide || height > limits.maxSide) return 'too_large'
  if (width * height > limits.maxPixels) return 'too_many_pixels'
  return undefined
}

/**
 * The decoder's own refusal of an image above `limitInputPixels`. The
 * message is matched, never echoed, so the rejection can keep its name;
 * any other decoder failure is reported as `malformed`.
 */
function isPixelLimitRefusal(error: unknown): boolean {
  return error instanceof Error && /pixel limit/i.test(error.message)
}

/**
 * The pipeline. Rejections are `PictureRejectedError`; every other failure
 * of the decoder is reported as `malformed` (its message is kept as the
 * cause for the safe-error serializer, which never logs it).
 */
export async function processProfilePicture(bytes: Uint8Array, declaredType: string, limits: PictureLimits = PROFILE_PICTURE_LIMITS): Promise<ProcessedPicture> {
  const refusal = inspectPicture(bytes, declaredType)
  if (refusal) throw new PictureRejectedError(refusal)
  const expectedFormat = FORMAT_BY_TYPE[declaredType as AcceptedPictureType]

  let metadata: Metadata
  try {
    // The pixel ceiling stays in force for the header read as for the decode: an
    // image above it is refused by the decoder before its header is reported.
    metadata = await sharp(bytes, decoderOptions(limits)).metadata()
  } catch (error) {
    throw new PictureRejectedError(isPixelLimitRefusal(error) ? 'too_many_pixels' : 'malformed', error)
  }
  if (metadata.format !== expectedFormat) throw new PictureRejectedError('type_mismatch')
  if (metadata.pages !== undefined && metadata.pages !== 1) throw new PictureRejectedError('animated')
  // Dimensions as stored, before orientation: both sides are bounded, so the order does not matter.
  const dimension = checkDimensions(metadata.width, metadata.height, limits)
  if (dimension) throw new PictureRejectedError(dimension)

  let output: { data: Buffer; info: OutputInfo }
  try {
    output = await sharp(bytes, decoderOptions(limits))
      .autoOrient()
      .flatten({ background: '#ffffff' })
      .resize(limits.outputSide, limits.outputSide, { fit: 'cover', position: 'centre', withoutEnlargement: false })
      .toColourspace('srgb')
      // Baseline (not progressive): the mozjpeg preset forces progressive scans, so its
      // quantisation features are named individually instead.
      .jpeg({ quality: 82, progressive: false, trellisQuantisation: true, overshootDeringing: true, quantisationTable: 3, chromaSubsampling: '4:2:0' })
      .toBuffer({ resolveWithObject: true })
  } catch (error) {
    throw new PictureRejectedError(isPixelLimitRefusal(error) ? 'too_many_pixels' : 'malformed', error)
  }
  if (output.info.format !== 'jpeg' || output.info.width !== limits.outputSide || output.info.height !== limits.outputSide) {
    throw new PictureRejectedError('malformed')
  }
  if (output.data.byteLength === 0 || output.data.byteLength > limits.maxStoredBytes) throw new PictureRejectedError('output_too_large')
  return { bytes: output.data, width: output.info.width, height: output.info.height, contentType: 'image/jpeg' }
}
