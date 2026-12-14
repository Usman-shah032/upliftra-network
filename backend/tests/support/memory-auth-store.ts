import { randomUUID } from 'node:crypto'
import type {
  AccountEventInput,
  AccountLookup,
  AccountRecord,
  AuthStore,
  CompletePasswordResetInput,
  CompletePasswordResetOutcome,
  CompleteRegistrationInput,
  CompleteRegistrationOutcome,
  CreateSessionInput,
  CreateSessionOutcome,
  CredentialLookup,
  IssuePasswordResetInput,
  IssuePasswordResetOutcome,
  PasswordResetTokenLookup,
  RegistrationIntentLookup,
  RevokeAllSessionsInput,
  RevokeSessionInput,
  SessionLookup,
  SessionRecord,
  StartRegistrationInput,
  StartRegistrationOutcome,
} from '../../src/auth/store.js'
import type { AdminRoleRecord, AuthorizationRecords, MemberRoleRecord } from '../../src/auth/authorization.js'
import type { AccountRoleName, AccountRoleStatus, AdminRoleName, SessionRevokedReason } from '../../src/db/constants.js'
import type { Clock } from '../../src/lib/clock.js'

/**
 * In-memory `AuthStore` for service and router tests. It follows the same
 * rules as the SQL (one intent per address, unique token hashes, one live
 * reset token per account, conditional consumption, status checks under
 * the "lock") so that service behaviour can be tested offline. It is a
 * behavioural double, not a database: it proves what the services do with
 * each outcome, never what PostgreSQL does.
 */

interface StoredAccount extends AccountRecord {
  termsVersion: string
  privacyVersion: string
}

interface StoredIntent {
  id: string
  email: string
  tokenHash: string
  createdAt: Date
  issuedAt: Date
  expiresAt: Date
  issueCount: number
}

interface StoredSession extends SessionRecord {
  tokenHash: string
  revokedReason: SessionRevokedReason | null
  userAgent: string | null
}

interface StoredToken extends PasswordResetTokenLookup {
  tokenHash: string
}

export interface StoredEvent extends AccountEventInput {
  readonly occurredAt: Date
}

const key = (hash: Buffer) => hash.toString('hex')

export class MemoryAuthStore implements AuthStore {
  readonly accounts = new Map<string, StoredAccount>()
  readonly passwords = new Map<string, string>()
  readonly roles: Array<{ accountId: string } & MemberRoleRecord> = []
  readonly adminRoles: Array<{ accountId: string } & AdminRoleRecord> = []
  /** Test hook: when set, the next `findAuthorization` throws this error instead of answering. */
  failAuthorizationWith: Error | undefined
  readonly intents = new Map<string, StoredIntent>()
  readonly sessions = new Map<string, StoredSession>()
  readonly tokens = new Map<string, StoredToken>()
  readonly events: StoredEvent[] = []
  /** Test hook: when set, the next transactional method throws this error instead of running. */
  failNextWith: Error | undefined
  /** Test hook: makes the next `startRegistration` report a concurrent insert. */
  simulateConcurrentStart = false

  constructor(private readonly clock: Clock) {}

  private now(): Date {
    return this.clock.now()
  }

  private maybeFail(): void {
    if (this.failNextWith) {
      const error = this.failNextWith
      this.failNextWith = undefined
      throw error
    }
  }

  /** Seeds an active account with a password hash; returns the record. */
  seedAccount(input: { email: string; displayName?: string; category?: AccountRecord['category']; status?: AccountRecord['status']; passwordHash: string }): AccountRecord {
    const account: StoredAccount = {
      id: randomUUID(),
      email: input.email,
      displayName: input.displayName ?? 'Seeded Member',
      category: input.category ?? 'student',
      status: input.status ?? 'active',
      createdAt: this.now(),
      termsVersion: 'seed',
      privacyVersion: 'seed',
    }
    this.accounts.set(account.id, account)
    this.passwords.set(account.id, input.passwordHash)
    return account
  }

  /** Test hook: creates or replaces one member role row (what owner-executed SQL would do). */
  setMemberRole(accountId: string, role: AccountRoleName, status: AccountRoleStatus): void {
    const index = this.roles.findIndex((row) => row.accountId === accountId && row.role === role)
    const requestedAt = index === -1 ? this.now() : this.roles[index]!.requestedAt
    const row = { accountId, role, status, requestedAt, decidedAt: status === 'pending' ? null : this.now() }
    if (index === -1) this.roles.push(row)
    else this.roles[index] = row
  }

  /** Test hook: creates or replaces one administrative role row. */
  setAdminRole(accountId: string, role: AdminRoleName, revoked = false): void {
    const index = this.adminRoles.findIndex((row) => row.accountId === accountId && row.role === role)
    const grantedAt = index === -1 ? this.now() : this.adminRoles[index]!.grantedAt
    const row = { accountId, role, grantedAt, revokedAt: revoked ? this.now() : null }
    if (index === -1) this.adminRoles.push(row)
    else this.adminRoles[index] = row
  }

  async findAuthorization(accountId: string): Promise<AuthorizationRecords> {
    if (this.failAuthorizationWith) {
      const error = this.failAuthorizationWith
      this.failAuthorizationWith = undefined
      throw error
    }
    return {
      memberRoles: this.roles.filter((row) => row.accountId === accountId).map(({ accountId: _ignored, ...row }) => row),
      adminRoles: this.adminRoles.filter((row) => row.accountId === accountId).map(({ accountId: _ignored, ...row }) => row),
    }
  }

  setStatus(accountId: string, status: AccountRecord['status']): void {
    const account = this.accounts.get(accountId)
    if (!account) throw new Error('unknown account')
    this.accounts.set(accountId, { ...account, status })
  }

  private accountByEmail(email: string): StoredAccount | undefined {
    for (const account of this.accounts.values()) if (account.email === email) return account
    return undefined
  }

  private pushEvent(event: AccountEventInput): void {
    this.events.push({ ...event, occurredAt: this.now() })
  }

  async findAccountByEmail(email: string): Promise<AccountLookup | undefined> {
    const account = this.accountByEmail(email)
    return account ? { id: account.id, status: account.status } : undefined
  }

  async findCredentialsByEmail(email: string): Promise<CredentialLookup | undefined> {
    const account = this.accountByEmail(email)
    if (!account) return undefined
    return { accountId: account.id, status: account.status, passwordHash: this.passwords.get(account.id) ?? null }
  }

  async recordEvent(event: AccountEventInput): Promise<void> {
    this.pushEvent(event)
  }

  async findRegistrationIntent(tokenHash: Buffer): Promise<RegistrationIntentLookup | undefined> {
    const intent = this.intents.get(key(tokenHash))
    return intent ? { email: intent.email, expiresAt: intent.expiresAt } : undefined
  }

  async startRegistration(input: StartRegistrationInput): Promise<StartRegistrationOutcome> {
    this.maybeFail()
    const now = this.now()
    const existing = this.accountByEmail(input.email)
    if (existing) {
      this.pushEvent({ accountId: existing.id, actorAccountId: null, eventType: 'registration_duplicate', ip: input.ip })
      return 'duplicate'
    }
    if (this.simulateConcurrentStart) {
      this.simulateConcurrentStart = false
      return 'concurrent'
    }
    let current: StoredIntent | undefined
    for (const intent of this.intents.values()) if (intent.email === input.email) current = intent
    const fresh = (): StoredIntent => ({
      id: randomUUID(),
      email: input.email,
      tokenHash: key(input.tokenHash),
      createdAt: now,
      issuedAt: now,
      expiresAt: new Date(now.getTime() + input.lifetimeMs),
      issueCount: 1,
    })
    if (!current || current.expiresAt <= now) {
      if (current) this.intents.delete(current.tokenHash)
      const row = fresh()
      this.intents.set(row.tokenHash, row)
      this.pushEvent({ accountId: null, actorAccountId: null, eventType: 'registration_started', ip: input.ip })
      return 'started'
    }
    if (current.issueCount >= input.maxIssues) {
      this.pushEvent({ accountId: null, actorAccountId: null, eventType: 'registration_rejected', ip: input.ip })
      return 'rejected_budget'
    }
    if (current.issuedAt.getTime() + input.cooldownMs > now.getTime()) {
      this.pushEvent({ accountId: null, actorAccountId: null, eventType: 'registration_rejected', ip: input.ip })
      return 'rejected_cooldown'
    }
    this.intents.delete(current.tokenHash)
    const replaced: StoredIntent = {
      ...current,
      tokenHash: key(input.tokenHash),
      issuedAt: now,
      expiresAt: new Date(now.getTime() + input.lifetimeMs),
      issueCount: current.issueCount + 1,
    }
    this.intents.set(replaced.tokenHash, replaced)
    this.pushEvent({ accountId: null, actorAccountId: null, eventType: 'registration_resent', ip: input.ip })
    return 'resent'
  }

  async completeRegistration(input: CompleteRegistrationInput): Promise<CompleteRegistrationOutcome> {
    this.maybeFail()
    const now = this.now()
    const intent = this.intents.get(key(input.tokenHash))
    if (!intent || intent.expiresAt <= now) return { kind: 'invalid_token' }
    if (this.accountByEmail(intent.email)) return { kind: 'email_taken' }
    this.intents.delete(intent.tokenHash)
    const account: StoredAccount = {
      id: randomUUID(),
      email: intent.email,
      displayName: input.displayName,
      category: input.category,
      status: 'active',
      createdAt: now,
      termsVersion: input.termsVersion,
      privacyVersion: input.privacyVersion,
    }
    this.accounts.set(account.id, account)
    this.passwords.set(account.id, input.passwordHash)
    this.pushEvent({ accountId: account.id, actorAccountId: account.id, eventType: 'registered', ip: input.ip })
    if (input.category === 'mentor' || input.category === 'recruiter') {
      this.roles.push({ accountId: account.id, role: input.category, status: 'pending', requestedAt: this.now(), decidedAt: null })
      this.pushEvent({ accountId: account.id, actorAccountId: account.id, eventType: 'role_requested', ip: input.ip })
    }
    const { termsVersion: _t, privacyVersion: _p, ...record } = account
    return { kind: 'created', account: record }
  }

  async createSession(input: CreateSessionInput): Promise<CreateSessionOutcome> {
    this.maybeFail()
    const now = this.now()
    const account = this.accounts.get(input.accountId)
    if (!account) return { kind: 'credentials_changed' }
    if (account.status !== 'active') return { kind: 'account_inactive' }
    if (this.passwords.get(account.id) !== input.expectedPasswordHash) return { kind: 'credentials_changed' }
    const session: StoredSession = {
      id: randomUUID(),
      accountId: account.id,
      tokenHash: key(input.tokenHash),
      remembered: input.remembered,
      createdAt: now,
      lastSeenAt: now,
      expiresAt: new Date(now.getTime() + input.absoluteMs),
      revokedAt: null,
      revokedReason: null,
      userAgent: input.userAgent,
    }
    if (this.sessions.has(session.tokenHash)) throw new Error('duplicate session token hash')
    this.sessions.set(session.tokenHash, session)
    this.pushEvent({ accountId: account.id, actorAccountId: account.id, eventType: 'login_succeeded', ip: input.ip })
    const { tokenHash: _h, revokedReason: _r, userAgent: _u, ...record } = session
    const { termsVersion: _t, privacyVersion: _p, ...accountRecord } = account
    return { kind: 'created', session: record, account: accountRecord }
  }

  async findSessionByTokenHash(tokenHash: Buffer): Promise<SessionLookup | undefined> {
    const session = this.sessions.get(key(tokenHash))
    if (!session) return undefined
    const account = this.accounts.get(session.accountId)
    if (!account) return undefined
    const { tokenHash: _h, revokedReason: _r, userAgent: _u, ...record } = session
    const { termsVersion: _t, privacyVersion: _p, ...accountRecord } = account
    return { session: record, account: accountRecord }
  }

  async touchSession(sessionId: string): Promise<void> {
    const now = this.now()
    for (const [hash, session] of this.sessions) {
      if (session.id === sessionId && session.revokedAt === null && session.expiresAt > now) {
        this.sessions.set(hash, { ...session, lastSeenAt: now })
      }
    }
  }

  async revokeSession(input: RevokeSessionInput): Promise<void> {
    this.maybeFail()
    const now = this.now()
    for (const [hash, session] of this.sessions) {
      if (session.id === input.sessionId && session.revokedAt === null) {
        this.sessions.set(hash, { ...session, revokedAt: now, revokedReason: input.reason })
      }
    }
    this.pushEvent({ accountId: input.accountId, actorAccountId: input.accountId, eventType: 'logout', ip: input.ip })
  }

  async revokeAllSessions(input: RevokeAllSessionsInput): Promise<number> {
    this.maybeFail()
    const now = this.now()
    let count = 0
    for (const [hash, session] of this.sessions) {
      if (session.accountId === input.accountId && session.revokedAt === null) {
        this.sessions.set(hash, { ...session, revokedAt: now, revokedReason: input.reason })
        count += 1
      }
    }
    this.pushEvent({ accountId: input.accountId, actorAccountId: input.accountId, eventType: 'logout_all', ip: input.ip })
    return count
  }

  async issuePasswordReset(input: IssuePasswordResetInput): Promise<IssuePasswordResetOutcome> {
    this.maybeFail()
    const now = this.now()
    const account = this.accounts.get(input.accountId)
    if (!account) return 'account_inactive'
    if (account.status !== 'active') {
      this.pushEvent({ accountId: account.id, actorAccountId: null, eventType: 'password_reset_requested', ip: input.ip })
      return 'account_inactive'
    }
    for (const [hash, token] of this.tokens) {
      if (token.accountId === account.id && token.consumedAt === null && token.supersededAt === null) {
        this.tokens.set(hash, { ...token, supersededAt: now })
      }
    }
    const token: StoredToken = {
      id: randomUUID(),
      accountId: account.id,
      email: input.email,
      tokenHash: key(input.tokenHash),
      expiresAt: new Date(now.getTime() + input.lifetimeMs),
      consumedAt: null,
      supersededAt: null,
    }
    if (this.tokens.has(token.tokenHash)) throw new Error('duplicate token hash')
    this.tokens.set(token.tokenHash, token)
    this.pushEvent({ accountId: account.id, actorAccountId: null, eventType: 'password_reset_requested', ip: input.ip })
    return 'issued'
  }

  async findPasswordResetToken(tokenHash: Buffer): Promise<PasswordResetTokenLookup | undefined> {
    const token = this.tokens.get(key(tokenHash))
    if (!token) return undefined
    const { tokenHash: _h, ...record } = token
    return record
  }

  async completePasswordReset(input: CompletePasswordResetInput): Promise<CompletePasswordResetOutcome> {
    this.maybeFail()
    const now = this.now()
    const token = this.tokens.get(key(input.tokenHash))
    if (!token) return 'invalid_token'
    const account = this.accounts.get(token.accountId)
    if (!account) return 'invalid_token'
    if (account.status !== 'active') return 'account_inactive'
    if (token.consumedAt !== null || token.supersededAt !== null || token.expiresAt <= now) return 'invalid_token'
    this.passwords.set(account.id, input.passwordHash)
    for (const [hash, session] of this.sessions) {
      if (session.accountId === account.id && session.revokedAt === null) {
        this.sessions.set(hash, { ...session, revokedAt: now, revokedReason: 'password_reset' })
      }
    }
    this.tokens.set(token.tokenHash, { ...token, consumedAt: now })
    this.pushEvent({ accountId: account.id, actorAccountId: account.id, eventType: 'password_reset_completed', ip: input.ip })
    return 'completed'
  }

  eventTypes(): string[] {
    return this.events.map((event) => event.eventType)
  }
}
