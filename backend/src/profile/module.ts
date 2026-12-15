import { createRateLimiter, type RateLimiter } from '../auth/rateLimit.js'
import { systemClock, type Clock } from '../lib/clock.js'
import { PROFILE_RATE_LIMITS } from './policy.js'
import { createProfileService, type ProfileService } from './services.js'
import type { ProfileStore } from './store.js'

export interface ProfileLimiters {
  readonly readsPerIp: RateLimiter
  readonly writesPerIp: RateLimiter
}

/** Everything the profile router needs; built once per process by `createProfileModule`. */
export interface ProfileModule {
  readonly service: ProfileService
  readonly limiters: ProfileLimiters
}

export interface CreateProfileModuleOptions {
  readonly store: ProfileStore
  readonly clock?: Clock
  readonly limiters?: Partial<ProfileLimiters>
}

export function createProfileModule(options: CreateProfileModuleOptions): ProfileModule {
  const clock = options.clock ?? systemClock
  return {
    service: createProfileService({ store: options.store, clock }),
    limiters: {
      readsPerIp: options.limiters?.readsPerIp ?? createRateLimiter({ rule: PROFILE_RATE_LIMITS.readsPerIp, clock }),
      writesPerIp: options.limiters?.writesPerIp ?? createRateLimiter({ rule: PROFILE_RATE_LIMITS.writesPerIp, clock }),
    },
  }
}
