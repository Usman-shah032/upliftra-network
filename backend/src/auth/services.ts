import { randomBytes } from 'node:crypto'
import { REGISTRATION_INTENT_POLICY, SESSION_LIFETIMES, TOKEN_LIFETIMES, type AccountCategory } from '../db/constants.js'
import type { EmailDispatcher } from '../email/dispatcher.js'
import type { OutboundEmail } from '../email/types.js'
import { passwordResetEmail, registrationEmail, type LinkBuilder } from '../email/templates.js'
import { legalVersionMismatch } from '../legal/errors.js'
import { legalRequirements, staleDeclarations, type LegalDeclarations, type LegalVersions } from '../legal/requirements.js'
import type { Clock } from '../lib/clock.js'
import type { Logger } from '../lib/logger.js'
import { computeCapabilities, type AuthorizationRecords, type Capability } from './authorization.js'
import { accountExists, accountInactive, invalidCredentials, passwordRejected, registrationTokenInvalid, resetTokenInvalid } from './errors.js'
import { checkPasswordPolicy, normalizePassword, type PasswordHasher } from './password.js'
import type { AccountRecord, AuthStore, SessionLookup, SessionRecord, StartRegistrationOutcome } from './store.js'
import { generateToken, hashToken, type RandomBytes } from './tokens.js'

/**
 * Use-case layer. Each method validates nothing about the HTTP request
 * (the router has already parsed and canonicalised the body); it decides
 * the outcome, performs the slow work (hashing) outside any transaction,
 * calls exactly one store use case, and hands e-mail to the bounded
 * background dispatcher only after that use case has committed, without
 * waiting for the provider (see `src/email/dispatcher.ts` for why the
 * provider round trip must stay out of the request path). Methods throw
 * `AppError` for client-visible failures and resolve otherwise.
 */

export type { LegalVersions } from '../legal/requirements.js'

export interface AuthServiceDependencies {
  readonly store: AuthStore
  readonly hasher: PasswordHasher
  /** Background delivery; `enqueue` returns synchronously and never throws. */
  readonly delivery: EmailDispatcher
  readonly links: LinkBuilder
  readonly clock: Clock
  readonly legal: LegalVersions
  readonly random?: RandomBytes
}

interface RequestContext {
  readonly ip: string | null
  /** Request-bound logger; lines carry the request id and never any input. */
  readonly log: Logger
}

/* ------------------------------------------------------------------------ */
/* Registration                                                              */
/* ------------------------------------------------------------------------ */

export interface RegistrationService {
  /** Always resolves; the outcome is for logs and tests, never for the response. */
  start(input: RequestContext & { readonly email: string }): Promise<StartRegistrationOutcome>
  /**
   * `legal` is the member's explicit declaration for every document; it
   * must name the current versions (`409 LEGAL_VERSION_MISMATCH` otherwise,
   * checked before anything is hashed or written). The versions recorded
   * are the configured ones, which the check has made equal.
   */
  complete(
    input: RequestContext & {
      readonly token: string
      readonly password: string
      readonly displayName: string
      readonly category: AccountCategory
      readonly legal: LegalDeclarations
    },
  ): Promise<AccountRecord>
}

/**
 * Queues after commit and returns at once. The dispatcher logs every
 * delivery outcome (sent, failed, dropped) safely; nothing about delivery
 * ever changes the response, which is already defined as "accepted".
 */
function deliver(deps: AuthServiceDependencies, log: Logger, message: OutboundEmail, operation: string): void {
  const outcome = deps.delivery.enqueue(message, { operation, log })
  log.info({ operation, delivery: outcome }, 'e-mail handed to delivery')
}

export function createRegistrationService(deps: AuthServiceDependencies): RegistrationService {
  const random = deps.random ?? randomBytes
  const requirements = legalRequirements(deps.legal)
  return {
    async start({ email, ip, log }) {
      const token = generateToken(random)
      const outcome = await deps.store.startRegistration({
        email,
        tokenHash: token.hash,
        lifetimeMs: REGISTRATION_INTENT_POLICY.lifetimeMs,
        cooldownMs: REGISTRATION_INTENT_POLICY.resendCooldownMs,
        maxIssues: REGISTRATION_INTENT_POLICY.maxIssues,
        ip,
      })
      log.info({ operation: 'auth.register.start', outcome }, 'registration start handled')
      if (outcome === 'started' || outcome === 'resent') {
        deliver(deps, log, registrationEmail(email, deps.links.registrationComplete(token.raw)), 'auth.register.email')
      }
      return outcome
    },

    async complete({ token, password, displayName, category, legal, ip, log }) {
      const stale = staleDeclarations(requirements, legal)
      if (stale.length > 0) {
        log.info({ operation: 'auth.register.complete', outcome: 'legal_version_mismatch', documents: stale }, 'registration completion refused')
        throw legalVersionMismatch(stale, 'legal.')
      }
      const tokenHash = hashToken(token)
      const intent = await deps.store.findRegistrationIntent(tokenHash)
      if (!intent || intent.expiresAt.getTime() <= deps.clock.now().getTime()) throw registrationTokenInvalid()

      const policy = checkPasswordPolicy(password, { email: intent.email, displayName })
      if (!policy.ok) throw passwordRejected(policy.reason)
      const passwordHash = await deps.hasher.hash(policy.normalized)

      const outcome = await deps.store.completeRegistration({
        tokenHash,
        displayName,
        category,
        passwordHash,
        termsVersion: deps.legal.termsVersion,
        privacyVersion: deps.legal.privacyVersion,
        adultEligibilityVersion: deps.legal.adultEligibilityVersion,
        ip,
      })
      log.info({ operation: 'auth.register.complete', outcome: outcome.kind }, 'registration completion handled')
      switch (outcome.kind) {
        case 'created':
          return outcome.account
        case 'invalid_token':
          throw registrationTokenInvalid()
        case 'email_taken':
          throw accountExists()
      }
    },
  }
}

/* ------------------------------------------------------------------------ */
/* Sessions                                                                  */
/* ------------------------------------------------------------------------ */

export interface LoginResult {
  readonly account: AccountRecord
  readonly session: SessionRecord
  /** Raw cookie value; exists only in memory until the response is written. */
  readonly token: string
  readonly remembered: boolean
  readonly absoluteMs: number
}

export interface SessionService {
  login(
    input: RequestContext & { readonly email: string; readonly password: string; readonly rememberMe: boolean; readonly userAgent: string | null },
  ): Promise<LoginResult>
  /** Resolves the cookie token to a live session, touching `last_seen_at` when due; `undefined` when not valid. */
  authenticate(token: string): Promise<SessionLookup | undefined>
  logout(input: RequestContext & { readonly current: SessionLookup }): Promise<void>
  logoutAll(input: RequestContext & { readonly current: SessionLookup }): Promise<number>
}

export interface CurrentAuthorization {
  readonly capabilities: readonly Capability[]
  readonly records: AuthorizationRecords
}

export interface AuthorizationService {
  /**
   * Reads the role rows of the signed-in account and applies the policy.
   * Always a fresh lookup: a revocation written by the owner is effective
   * on the next protected request, with no logout. A lookup failure is
   * thrown, never swallowed into an empty grant or a stale one.
   */
  current(current: SessionLookup): Promise<CurrentAuthorization>
}

export function createAuthorizationService(deps: Pick<AuthServiceDependencies, 'store'>): AuthorizationService {
  return {
    async current({ account }) {
      const records = await deps.store.findAuthorization(account.id)
      return { capabilities: computeCapabilities(account, records), records }
    },
  }
}

export function createSessionService(deps: AuthServiceDependencies): SessionService {
  const random = deps.random ?? randomBytes

  return {
    async login({ email, password, rememberMe, userAgent, ip, log }) {
      const supplied = normalizePassword(password)
      const credentials = await deps.store.findCredentialsByEmail(email)

      if (!credentials || credentials.passwordHash === null) {
        await deps.hasher.verifyDummy(supplied)
        await deps.store.recordEvent({ accountId: credentials?.accountId ?? null, actorAccountId: null, eventType: 'login_failed', ip })
        log.info({ operation: 'auth.login', outcome: 'unknown_or_no_credential' }, 'login refused')
        throw invalidCredentials()
      }

      const verified = await deps.hasher.verify(credentials.passwordHash, supplied)
      if (verified !== 'match') {
        if (verified === 'invalid_hash') log.error({ operation: 'auth.login' }, 'stored password hash has an unaccepted format')
        await deps.store.recordEvent({ accountId: credentials.accountId, actorAccountId: null, eventType: 'login_failed', ip })
        log.info({ operation: 'auth.login', outcome: verified }, 'login refused')
        throw invalidCredentials()
      }

      if (credentials.status !== 'active') {
        log.info({ operation: 'auth.login', outcome: 'inactive' }, 'login refused')
        throw accountInactive()
      }

      const lifetime = rememberMe ? SESSION_LIFETIMES.remembered : SESSION_LIFETIMES.normal
      const token = generateToken(random)
      const outcome = await deps.store.createSession({
        accountId: credentials.accountId,
        tokenHash: token.hash,
        remembered: rememberMe,
        absoluteMs: lifetime.absoluteMs,
        userAgent,
        expectedPasswordHash: credentials.passwordHash,
        ip,
      })
      log.info({ operation: 'auth.login', outcome: outcome.kind }, 'login handled')
      switch (outcome.kind) {
        case 'created':
          return { account: outcome.account, session: outcome.session, token: token.raw, remembered: rememberMe, absoluteMs: lifetime.absoluteMs }
        case 'account_inactive':
          throw accountInactive()
        case 'credentials_changed':
          throw invalidCredentials()
      }
    },

    async authenticate(token) {
      const found = await deps.store.findSessionByTokenHash(hashToken(token))
      if (!found) return undefined
      const now = deps.clock.now().getTime()
      const { session, account } = found
      if (session.revokedAt !== null || session.expiresAt.getTime() <= now) return undefined
      const lifetime = session.remembered ? SESSION_LIFETIMES.remembered : SESSION_LIFETIMES.normal
      if (session.lastSeenAt.getTime() + lifetime.idleMs <= now) return undefined
      if (account.status !== 'active') return undefined
      if (now - session.lastSeenAt.getTime() >= SESSION_LIFETIMES.lastSeenTouchIntervalMs) {
        await deps.store.touchSession(session.id)
        return { account, session: { ...session, lastSeenAt: new Date(now) } }
      }
      return found
    },

    async logout({ current, ip, log }) {
      await deps.store.revokeSession({ sessionId: current.session.id, accountId: current.account.id, reason: 'logout', ip })
      log.info({ operation: 'auth.logout' }, 'session revoked')
    },

    async logoutAll({ current, ip, log }) {
      const count = await deps.store.revokeAllSessions({ accountId: current.account.id, reason: 'logout_all', ip })
      log.info({ operation: 'auth.logout_all', revoked: count }, 'all sessions revoked')
      return count
    },
  }
}

/* ------------------------------------------------------------------------ */
/* Password reset                                                            */
/* ------------------------------------------------------------------------ */

export interface PasswordResetService {
  /** Always resolves with the same outcome shape for known and unknown addresses. */
  forgot(input: RequestContext & { readonly email: string }): Promise<void>
  reset(input: RequestContext & { readonly token: string; readonly password: string }): Promise<void>
}

export function createPasswordResetService(deps: AuthServiceDependencies): PasswordResetService {
  const random = deps.random ?? randomBytes

  return {
    async forgot({ email, ip, log }) {
      const account = await deps.store.findAccountByEmail(email)
      if (!account) {
        await deps.store.recordEvent({ accountId: null, actorAccountId: null, eventType: 'password_reset_requested', ip })
        log.info({ operation: 'auth.password.forgot', outcome: 'unknown' }, 'reset request handled')
        return
      }
      const token = generateToken(random)
      const outcome = await deps.store.issuePasswordReset({
        accountId: account.id,
        email,
        tokenHash: token.hash,
        lifetimeMs: TOKEN_LIFETIMES.password_reset,
        ip,
      })
      log.info({ operation: 'auth.password.forgot', outcome }, 'reset request handled')
      if (outcome === 'issued') {
        deliver(deps, log, passwordResetEmail(email, deps.links.passwordReset(token.raw)), 'auth.password.email')
      }
    },

    async reset({ token, password, ip, log }) {
      const tokenHash = hashToken(token)
      const found = await deps.store.findPasswordResetToken(tokenHash)
      const now = deps.clock.now().getTime()
      if (!found || found.consumedAt !== null || found.supersededAt !== null || found.expiresAt.getTime() <= now) throw resetTokenInvalid()

      const policy = checkPasswordPolicy(password, { email: found.email })
      if (!policy.ok) throw passwordRejected(policy.reason)
      const passwordHash = await deps.hasher.hash(policy.normalized)

      const outcome = await deps.store.completePasswordReset({ tokenHash, passwordHash, ip })
      log.info({ operation: 'auth.password.reset', outcome }, 'password reset handled')
      switch (outcome) {
        case 'completed':
          return
        case 'invalid_token':
          throw resetTokenInvalid()
        case 'account_inactive':
          throw accountInactive()
      }
    },
  }
}
