import { createRateLimiter, type RateLimiter } from '../auth/rateLimit.js'
import { createWorkLimiter, type WorkLimiter } from '../auth/workLimiter.js'
import { systemClock, type Clock } from '../lib/clock.js'
import { createNoneStorage } from '../storage/none.js'
import type { ObjectStorage } from '../storage/types.js'
import type { PictureProcessor } from './pictureImage.js'
import { createPictureService, type PictureService } from './pictureService.js'
import { PROFILE_PICTURE_PROCESSING, PROFILE_PICTURE_UPLOAD, PROFILE_RATE_LIMITS } from './policy.js'
import { createProfileService, type ProfileService } from './services.js'
import type { ProfileStore } from './store.js'

export interface ProfileLimiters {
  readonly readsPerIp: RateLimiter
  readonly writesPerIp: RateLimiter
  readonly picturesPerIp: RateLimiter
}

/** Everything the profile router needs; built once per process by `createProfileModule`. */
export interface ProfileModule {
  readonly service: ProfileService
  readonly pictures: PictureService
  readonly limiters: ProfileLimiters
  /** Admission control for receiving upload bodies (bounded concurrent buffers, bounded queue). */
  readonly uploads: WorkLimiter
  /** Absolute time allowed to receive one upload body (ms); never extended by incoming bytes. */
  readonly uploadDeadlineMs: number
  /** Admission control for picture decoding (bounded parallelism, bounded queue), separate from `uploads`. */
  readonly processing: WorkLimiter
  readonly storage: ObjectStorage
}

export interface CreateProfileModuleOptions {
  readonly store: ProfileStore
  /** Object storage for pictures; absent means the explicit "none" provider (picture routes answer 503). */
  readonly storage?: ObjectStorage
  readonly clock?: Clock
  readonly limiters?: Partial<ProfileLimiters>
  readonly uploads?: WorkLimiter
  readonly uploadDeadlineMs?: number
  readonly processing?: WorkLimiter
  readonly processPicture?: PictureProcessor
  readonly newPictureVersion?: () => string
}

export function createProfileModule(options: CreateProfileModuleOptions): ProfileModule {
  const clock = options.clock ?? systemClock
  const storage = options.storage ?? createNoneStorage()
  return {
    service: createProfileService({ store: options.store, clock }),
    pictures: createPictureService({
      store: options.store,
      storage,
      ...(options.processPicture ? { process: options.processPicture } : {}),
      ...(options.newPictureVersion ? { newVersion: options.newPictureVersion } : {}),
    }),
    limiters: {
      readsPerIp: options.limiters?.readsPerIp ?? createRateLimiter({ rule: PROFILE_RATE_LIMITS.readsPerIp, clock }),
      writesPerIp: options.limiters?.writesPerIp ?? createRateLimiter({ rule: PROFILE_RATE_LIMITS.writesPerIp, clock }),
      picturesPerIp: options.limiters?.picturesPerIp ?? createRateLimiter({ rule: PROFILE_RATE_LIMITS.picturesPerIp, clock }),
    },
    uploads: options.uploads ?? createWorkLimiter(PROFILE_PICTURE_UPLOAD),
    uploadDeadlineMs: options.uploadDeadlineMs ?? PROFILE_PICTURE_UPLOAD.bodyDeadlineMs,
    processing: options.processing ?? createWorkLimiter(PROFILE_PICTURE_PROCESSING),
    storage,
  }
}
