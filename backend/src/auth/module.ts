import type { EmailSender } from '../email/types.js'
import { createLinkBuilder } from '../email/templates.js'
import { systemClock, type Clock } from '../lib/clock.js'
import type { CookiePolicy } from './cookies.js'
import { createScryptHasher, type PasswordHasher } from './password.js'
import { AUTH_RATE_LIMITS } from './policy.js'
import { createRateLimiter, type RateLimiter } from './rateLimit.js'
import {
  createAuthorizationService,
  createPasswordResetService,
  createRegistrationService,
  createSessionService,
  type AuthorizationService,
  type LegalVersions,
  type PasswordResetService,
  type RegistrationService,
  type SessionService,
} from './services.js'
import type { AuthStore } from './store.js'
import type { RandomBytes } from './tokens.js'

export interface AuthLimiters {
  readonly attemptsPerIp: RateLimiter
  readonly loginPerEmail: RateLimiter
  readonly deliveryPerEmail: RateLimiter
  readonly readsPerIp: RateLimiter
}

/** Everything the router needs; built once per process by `createAuthModule`. */
export interface AuthModule {
  readonly registration: RegistrationService
  readonly sessions: SessionService
  readonly authorization: AuthorizationService
  readonly passwordReset: PasswordResetService
  readonly limiters: AuthLimiters
  readonly cookies: CookiePolicy
  readonly appOrigin: string
}

export interface CreateAuthModuleOptions {
  readonly store: AuthStore
  readonly email: EmailSender
  readonly appOrigin: string
  readonly legal: LegalVersions
  readonly cookieSecure: boolean
  readonly clock?: Clock
  readonly hasher?: PasswordHasher
  readonly random?: RandomBytes
  readonly limiters?: Partial<AuthLimiters>
}

export function createAuthModule(options: CreateAuthModuleOptions): AuthModule {
  const clock = options.clock ?? systemClock
  const deps = {
    store: options.store,
    hasher: options.hasher ?? createScryptHasher(),
    email: options.email,
    links: createLinkBuilder(options.appOrigin),
    clock,
    legal: options.legal,
    random: options.random,
  }
  const limiter = (rule: (typeof AUTH_RATE_LIMITS)[keyof typeof AUTH_RATE_LIMITS]) => createRateLimiter({ rule, clock })
  return {
    registration: createRegistrationService(deps),
    sessions: createSessionService(deps),
    authorization: createAuthorizationService(deps),
    passwordReset: createPasswordResetService(deps),
    limiters: {
      attemptsPerIp: options.limiters?.attemptsPerIp ?? limiter(AUTH_RATE_LIMITS.attemptsPerIp),
      loginPerEmail: options.limiters?.loginPerEmail ?? limiter(AUTH_RATE_LIMITS.loginPerEmail),
      deliveryPerEmail: options.limiters?.deliveryPerEmail ?? limiter(AUTH_RATE_LIMITS.deliveryPerEmail),
      readsPerIp: options.limiters?.readsPerIp ?? limiter(AUTH_RATE_LIMITS.readsPerIp),
    },
    cookies: { secure: options.cookieSecure },
    appOrigin: options.appOrigin,
  }
}
