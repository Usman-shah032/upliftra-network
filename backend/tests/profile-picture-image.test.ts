import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import { crc32 } from 'node:zlib'
import sharp from 'sharp'
import { PROFILE_PICTURE_LIMITS } from '../src/db/constants.js'
import {
  checkDimensions,
  inspectPicture,
  isAnimatedPng,
  isAnimatedWebp,
  PICTURE_REJECTION_MESSAGES,
  PictureRejectedError,
  processProfilePicture,
  sniffPictureType,
  type PictureLimits,
  type PictureRejection,
} from '../src/profile/pictureImage.js'
import { BACKEND_DIR, offlineGuard } from './helpers.js'

/**
 * The image pipeline with the real decoder (sharp / libvips), on fixtures
 * generated here: what is accepted, what is refused before decoding, what
 * the decoder refuses, and what the stored derivative looks like (square,
 * JPEG, oriented, flattened, metadata-free, bounded). The animated
 * fixtures are deliberate: an APNG that the decoder reports as a plain
 * single-page PNG, and a spec-shaped animated WebP the decoder does see as
 * two pages; both must be refused.
 */

type Limits = PictureLimits

const create = (width: number, height: number, background: string | { r: number; g: number; b: number; alpha: number }, channels: 3 | 4 = 3) => sharp({ create: { width, height, channels, background } })
const jpeg = (width = 300, height = 200, background = '#ff0000') => create(width, height, background).jpeg().toBuffer()
const png = (width = 300, height = 200, background = '#00ff00') => create(width, height, background).png().toBuffer()
const webp = (width = 300, height = 200) => create(width, height, '#0000ff').webp().toBuffer()

const u24 = (n: number) => Buffer.from([n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff])
const u32le = (n: number) => {
  const b = Buffer.alloc(4)
  b.writeUInt32LE(n)
  return b
}
const u32be = (n: number) => {
  const b = Buffer.alloc(4)
  b.writeUInt32BE(n)
  return b
}
const riffChunk = (fourcc: string, payload: Buffer) => Buffer.concat([Buffer.from(fourcc, 'latin1'), u32le(payload.length), payload, payload.length & 1 ? Buffer.from([0]) : Buffer.alloc(0)])
const riff = (chunks: Buffer[]) => {
  const body = Buffer.concat([Buffer.from('WEBP', 'latin1'), ...chunks])
  return Buffer.concat([Buffer.from('RIFF', 'latin1'), u32le(body.length), body])
}
const pngChunk = (type: string, data: Buffer) => {
  const typed = Buffer.concat([Buffer.from(type, 'latin1'), data])
  return Buffer.concat([u32be(data.length), typed, u32be(crc32(typed))])
}
const IHDR_END = 8 + 4 + 4 + 13 + 4

/** A real PNG with an `acTL` chunk inserted after IHDR, as the APNG specification places it. */
async function apng(): Promise<Buffer> {
  const still = await png(80, 80)
  return Buffer.concat([still.subarray(0, IHDR_END), pngChunk('acTL', Buffer.concat([u32be(2), u32be(0)])), still.subarray(IHDR_END)])
}

/** A spec-shaped animated WebP (VP8X with the animation flag, ANIM, two ANMF frames) built from a real VP8 frame. */
async function animatedWebp(): Promise<Buffer> {
  const still = await create(64, 64, '#00ff00').webp().toBuffer()
  assert.equal(still.toString('latin1', 12, 16), 'VP8 ', 'the generated still is a simple-format WebP')
  const length = still.readUInt32LE(16)
  const vp8 = still.subarray(12, 20 + length + (length & 1))
  const vp8x = riffChunk('VP8X', Buffer.concat([Buffer.from([0x02, 0, 0, 0]), u24(63), u24(63)]))
  const anim = riffChunk('ANIM', Buffer.from([0, 0, 0, 0, 0, 0]))
  const frame = riffChunk('ANMF', Buffer.concat([u24(0), u24(0), u24(63), u24(63), u24(100), Buffer.from([0]), vp8]))
  return riff([vp8x, anim, frame, frame])
}

async function rejection(bytes: Uint8Array, declared: string, limits?: Limits): Promise<PictureRejection> {
  try {
    await (limits ? processProfilePicture(bytes, declared, limits) : processProfilePicture(bytes, declared))
  } catch (error) {
    assert.ok(error instanceof PictureRejectedError, `a PictureRejectedError, got ${String(error)}`)
    return error.reason
  }
  assert.fail('expected the picture to be refused')
}

async function pixel(jpegBytes: Buffer, x: number, y: number): Promise<number[]> {
  const { data, info } = await sharp(jpegBytes).raw().toBuffer({ resolveWithObject: true })
  const at = (y * info.width + x) * info.channels
  return [...data.subarray(at, at + 3)]
}

describe('profile picture pipeline: environment', () => {
  it('runs under the offline network guard', () => {
    assert.equal(offlineGuard().installed, true)
  })

  it('uses the sharp release the manifest declares (reported exactly in the implementation report)', () => {
    const pkg = JSON.parse(readFileSync(new URL('./package.json', BACKEND_DIR), 'utf8')) as { dependencies: Record<string, string> }
    const declared = pkg.dependencies['sharp']!
    assert.match(declared, /^\^0\.35\.\d+$/)
    const [major, minor, patch] = sharp.versions.sharp!.split('.').map(Number)
    const [, , declaredPatch] = declared.slice(1).split('.').map(Number)
    assert.equal(major, 0)
    assert.equal(minor, 35)
    assert.ok(patch! >= declaredPatch!, `installed sharp ${sharp.versions.sharp} satisfies ${declared}`)
    assert.ok(sharp.versions.vips, 'libvips is bundled')
  })
})

describe('profile picture pipeline: checks before decoding', () => {
  it('sniffs only the three accepted containers by magic bytes', async () => {
    assert.equal(sniffPictureType(await jpeg()), 'image/jpeg')
    assert.equal(sniffPictureType(await png()), 'image/png')
    assert.equal(sniffPictureType(await webp()), 'image/webp')
    for (const other of [Buffer.from('GIF89a'), Buffer.from('BM'), Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), Buffer.alloc(0), Buffer.from([0xff, 0xd8]), Buffer.from('RIFF....WAVE')]) {
      assert.equal(sniffPictureType(other), undefined)
    }
  })

  it('refuses a type outside the allowlist, a mismatch between the declared type and the bytes, and bytes that are no image, without decoding', async () => {
    const still = await png()
    assert.equal(inspectPicture(still, 'image/gif'), 'unsupported_type')
    assert.equal(inspectPicture(still, 'image/svg+xml'), 'unsupported_type')
    assert.equal(inspectPicture(still, 'application/octet-stream'), 'unsupported_type')
    assert.equal(inspectPicture(still, 'image/jpeg'), 'type_mismatch')
    assert.equal(inspectPicture(await jpeg(), 'image/png'), 'type_mismatch')
    assert.equal(inspectPicture(await webp(), 'image/jpeg'), 'type_mismatch')
    assert.equal(inspectPicture(Buffer.from('GIF89a....'), 'image/png'), 'malformed')
    assert.equal(inspectPicture(Buffer.alloc(0), 'image/jpeg'), 'malformed')
    assert.equal(inspectPicture(still, 'image/png'), undefined)
    assert.equal(await rejection(still, 'image/gif'), 'unsupported_type')
    assert.equal(await rejection(still, 'image/jpeg'), 'type_mismatch')
    assert.equal(await rejection(Buffer.from('plain text'), 'image/jpeg'), 'malformed')
  })

  it('refuses an APNG by its acTL chunk even though the decoder reports it as a single-page PNG', async () => {
    const animated = await apng()
    assert.equal(sniffPictureType(animated), 'image/png')
    assert.equal(isAnimatedPng(animated), true)
    assert.equal(isAnimatedPng(await png()), false)
    const decoderView = await sharp(animated).metadata()
    assert.equal(decoderView.format, 'png')
    assert.equal(decoderView.pages, undefined, 'the decoder alone would not have refused this file')
    assert.equal(inspectPicture(animated, 'image/png'), 'animated')
    assert.equal(await rejection(animated, 'image/png'), 'animated')
    // Walk safety: a chunk whose declared length runs past the file ends the walk without an exception;
    // an animation marker is refused even then, an unknown chunk is not.
    const brokenMarker = Buffer.concat([animated.subarray(0, IHDR_END), u32be(0x7fffffff), Buffer.from('acTL')])
    assert.equal(isAnimatedPng(brokenMarker), true)
    const brokenOther = Buffer.concat([animated.subarray(0, IHDR_END), u32be(0xffffffff), Buffer.from('tEXt'), Buffer.alloc(4)])
    assert.equal(isAnimatedPng(brokenOther), false)
    assert.equal(isAnimatedPng(Buffer.from('not png')), false)
  })

  it('refuses an animated WebP by its VP8X animation flag or ANIM chunk, and accepts an extended-format still (alpha) WebP', async () => {
    const animated = await animatedWebp()
    assert.equal((await sharp(animated, { animated: true }).metadata()).pages, 2, 'the fixture is a real two-frame animation to the decoder')
    assert.equal(isAnimatedWebp(animated), true)
    assert.equal(inspectPicture(animated, 'image/webp'), 'animated')
    assert.equal(await rejection(animated, 'image/webp'), 'animated')
    // Flag alone, and ANIM alone, are each enough.
    assert.equal(isAnimatedWebp(riff([riffChunk('VP8X', Buffer.concat([Buffer.from([0x02, 0, 0, 0]), u24(63), u24(63)]))])), true)
    assert.equal(isAnimatedWebp(riff([riffChunk('ANIM', Buffer.alloc(6))])), true)
    // Alpha-only extended format is a still image.
    const alphaStill = await create(100, 80, { r: 255, g: 0, b: 0, alpha: 0.5 }, 4).webp().toBuffer()
    assert.equal(alphaStill.toString('latin1', 12, 16), 'VP8X')
    assert.equal(isAnimatedWebp(alphaStill), false)
    assert.equal(inspectPicture(alphaStill, 'image/webp'), undefined)
    const processed = await processProfilePicture(alphaStill, 'image/webp')
    assert.equal(processed.width, 256)
    assert.equal(isAnimatedWebp(await webp()), false)
    assert.equal(isAnimatedWebp(Buffer.from('RIFF....WAVE')), false)
    assert.equal(isAnimatedWebp(riff([riffChunk('VP8 ', Buffer.alloc(10))])), false)
  })

  it('bounds dimensions from the header: both sides within 64..6000 and at most 25 million pixels', () => {
    const { minSide, maxSide, maxPixels } = PROFILE_PICTURE_LIMITS
    assert.equal(checkDimensions(minSide, minSide), undefined)
    assert.equal(checkDimensions(maxSide, maxSide / 2), undefined)
    assert.equal(checkDimensions(minSide - 1, 1000), 'too_small')
    assert.equal(checkDimensions(1000, minSide - 1), 'too_small')
    assert.equal(checkDimensions(maxSide + 1, 100), 'too_large')
    assert.equal(checkDimensions(100, maxSide + 1), 'too_large')
    assert.equal(checkDimensions(5001, 5000), 'too_many_pixels')
    assert.equal(maxSide * maxSide > maxPixels, true, 'the pixel ceiling binds before the side ceiling does on a square')
    for (const bad of [undefined, 0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      assert.equal(checkDimensions(bad, 100), 'malformed', String(bad))
      assert.equal(checkDimensions(100, bad), 'malformed', String(bad))
    }
  })
})

describe('profile picture pipeline: decoding and the stored derivative', () => {
  it('turns a JPEG, a PNG and a WebP into a 256 x 256 baseline JPEG within the stored-size ceiling, in sRGB, with no metadata', async () => {
    for (const [bytes, type] of [
      [await jpeg(), 'image/jpeg'],
      [await png(), 'image/png'],
      [await webp(), 'image/webp'],
      [await create(64, 64, '#123456').png().toBuffer(), 'image/png'],
      [await create(2000, 500, '#654321').jpeg().toBuffer(), 'image/jpeg'],
    ] as const) {
      const out = await processProfilePicture(bytes, type)
      assert.equal(out.contentType, 'image/jpeg', type)
      assert.deepEqual([out.width, out.height], [PROFILE_PICTURE_LIMITS.outputSide, PROFILE_PICTURE_LIMITS.outputSide])
      assert.ok(out.bytes.byteLength > 0 && out.bytes.byteLength <= PROFILE_PICTURE_LIMITS.maxStoredBytes)
      assert.deepEqual([...out.bytes.subarray(0, 3)], [0xff, 0xd8, 0xff], 'JPEG magic')
      const meta = await sharp(out.bytes).metadata()
      assert.equal(meta.format, 'jpeg')
      assert.deepEqual([meta.width, meta.height], [256, 256])
      assert.equal(meta.space, 'srgb')
      assert.equal(meta.channels, 3)
      assert.equal(meta.hasAlpha, false)
      assert.equal(meta.exif, undefined)
      assert.equal(meta.icc, undefined)
      assert.equal(meta.xmp, undefined)
      assert.equal(meta.orientation, undefined)
      assert.equal(meta.isProgressive, false)
    }
  })

  it('applies the EXIF orientation before cropping and drops every metadata block, so the source text never reaches the stored bytes', async () => {
    const marker = 'copyright-marker-never-stored'
    const blue = await create(150, 200, '#0000ff').png().toBuffer()
    const source = await create(300, 200, '#ff0000')
      .composite([{ input: blue, left: 150, top: 0 }])
      .jpeg()
      .withMetadata({ orientation: 6, icc: 'srgb', exif: { IFD0: { Copyright: marker } } })
      .toBuffer()
    const sourceMeta = await sharp(source).metadata()
    assert.equal(sourceMeta.orientation, 6)
    assert.ok(sourceMeta.exif && sourceMeta.icc, 'the source carries EXIF and an ICC profile')
    assert.ok(source.includes(marker))
    const out = await processProfilePicture(source, 'image/jpeg')
    // Orientation 6: the stored left column (red) is the visual top.
    const top = await pixel(out.bytes, 128, 8)
    const bottom = await pixel(out.bytes, 128, 248)
    assert.ok(top[0]! > 200 && top[2]! < 60, `top is red: ${top.join(',')}`)
    assert.ok(bottom[2]! > 200 && bottom[0]! < 60, `bottom is blue: ${bottom.join(',')}`)
    assert.equal(out.bytes.includes(marker), false)
    const meta = await sharp(out.bytes).metadata()
    assert.equal(meta.exif, undefined)
    assert.equal(meta.icc, undefined)
    assert.equal(meta.orientation, undefined)
  })

  it('flattens transparency onto white and converts grey and 16-bit sources to 8-bit sRGB', async () => {
    const transparent = await create(100, 100, { r: 0, g: 0, b: 0, alpha: 0 }, 4).png().toBuffer()
    const flattened = await processProfilePicture(transparent, 'image/png')
    assert.deepEqual(await pixel(flattened.bytes, 128, 128), [255, 255, 255])
    const grey = await sharp({ create: { width: 120, height: 120, channels: 3, background: '#808080' } }).toColourspace('b-w').png().toBuffer()
    assert.equal((await sharp(grey).metadata()).channels, 1)
    const greyOut = await processProfilePicture(grey, 'image/png')
    assert.equal((await sharp(greyOut.bytes).metadata()).channels, 3)
    const deep = await sharp({ create: { width: 120, height: 120, channels: 3, background: '#336699' } }).toColourspace('rgb16').png().toBuffer()
    assert.equal((await sharp(deep).metadata()).depth, 'ushort')
    assert.equal((await sharp((await processProfilePicture(deep, 'image/png')).bytes).metadata()).depth, 'uchar')
  })

  it('refuses truncated and corrupt data from the decoder as malformed', async () => {
    const big = await create(1200, 900, { r: 10, g: 200, b: 30, alpha: 1 }, 3).jpeg().toBuffer()
    const truncatedJpeg = big.subarray(0, Math.floor(big.length / 2))
    assert.equal(await rejection(truncatedJpeg, 'image/jpeg'), 'malformed')
    const wholePng = await png(400, 400)
    assert.equal(await rejection(wholePng.subarray(0, Math.floor(wholePng.length * 0.6)), 'image/png'), 'malformed')
    const wholeWebp = await webp(400, 400)
    assert.equal(await rejection(wholeWebp.subarray(0, Math.floor(wholeWebp.length / 2)), 'image/webp'), 'malformed')
    const garbage = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(500, 0x5a)])
    assert.equal(await rejection(garbage, 'image/jpeg'), 'malformed')
    const headerOnly = (await png()).subarray(0, IHDR_END)
    assert.equal(await rejection(headerOnly, 'image/png'), 'malformed')
  })

  it('refuses sources outside the dimension bounds before decoding the pixels', async () => {
    assert.equal(await rejection(await png(10, 10), 'image/png'), 'too_small')
    assert.equal(await rejection(await jpeg(63, 64), 'image/jpeg'), 'too_small')
    assert.equal(await rejection(await jpeg(64, 63), 'image/jpeg'), 'too_small')
    assert.equal(await rejection(await jpeg(PROFILE_PICTURE_LIMITS.maxSide + 1, 64), 'image/jpeg'), 'too_large')
    assert.equal(await rejection(await png(64, PROFILE_PICTURE_LIMITS.maxSide + 1), 'image/png'), 'too_large')
    const tight: Limits = { ...PROFILE_PICTURE_LIMITS, maxPixels: 300 * 200 - 1 }
    assert.equal(await rejection(await jpeg(300, 200), 'image/jpeg', tight), 'too_many_pixels')
    const exact: Limits = { ...PROFILE_PICTURE_LIMITS, maxPixels: 300 * 200 }
    assert.equal((await processProfilePicture(await jpeg(300, 200), 'image/jpeg', exact)).width, 256)
  })

  it('refuses a derivative that would exceed the stored-size ceiling instead of storing it', async () => {
    const limits: Limits = { ...PROFILE_PICTURE_LIMITS, maxStoredBytes: 100 }
    assert.equal(await rejection(await jpeg(), 'image/jpeg', limits), 'output_too_large')
  })

  it('names every refusal with a fixed message that states the limit and nothing about the upload', () => {
    assert.deepEqual(Object.keys(PICTURE_REJECTION_MESSAGES).sort(), ['animated', 'malformed', 'output_too_large', 'too_large', 'too_many_pixels', 'too_small', 'type_mismatch', 'unsupported_type'])
    assert.ok(PICTURE_REJECTION_MESSAGES.too_small.includes(String(PROFILE_PICTURE_LIMITS.minSide)))
    assert.ok(PICTURE_REJECTION_MESSAGES.too_large.includes(String(PROFILE_PICTURE_LIMITS.maxSide)))
    assert.ok(PICTURE_REJECTION_MESSAGES.too_many_pixels.includes('25 million'))
    assert.ok(PICTURE_REJECTION_MESSAGES.unsupported_type.includes('JPEG, PNG or WebP'))
    const error = new PictureRejectedError('malformed', new Error('VipsJpeg: premature end of JPEG image'))
    assert.equal(error.message, 'picture rejected (malformed)')
    assert.equal(error.name, 'PictureRejectedError')
  })
})
