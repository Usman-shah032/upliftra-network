import { and, eq, isNull, ne, or, sql, type SQL } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import {
  ACCOUNT_CATEGORIES,
  ACCOUNT_ROLE_NAMES,
  ACCOUNT_ROLE_STATUSES,
  ACCOUNT_STATUSES,
  ADMIN_ROLE_NAMES,
  LEGAL_ACCEPTANCE_ORIGINS,
  LEGAL_DOCUMENTS,
  type AccountCategory,
  type AccountRoleName,
  type AccountRoleStatus,
  type AccountStatus,
  type AdminRoleName,
  type LegalAcceptanceOrigin,
  type LegalDocument,
} from '../db/constants.js'
import { classifyThrown, withRetry } from '../db/retry.js'
import { accountEvents, accountPasswords, accountRoles, accountTokens, accounts, adminRoles, legalAcceptances, registrationIntents, sessions, type Schema } from '../db/schema/index.js'
import { LEGAL_VERSION_KEYS, type LegalAcceptanceRecord, type LegalVersions } from '../legal/requirements.js'
import type { AdminRoleRecord, AuthorizationRecords, MemberRoleRecord } from './authorization.js'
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
  RecordLegalAcceptanceInput,
  RecordLegalAcceptanceOutcome,
  RegistrationIntentLookup,
  RevokeAllSessionsInput,
  RevokeSessionInput,
  SessionLookup,
  SessionRecord,
  StartRegistrationInput,
  StartRegistrationOutcome,
} from './store.js'

/**
 * `AuthStore` over Drizzle and the managed pool.
 *
 * Every multi-row use case is one transaction. Time comes from the
 * database (`now()`, the transaction start) so cooldown, expiry and
 * consumption are judged by one clock. Lock order follows the README:
 * `registration_intents` row (`FOR UPDATE`), then the `accounts` row
 * (`FOR NO KEY UPDATE`), then `account_passwords`, `sessions`,
 * `account_tokens`, `legal_acceptances`; `account_events` is written last
 * and never with `RETURNING` (the runtime role has INSERT only there).
 * `legal_acceptances` is appended with a column-level INSERT naming exactly
 * the four grantable columns, so both timestamps are the transaction's
 * `now()`; it is never updated or deleted. Serialization
 * failures and deadlocks are retried once; integrity violations are
 * classified by constraint name and mapped to outcomes, never exposed.
 *
 * Offline verification covers the generated SQL and the transaction
 * control sent to a fake driver (`tests/auth-store-drizzle.test.ts`). It
 * does not prove what PostgreSQL does with those statements: that is the
 * owner-run live verification.
 */

type Db = NodePgDatabase<Schema>
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

const nowSql = sql`now()`

/** `now() + <ms>` with an explicit cast so the parameter type is never ambiguous. */
function afterNow(ms: number): SQL {
  return sql`now() + (${ms}::double precision * interval '1 millisecond')`
}

class RollbackSignal<T> extends Error {
  constructor(readonly outcome: T) {
    super('rollback')
    this.name = 'RollbackSignal'
  }
}

function isAccountRoleName(value: string): value is AccountRoleName {
  return (ACCOUNT_ROLE_NAMES as readonly string[]).includes(value)
}

function isAccountRoleStatus(value: string): value is AccountRoleStatus {
  return (ACCOUNT_ROLE_STATUSES as readonly string[]).includes(value)
}

function isAdminRoleName(value: string): value is AdminRoleName {
  return (ADMIN_ROLE_NAMES as readonly string[]).includes(value)
}

function asStatus(value: string): AccountStatus {
  if ((ACCOUNT_STATUSES as readonly string[]).includes(value)) return value as AccountStatus
  throw new RangeError('unexpected account status in database row')
}

function asCategory(value: string): AccountCategory {
  if ((ACCOUNT_CATEGORIES as readonly string[]).includes(value)) return value as AccountCategory
  throw new RangeError('unexpected account category in database row')
}

function isLegalDocument(value: string): value is LegalDocument {
  return (LEGAL_DOCUMENTS as readonly string[]).includes(value)
}

function isLegalOrigin(value: string): value is LegalAcceptanceOrigin {
  return (LEGAL_ACCEPTANCE_ORIGINS as readonly string[]).includes(value)
}

const LEGAL_ACCEPTANCE_COLUMNS = {
  document: legalAcceptances.document,
  version: legalAcceptances.version,
  origin: legalAcceptances.origin,
  acceptedAt: legalAcceptances.acceptedAt,
  recordedAt: legalAcceptances.recordedAt,
}

/** Rows outside the approved vocabularies are schema drift, never evidence: dropped, not guessed. */
function toLegalAcceptances(rows: ReadonlyArray<{ document: string; version: string; origin: string; acceptedAt: Date; recordedAt: Date }>): LegalAcceptanceRecord[] {
  const records: LegalAcceptanceRecord[] = []
  for (const row of rows) {
    if (isLegalDocument(row.document) && isLegalOrigin(row.origin)) {
      records.push({ document: row.document, version: row.version, origin: row.origin, acceptedAt: row.acceptedAt, recordedAt: row.recordedAt })
    }
  }
  return records
}

/**
 * The one statement shape the runtime role may run on `legal_acceptances`:
 * a column-level INSERT naming exactly `account_id`, `document`, `version`
 * and `origin` (the query builder would list every column with DEFAULT,
 * which the grant does not cover), one row per document, every value a
 * parameter. `accepted_at` and `recorded_at` default to the transaction's
 * `now()`. With `onConflict`, a row whose document version already has an
 * explicit record (the partial unique index, `origin <> 'legacy'`) is
 * skipped and only the rows actually written are returned, so a retry or a
 * concurrent acceptance neither duplicates history nor rewrites a timestamp.
 */
function insertExplicitAcceptances(accountId: string, versions: LegalVersions, origin: 'registration' | 'reacceptance', onConflict: 'fail' | 'skip'): SQL {
  const rows = LEGAL_DOCUMENTS.map((document) => sql`(${accountId}, ${document}, ${versions[LEGAL_VERSION_KEYS[document]]}, ${origin})`)
  const statement = sql`insert into ${sql.identifier('upliftra')}.${sql.identifier('legal_acceptances')} ("account_id", "document", "version", "origin") values ${sql.join(rows, sql`, `)}`
  if (onConflict === 'skip') {
    statement.append(sql` on conflict ("account_id", "document", "version") where "origin" <> 'legacy' do nothing returning "document"`)
  }
  return statement
}

const ACCOUNT_COLUMNS = {
  id: accounts.id,
  email: accounts.email,
  displayName: accounts.displayName,
  category: accounts.category,
  status: accounts.status,
  createdAt: accounts.createdAt,
}

const SESSION_COLUMNS = {
  id: sessions.id,
  accountId: sessions.accountId,
  remembered: sessions.remembered,
  createdAt: sessions.createdAt,
  lastSeenAt: sessions.lastSeenAt,
  expiresAt: sessions.expiresAt,
  revokedAt: sessions.revokedAt,
}

function toAccount(row: { id: string; email: string; displayName: string; category: string; status: string; createdAt: Date }): AccountRecord {
  return { ...row, category: asCategory(row.category), status: asStatus(row.status) }
}

function toSession(row: SessionRecord): SessionRecord {
  return { ...row }
}

/** INSERT only, no RETURNING: the only statement shape the runtime role may run on `account_events`. */
function insertEvent(tx: Tx | Db, event: AccountEventInput): Promise<unknown> {
  return tx.insert(accountEvents).values({
    accountId: event.accountId,
    actorAccountId: event.actorAccountId,
    eventType: event.eventType,
    ip: event.ip,
  })
}

export class DrizzleAuthStore implements AuthStore {
  constructor(private readonly db: Db) {}

  /** One retry for 40001 / 40P01 (`db/retry.ts`, shared with the profile store). */
  private withRetry<T>(run: () => Promise<T>): Promise<T> {
    return withRetry(run)
  }

  async findAccountByEmail(email: string): Promise<AccountLookup | undefined> {
    const [row] = await this.db.select({ id: accounts.id, status: accounts.status }).from(accounts).where(eq(accounts.email, email)).limit(1)
    return row ? { id: row.id, status: asStatus(row.status) } : undefined
  }

  async findCredentialsByEmail(email: string): Promise<CredentialLookup | undefined> {
    const [row] = await this.db
      .select({ accountId: accounts.id, status: accounts.status, passwordHash: accountPasswords.passwordHash })
      .from(accounts)
      .leftJoin(accountPasswords, eq(accountPasswords.accountId, accounts.id))
      .where(eq(accounts.email, email))
      .limit(1)
    return row ? { accountId: row.accountId, status: asStatus(row.status), passwordHash: row.passwordHash } : undefined
  }

  async recordEvent(event: AccountEventInput): Promise<void> {
    await insertEvent(this.db, event)
  }

  async findRegistrationIntent(tokenHash: Buffer): Promise<RegistrationIntentLookup | undefined> {
    const [row] = await this.db
      .select({ email: registrationIntents.email, expiresAt: registrationIntents.expiresAt })
      .from(registrationIntents)
      .where(eq(registrationIntents.tokenHash, tokenHash))
      .limit(1)
    return row ?? undefined
  }

  async startRegistration(input: StartRegistrationInput): Promise<StartRegistrationOutcome> {
    const event = (eventType: 'registration_started' | 'registration_resent' | 'registration_rejected') => ({
      accountId: null,
      actorAccountId: null,
      eventType,
      ip: input.ip,
    })
    try {
      return await this.withRetry(() =>
        this.db.transaction(async (tx) => {
          const [existing] = await tx.select({ id: accounts.id }).from(accounts).where(eq(accounts.email, input.email)).limit(1)
          if (existing) {
            await insertEvent(tx, { accountId: existing.id, actorAccountId: null, eventType: 'registration_duplicate', ip: input.ip })
            return 'duplicate'
          }

          const [intent] = await tx
            .select({
              id: registrationIntents.id,
              issueCount: registrationIntents.issueCount,
              expired: sql<boolean>`${registrationIntents.expiresAt} <= now()`,
              cooling: sql<boolean>`${registrationIntents.issuedAt} + (${input.cooldownMs}::double precision * interval '1 millisecond') > now()`,
            })
            .from(registrationIntents)
            .where(eq(registrationIntents.email, input.email))
            .limit(1)
            .for('update')

          if (!intent || intent.expired) {
            if (intent) await tx.delete(registrationIntents).where(eq(registrationIntents.id, intent.id))
            await tx.insert(registrationIntents).values({ email: input.email, tokenHash: input.tokenHash, expiresAt: afterNow(input.lifetimeMs) })
            await insertEvent(tx, event('registration_started'))
            return 'started'
          }
          if (intent.issueCount >= input.maxIssues) {
            await insertEvent(tx, event('registration_rejected'))
            return 'rejected_budget'
          }
          if (intent.cooling) {
            await insertEvent(tx, event('registration_rejected'))
            return 'rejected_cooldown'
          }
          await tx
            .update(registrationIntents)
            .set({
              tokenHash: input.tokenHash,
              issuedAt: nowSql,
              expiresAt: afterNow(input.lifetimeMs),
              issueCount: sql`${registrationIntents.issueCount} + 1`,
            })
            .where(eq(registrationIntents.id, intent.id))
          await insertEvent(tx, event('registration_resent'))
          return 'resent'
        }),
      )
    } catch (error) {
      if (classifyThrown(error)?.constraint === 'registration_intents_email_key') return 'concurrent'
      throw error
    }
  }

  async completeRegistration(input: CompleteRegistrationInput): Promise<CompleteRegistrationOutcome> {
    const role: AccountRoleName | undefined = (ACCOUNT_ROLE_NAMES as readonly string[]).includes(input.category)
      ? (input.category as AccountRoleName)
      : undefined
    try {
      return await this.withRetry(() =>
        this.db.transaction(async (tx): Promise<CompleteRegistrationOutcome> => {
          const [proof] = await tx
            .delete(registrationIntents)
            .where(and(eq(registrationIntents.tokenHash, input.tokenHash), sql`${registrationIntents.expiresAt} > now()`))
            .returning({ email: registrationIntents.email })
          if (!proof) return { kind: 'invalid_token' }

          const [created] = await tx
            .insert(accounts)
            .values({
              email: proof.email,
              displayName: input.displayName,
              category: input.category,
              emailVerifiedAt: nowSql,
              termsVersion: input.termsVersion,
              termsAcceptedAt: nowSql,
              privacyVersion: input.privacyVersion,
              privacyAcknowledgedAt: nowSql,
            })
            .returning(ACCOUNT_COLUMNS)
          if (!created) throw new Error('account insert returned no row')

          await tx.insert(accountPasswords).values({ accountId: created.id, passwordHash: input.passwordHash })
          // The explicit acceptance history of the new account: one `registration` row per document, committed with the account or not at all.
          await tx.execute(insertExplicitAcceptances(created.id, input, 'registration', 'fail'))
          if (role) {
            // Column-level INSERT grant: name exactly the two permitted columns
            // (the query builder would list every column with DEFAULT).
            await tx.execute(sql`insert into ${sql.identifier('upliftra')}.${sql.identifier('account_roles')} ("account_id", "role") values (${created.id}, ${role})`)
          }
          await insertEvent(tx, { accountId: created.id, actorAccountId: created.id, eventType: 'registered', ip: input.ip })
          if (role) await insertEvent(tx, { accountId: created.id, actorAccountId: created.id, eventType: 'role_requested', ip: input.ip })
          return { kind: 'created', account: toAccount(created) }
        }),
      )
    } catch (error) {
      if (classifyThrown(error)?.constraint === 'accounts_email_key') return { kind: 'email_taken' }
      throw error
    }
  }

  async createSession(input: CreateSessionInput): Promise<CreateSessionOutcome> {
    return this.withRetry(() =>
      this.db.transaction(async (tx): Promise<CreateSessionOutcome> => {
        const [account] = await tx
          .select(ACCOUNT_COLUMNS)
          .from(accounts)
          .where(eq(accounts.id, input.accountId))
          .limit(1)
          .for('no key update')
        if (!account) return { kind: 'credentials_changed' }
        if (asStatus(account.status) !== 'active') return { kind: 'account_inactive' }

        const [credential] = await tx
          .select({ passwordHash: accountPasswords.passwordHash })
          .from(accountPasswords)
          .where(eq(accountPasswords.accountId, input.accountId))
          .limit(1)
        if (!credential || credential.passwordHash !== input.expectedPasswordHash) return { kind: 'credentials_changed' }

        const [session] = await tx
          .insert(sessions)
          .values({
            accountId: input.accountId,
            tokenHash: input.tokenHash,
            remembered: input.remembered,
            expiresAt: afterNow(input.absoluteMs),
            userAgent: input.userAgent,
          })
          .returning(SESSION_COLUMNS)
        if (!session) throw new Error('session insert returned no row')
        await insertEvent(tx, { accountId: input.accountId, actorAccountId: input.accountId, eventType: 'login_succeeded', ip: input.ip })
        return { kind: 'created', session: toSession(session), account: toAccount(account) }
      }),
    )
  }

  async findSessionByTokenHash(tokenHash: Buffer): Promise<SessionLookup | undefined> {
    const [row] = await this.db
      .select({ ...SESSION_COLUMNS, email: accounts.email, displayName: accounts.displayName, category: accounts.category, status: accounts.status, accountCreatedAt: accounts.createdAt })
      .from(sessions)
      .innerJoin(accounts, eq(accounts.id, sessions.accountId))
      .where(eq(sessions.tokenHash, tokenHash))
      .limit(1)
    if (!row) return undefined
    const { email, displayName, category, status, accountCreatedAt, ...session } = row
    return {
      session: toSession(session),
      account: toAccount({ id: session.accountId, email, displayName, category, status, createdAt: accountCreatedAt }),
    }
  }

  async findAuthorization(accountId: string): Promise<AuthorizationRecords> {
    const memberRows = await this.db
      .select({ role: accountRoles.role, status: accountRoles.status, requestedAt: accountRoles.requestedAt, decidedAt: accountRoles.decidedAt })
      .from(accountRoles)
      .where(eq(accountRoles.accountId, accountId))
    const adminRows = await this.db
      .select({ role: adminRoles.role, grantedAt: adminRoles.grantedAt, revokedAt: adminRoles.revokedAt })
      .from(adminRoles)
      .where(eq(adminRoles.accountId, accountId))
    // A row outside the approved vocabularies is a schema drift, never a grant: it is dropped, not guessed.
    const memberRoles: MemberRoleRecord[] = []
    for (const row of memberRows) {
      if (isAccountRoleName(row.role) && isAccountRoleStatus(row.status)) {
        memberRoles.push({ role: row.role, status: row.status, requestedAt: row.requestedAt, decidedAt: row.decidedAt })
      }
    }
    const admin: AdminRoleRecord[] = []
    for (const row of adminRows) {
      if (isAdminRoleName(row.role)) admin.push({ role: row.role, grantedAt: row.grantedAt, revokedAt: row.revokedAt })
    }
    return { memberRoles, adminRoles: admin }
  }

  async touchSession(sessionId: string): Promise<void> {
    await this.db
      .update(sessions)
      .set({ lastSeenAt: nowSql })
      .where(and(eq(sessions.id, sessionId), isNull(sessions.revokedAt), sql`${sessions.expiresAt} > now()`))
  }

  async revokeSession(input: RevokeSessionInput): Promise<void> {
    await this.withRetry(() =>
      this.db.transaction(async (tx) => {
        await tx
          .update(sessions)
          .set({ revokedAt: nowSql, revokedReason: input.reason })
          .where(and(eq(sessions.id, input.sessionId), eq(sessions.accountId, input.accountId), isNull(sessions.revokedAt)))
        await insertEvent(tx, { accountId: input.accountId, actorAccountId: input.accountId, eventType: 'logout', ip: input.ip })
      }),
    )
  }

  async revokeAllSessions(input: RevokeAllSessionsInput): Promise<number> {
    return this.withRetry(() =>
      this.db.transaction(async (tx) => {
        const revoked = await tx
          .update(sessions)
          .set({ revokedAt: nowSql, revokedReason: input.reason })
          .where(and(eq(sessions.accountId, input.accountId), isNull(sessions.revokedAt)))
          .returning({ id: sessions.id })
        await insertEvent(tx, { accountId: input.accountId, actorAccountId: input.accountId, eventType: 'logout_all', ip: input.ip })
        return revoked.length
      }),
    )
  }

  async issuePasswordReset(input: IssuePasswordResetInput): Promise<IssuePasswordResetOutcome> {
    return this.withRetry(() =>
      this.db.transaction(async (tx): Promise<IssuePasswordResetOutcome> => {
        const [account] = await tx
          .select({ id: accounts.id, status: accounts.status })
          .from(accounts)
          .where(eq(accounts.id, input.accountId))
          .limit(1)
          .for('no key update')
        if (!account) return 'account_inactive'
        if (asStatus(account.status) !== 'active') {
          // The request is still audited, so probing an inactive account is visible.
          await insertEvent(tx, { accountId: account.id, actorAccountId: null, eventType: 'password_reset_requested', ip: input.ip })
          return 'account_inactive'
        }

        await tx
          .update(accountTokens)
          .set({ supersededAt: nowSql })
          .where(
            and(
              eq(accountTokens.accountId, input.accountId),
              eq(accountTokens.purpose, 'password_reset'),
              isNull(accountTokens.consumedAt),
              isNull(accountTokens.supersededAt),
            ),
          )
        await tx.insert(accountTokens).values({
          accountId: input.accountId,
          purpose: 'password_reset',
          tokenHash: input.tokenHash,
          email: input.email,
          expiresAt: afterNow(input.lifetimeMs),
        })
        await insertEvent(tx, { accountId: input.accountId, actorAccountId: null, eventType: 'password_reset_requested', ip: input.ip })
        return 'issued'
      }),
    )
  }

  async findPasswordResetToken(tokenHash: Buffer): Promise<PasswordResetTokenLookup | undefined> {
    const [row] = await this.db
      .select({
        id: accountTokens.id,
        accountId: accountTokens.accountId,
        email: accountTokens.email,
        expiresAt: accountTokens.expiresAt,
        consumedAt: accountTokens.consumedAt,
        supersededAt: accountTokens.supersededAt,
      })
      .from(accountTokens)
      .where(and(eq(accountTokens.tokenHash, tokenHash), eq(accountTokens.purpose, 'password_reset')))
      .limit(1)
    return row ?? undefined
  }

  async completePasswordReset(input: CompletePasswordResetInput): Promise<CompletePasswordResetOutcome> {
    try {
      return await this.withRetry(() =>
        this.db.transaction(async (tx): Promise<CompletePasswordResetOutcome> => {
          const [token] = await tx
            .select({ id: accountTokens.id, accountId: accountTokens.accountId })
            .from(accountTokens)
            .where(and(eq(accountTokens.tokenHash, input.tokenHash), eq(accountTokens.purpose, 'password_reset')))
            .limit(1)
          if (!token) return 'invalid_token'

          const [account] = await tx
            .select({ id: accounts.id, status: accounts.status })
            .from(accounts)
            .where(eq(accounts.id, token.accountId))
            .limit(1)
            .for('no key update')
          if (!account) return 'invalid_token'
          if (asStatus(account.status) !== 'active') return 'account_inactive'

          const updated = await tx
            .update(accountPasswords)
            .set({ passwordHash: input.passwordHash, updatedAt: nowSql })
            .where(eq(accountPasswords.accountId, account.id))
            .returning({ accountId: accountPasswords.accountId })
          if (updated.length === 0) {
            await tx.insert(accountPasswords).values({ accountId: account.id, passwordHash: input.passwordHash })
          }

          await tx
            .update(sessions)
            .set({ revokedAt: nowSql, revokedReason: 'password_reset' })
            .where(and(eq(sessions.accountId, account.id), isNull(sessions.revokedAt)))

          // Validity is decided here, by the conditional UPDATE against the
          // transaction's now(); zero rows roll back the password change.
          const consumed = await tx
            .update(accountTokens)
            .set({ consumedAt: nowSql })
            .where(
              and(
                eq(accountTokens.id, token.id),
                isNull(accountTokens.consumedAt),
                isNull(accountTokens.supersededAt),
                sql`${accountTokens.expiresAt} > now()`,
              ),
            )
            .returning({ id: accountTokens.id })
          if (consumed.length === 0) throw new RollbackSignal<CompletePasswordResetOutcome>('invalid_token')

          await insertEvent(tx, { accountId: account.id, actorAccountId: account.id, eventType: 'password_reset_completed', ip: input.ip })
          return 'completed'
        }),
      )
    } catch (error) {
      if (error instanceof RollbackSignal) return error.outcome as CompletePasswordResetOutcome
      throw error
    }
  }

  async findLegalAcceptances(accountId: string): Promise<readonly LegalAcceptanceRecord[]> {
    const rows = await this.db.select(LEGAL_ACCEPTANCE_COLUMNS).from(legalAcceptances).where(eq(legalAcceptances.accountId, accountId))
    return toLegalAcceptances(rows)
  }

  async recordLegalAcceptance(input: RecordLegalAcceptanceInput): Promise<RecordLegalAcceptanceOutcome> {
    return this.withRetry(() =>
      this.db.transaction(async (tx): Promise<RecordLegalAcceptanceOutcome> => {
        const [account] = await tx
          .select({ id: accounts.id, status: accounts.status })
          .from(accounts)
          .where(eq(accounts.id, input.accountId))
          .limit(1)
          .for('no key update')
        if (!account || asStatus(account.status) !== 'active') return { kind: 'account_inactive' }

        const written = await tx.execute<{ document: string }>(insertExplicitAcceptances(input.accountId, input.versions, 'reacceptance', 'skip'))
        const inserted = LEGAL_DOCUMENTS.filter((document) => written.rows.some((row) => row.document === document))

        // Read back and verify: whether a row was written now or found already
        // recorded (a retry, a concurrent acceptance, or the registration row
        // itself), every current version must have exactly one explicit record.
        const rows = await tx
          .select(LEGAL_ACCEPTANCE_COLUMNS)
          .from(legalAcceptances)
          .where(
            and(
              eq(legalAcceptances.accountId, input.accountId),
              ne(legalAcceptances.origin, 'legacy'),
              or(...LEGAL_DOCUMENTS.map((document) => and(eq(legalAcceptances.document, document), eq(legalAcceptances.version, input.versions[LEGAL_VERSION_KEYS[document]])))),
            ),
          )
        const acceptances = toLegalAcceptances(rows)
        for (const document of LEGAL_DOCUMENTS) {
          const version = input.versions[LEGAL_VERSION_KEYS[document]]
          const matching = acceptances.filter((record) => record.document === document && record.version === version && record.origin !== 'legacy')
          if (matching.length !== 1) throw new Error('explicit legal acceptance missing or duplicated after insert')
        }

        // The account's own legal columns follow the explicit history: set only
        // for the documents written in this transaction (the same `now()` as
        // their rows); a document already recorded keeps the columns its own
        // transaction set, so a retry rewrites nothing.
        const changes: Partial<{ termsVersion: string; termsAcceptedAt: SQL; privacyVersion: string; privacyAcknowledgedAt: SQL; updatedAt: SQL }> = {}
        if (inserted.includes('terms')) Object.assign(changes, { termsVersion: input.versions.termsVersion, termsAcceptedAt: nowSql })
        if (inserted.includes('privacy')) Object.assign(changes, { privacyVersion: input.versions.privacyVersion, privacyAcknowledgedAt: nowSql })
        if (Object.keys(changes).length > 0) {
          await tx
            .update(accounts)
            .set({ ...changes, updatedAt: nowSql })
            .where(eq(accounts.id, input.accountId))
        }
        return { kind: 'recorded', acceptances, inserted }
      }),
    )
  }
}
