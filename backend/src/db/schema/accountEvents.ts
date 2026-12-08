import { sql } from 'drizzle-orm'
import { bigint, check, index, inet, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { upliftra } from './namespace.js'

/**
 * Append-only security audit trail. Mirror of `0006_account_events.sql`.
 * `account_id` and `actor_account_id` deliberately have no foreign key so
 * that the trail keeps its identifier for the retention window after an
 * account is deleted; those identifiers are pseudonymous, not anonymous.
 * The runtime role may only INSERT (never RETURNING, never SELECT).
 * Pre-account registration events (`registration_started`, `registration_resent`,
 * `registration_rejected`) carry a NULL `account_id`.
 * Never stores passwords, raw tokens, hashes, cookies, request bodies or
 * email addresses; `ip` is the only personal datum and is nulled by the
 * provisional 90-day retention process.
 */
export const accountEvents = upliftra.table(
  'account_events',
  {
    id: bigint('id', { mode: 'bigint' }).notNull().generatedAlwaysAsIdentity(),
    accountId: uuid('account_id'),
    actorAccountId: uuid('actor_account_id'),
    eventType: text('event_type').notNull(),
    ip: inet('ip'),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'account_events_pkey', columns: [t.id] }),
    check(
      'account_events_event_type_check',
      sql.raw(
        "event_type IN ('registered', 'registration_duplicate', 'registration_started', 'registration_resent', 'registration_rejected', 'login_succeeded', 'login_failed', 'logout', 'logout_all', 'password_reset_requested', 'password_reset_completed', 'password_changed', 'role_requested', 'role_approved', 'role_suspended', 'role_revoked', 'admin_role_granted', 'admin_role_revoked', 'account_suspended', 'account_reinstated', 'account_deactivated', 'account_reactivated', 'deletion_requested', 'deletion_cancelled', 'account_deleted')",
      ),
    ),
    index('idx_account_events_account_time').on(t.accountId, t.occurredAt.desc()),
  ],
)
