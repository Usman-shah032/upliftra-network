import { createRateLimiter, type RateLimiter } from '../auth/rateLimit.js'
import { systemClock, type Clock } from '../lib/clock.js'
import type { PictureService } from '../profile/pictureService.js'
import type { ProfileStore } from '../profile/store.js'
import { MEMBERS_RATE_LIMITS } from './policy.js'
import { createMembersService, type MembersService } from './service.js'
import type { MembersStore } from './store.js'

export interface MembersLimiters {
  readonly readsPerIp: RateLimiter
}

/** Everything the members router needs; built once per process by `createMembersModule`. */
export interface MembersModule {
  readonly service: MembersService
  readonly limiters: MembersLimiters
}

export interface CreateMembersModuleOptions {
  readonly store: MembersStore
  /** The profile store of the same database: a visible member's records are read through it. */
  readonly profiles: ProfileStore
  /** The picture service of the profile module: a visible member's picture bytes are read through it. */
  readonly pictures: PictureService
  readonly clock?: Clock
  readonly limiters?: Partial<MembersLimiters>
}

export function createMembersModule(options: CreateMembersModuleOptions): MembersModule {
  const clock = options.clock ?? systemClock
  return {
    service: createMembersService({ store: options.store, profiles: options.profiles, pictures: options.pictures }),
    limiters: {
      readsPerIp: options.limiters?.readsPerIp ?? createRateLimiter({ rule: MEMBERS_RATE_LIMITS.readsPerIp, clock }),
    },
  }
}
