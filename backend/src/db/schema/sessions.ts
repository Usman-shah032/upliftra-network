import { sql } from 'drizzle-orm'
import { boolean, check, foreignKey, index, primaryKey, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core'
import { accounts } from './accounts.js'
import { bytea, upliftra } from './namespace.js'

/**
 * Opaque server-side sessions. Mirror of `0004_sessions.sql`.
 * Only the SHA-256 of the cookie token is stored. Idle expiry is derived
 * from `last_seen_at`; `expires_at` is the absolute limit and the CHECK
 * bounds it to the approved candidate lifetimes.
 */
export const sessions = upliftra.table(
  'sessions',
  {
    id: uuid('id').notNull().defaultRandom(),
    accountId: uuid('account_id').notNull(),
    tokenHash: bytea('token_hash').notNull(),
    remembered: boolean('remembered').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    revokedReason: text('revoked_reason'),
    userAgent: text('user_agent'),
  },
  (t) => [
    primaryKey({ name: 'sessions_pkey', columns: [t.id] }),
    foreignKey({ name: 'sessions_account_id_fkey', columns: [t.accountId], foreignColumns: [accounts.id] }).onDelete('cascade'),
    unique('sessions_token_hash_key').on(t.tokenHash),
    check('sessions_token_hash_length_check', sql.raw('octet_length(token_hash) = 32')),
    check('sessions_expires_after_created_check', sql.raw('expires_at > created_at')),
    check(
      'sessions_absolute_lifetime_check',
      sql.raw(
        "(remembered AND expires_at - created_at <= interval '30 days') OR (NOT remembered AND expires_at - created_at <= interval '24 hours')",
      ),
    ),
    check('sessions_last_seen_check', sql.raw('last_seen_at >= created_at AND last_seen_at <= expires_at')),
    check('sessions_revoked_at_check', sql.raw('revoked_at IS NULL OR revoked_at >= created_at')),
    check('sessions_revocation_consistency_check', sql.raw('(revoked_at IS NULL) = (revoked_reason IS NULL)')),
    check(
      'sessions_revoked_reason_check',
      sql.raw(
        "revoked_reason IS NULL OR revoked_reason IN ('logout', 'logout_all', 'password_change', 'password_reset', 'suspension', 'deactivation', 'admin')",
      ),
    ),
    check('sessions_user_agent_length_check', sql.raw('user_agent IS NULL OR char_length(user_agent) <= 200')),
    index('idx_sessions_account_id').on(t.accountId),
    index('idx_sessions_expires_at').on(t.expiresAt),
  ],
)
