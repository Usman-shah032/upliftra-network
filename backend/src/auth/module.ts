import { ACCOUNT_CATEGORIES, type AccountCategory } from '../db/constants.js'
import { createEmailDispatcher, type EmailDispatcher } from '../email/dispatcher.js'
import { createLinkBuilder } from '../email/templates.js'
import type { EmailSender } from '../email/types.js'
import { systemClock, type Clock } from '../lib/clock.js'
import { createLegalService, type LegalService } from '../legal/services.js'
import type { Logger } from '../lib/logger.js'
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
  readonly legalWritesPerIp: RateLimiter
}

/** Everything the routers need; built once per process by `createAuthModule`. */
export interface AuthModule {
  readonly registration: RegistrationService
  readonly sessions: SessionService
  readonly authorization: AuthorizationService
  readonly passwordReset: PasswordResetService
  /** Legal requirements, compliance status and re-acceptance (Phase 8A.2 step B); shares the store and the configured versions. */
  readonly legal: LegalService
  /** Whether the registration routes accept new accounts (`REGISTRATION_OPEN`); published by `GET /legal/requirements`. */
  readonly registrationOpen: boolean
  /** The categories `POST /register/complete` accepts (`REGISTRATION_CATEGORIES`); published by `GET /legal/requirements`. */
  readonly registrationCategories: readonly AccountCategory[]
  readonly limiters: AuthLimiters
  readonly cookies: CookiePolicy
  readonly appOrigin: string
  /** Background e-mail delivery; the entry point drains it at shutdown. */
  readonly delivery: EmailDispatcher
}

export interface CreateAuthModuleOptions {
  readonly store: AuthStore
  readonly email: EmailSender
  /** Process logger for the dispatcher's own lines (drain results). */
  readonly logger: Logger
  /** Test hook: a dispatcher with other limits; by default one is built over `email` with the production limits. */
  readonly delivery?: EmailDispatcher
  readonly appOrigin: string
  readonly legal: LegalVersions
  readonly cookieSecure: boolean
  /** Omitted means open (tests and the development default); production passes the configured value. */
  readonly registrationOpen?: boolean
  /** Omitted means every category (tests and the development default); production passes the configured list. */
  readonly registrationCategories?: readonly AccountCategory[]
  readonly clock?: Clock
  readonly hasher?: PasswordHasher
  readonly random?: RandomBytes
  readonly limiters?: Partial<AuthLimiters>
}

export function createAuthModule(options: CreateAuthModuleOptions): AuthModule {
  const clock = options.clock ?? systemClock
  const delivery = options.delivery ?? createEmailDispatcher({ sender: options.email, logger: options.logger })
  const deps = {
    store: options.store,
    hasher: options.hasher ?? createScryptHasher(),
    delivery,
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
    legal: createLegalService({ store: options.store, legal: options.legal }),
    registrationOpen: options.registrationOpen ?? true,
    registrationCategories: options.registrationCategories ?? ACCOUNT_CATEGORIES,
    limiters: {
      attemptsPerIp: options.limiters?.attemptsPerIp ?? limiter(AUTH_RATE_LIMITS.attemptsPerIp),
      loginPerEmail: options.limiters?.loginPerEmail ?? limiter(AUTH_RATE_LIMITS.loginPerEmail),
      deliveryPerEmail: options.limiters?.deliveryPerEmail ?? limiter(AUTH_RATE_LIMITS.deliveryPerEmail),
      readsPerIp: options.limiters?.readsPerIp ?? limiter(AUTH_RATE_LIMITS.readsPerIp),
      legalWritesPerIp: options.limiters?.legalWritesPerIp ?? limiter(AUTH_RATE_LIMITS.legalWritesPerIp),
    },
    cookies: { secure: options.cookieSecure },
    appOrigin: options.appOrigin,
    delivery,
  }
}
