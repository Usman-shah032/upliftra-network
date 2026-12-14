import type { AccountCategory, AccountEventType, AccountStatus, SessionRevokedReason } from '../db/constants.js'
import type { AuthorizationRecords } from './authorization.js'

/**
 * Persistence boundary for authentication. Each method is one use case
 * and, where it writes more than one row, one database transaction with
 * the approved lock order (`registration_intents`, then the `accounts` row
 * with `FOR NO KEY UPDATE`, then `account_passwords`, `sessions`,
 * `account_tokens`; `account_events` last, INSERT only, no RETURNING).
 * Services never see SQL; the Drizzle implementation lives in
 * `store.drizzle.ts` and an in-memory double in `tests/support/`.
 *
 * All times are the database's `now()` (transaction start) in the Drizzle
 * implementation and the injected clock in the double; lookups return
 * timestamps so callers can apply idle and absolute expiry with their own
 * clock.
 */

export interface AccountRecord {
  readonly id: string
  readonly email: string
  readonly displayName: string
  readonly category: AccountCategory
  readonly status: AccountStatus
  readonly createdAt: Date
}

export interface AccountLookup {
  readonly id: string
  readonly status: AccountStatus
}

export interface CredentialLookup {
  readonly accountId: string
  readonly status: AccountStatus
  /** `null` when the account has no password credential. */
  readonly passwordHash: string | null
}

export interface AccountEventInput {
  readonly accountId: string | null
  readonly actorAccountId: string | null
  readonly eventType: AccountEventType
  /** Validated IP literal or `null`; never any other personal datum. */
  readonly ip: string | null
}

export interface RegistrationIntentLookup {
  readonly email: string
  readonly expiresAt: Date
}

export interface StartRegistrationInput {
  readonly email: string
  readonly tokenHash: Buffer
  readonly lifetimeMs: number
  readonly cooldownMs: number
  readonly maxIssues: number
  readonly ip: string | null
}

/**
 * - `duplicate`: an account exists; event recorded, nothing issued.
 * - `started`: a new intent row (or an expired row replaced); send the link.
 * - `resent`: token replaced in place; send the link.
 * - `rejected_cooldown` / `rejected_budget`: nothing issued; event recorded.
 * - `concurrent`: a simultaneous start inserted the row first; nothing issued.
 */
export type StartRegistrationOutcome = 'duplicate' | 'started' | 'resent' | 'rejected_cooldown' | 'rejected_budget' | 'concurrent'

export interface CompleteRegistrationInput {
  readonly tokenHash: Buffer
  readonly displayName: string
  readonly category: AccountCategory
  readonly passwordHash: string
  readonly termsVersion: string
  readonly privacyVersion: string
  readonly ip: string | null
}

export type CompleteRegistrationOutcome =
  | { readonly kind: 'created'; readonly account: AccountRecord }
  | { readonly kind: 'invalid_token' }
  | { readonly kind: 'email_taken' }

export interface SessionRecord {
  readonly id: string
  readonly accountId: string
  readonly remembered: boolean
  readonly createdAt: Date
  readonly lastSeenAt: Date
  readonly expiresAt: Date
  readonly revokedAt: Date | null
}

export interface CreateSessionInput {
  readonly accountId: string
  readonly tokenHash: Buffer
  readonly remembered: boolean
  readonly absoluteMs: number
  readonly userAgent: string | null
  /** The hash the password was verified against; the store re-reads and compares under the lock. */
  readonly expectedPasswordHash: string
  readonly ip: string | null
}

export type CreateSessionOutcome =
  | { readonly kind: 'created'; readonly session: SessionRecord; readonly account: AccountRecord }
  | { readonly kind: 'account_inactive' }
  | { readonly kind: 'credentials_changed' }

export interface SessionLookup {
  readonly session: SessionRecord
  readonly account: AccountRecord
}

export interface RevokeSessionInput {
  readonly sessionId: string
  readonly accountId: string
  readonly reason: SessionRevokedReason
  readonly ip: string | null
}

export interface RevokeAllSessionsInput {
  readonly accountId: string
  readonly reason: SessionRevokedReason
  readonly ip: string | null
}

export interface IssuePasswordResetInput {
  readonly accountId: string
  readonly email: string
  readonly tokenHash: Buffer
  readonly lifetimeMs: number
  readonly ip: string | null
}

export type IssuePasswordResetOutcome = 'issued' | 'account_inactive'

export interface PasswordResetTokenLookup {
  readonly id: string
  readonly accountId: string
  readonly email: string
  readonly expiresAt: Date
  readonly consumedAt: Date | null
  readonly supersededAt: Date | null
}

export interface CompletePasswordResetInput {
  readonly tokenHash: Buffer
  readonly passwordHash: string
  readonly ip: string | null
}

export type CompletePasswordResetOutcome = 'completed' | 'invalid_token' | 'account_inactive'

export interface AuthStore {
  findAccountByEmail(email: string): Promise<AccountLookup | undefined>
  findCredentialsByEmail(email: string): Promise<CredentialLookup | undefined>
  recordEvent(event: AccountEventInput): Promise<void>

  findRegistrationIntent(tokenHash: Buffer): Promise<RegistrationIntentLookup | undefined>
  startRegistration(input: StartRegistrationInput): Promise<StartRegistrationOutcome>
  completeRegistration(input: CompleteRegistrationInput): Promise<CompleteRegistrationOutcome>

  createSession(input: CreateSessionInput): Promise<CreateSessionOutcome>
  findSessionByTokenHash(tokenHash: Buffer): Promise<SessionLookup | undefined>
  touchSession(sessionId: string): Promise<void>
  /** Current member and administrative role rows of one account (read fresh on every protected request). */
  findAuthorization(accountId: string): Promise<AuthorizationRecords>
  revokeSession(input: RevokeSessionInput): Promise<void>
  revokeAllSessions(input: RevokeAllSessionsInput): Promise<number>

  issuePasswordReset(input: IssuePasswordResetInput): Promise<IssuePasswordResetOutcome>
  findPasswordResetToken(tokenHash: Buffer): Promise<PasswordResetTokenLookup | undefined>
  completePasswordReset(input: CompletePasswordResetInput): Promise<CompletePasswordResetOutcome>
}
