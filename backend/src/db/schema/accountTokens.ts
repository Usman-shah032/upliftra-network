import { sql } from 'drizzle-orm'
import { check, foreignKey, index, primaryKey, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { accounts } from './accounts.js'
import { bytea, upliftra } from './namespace.js'

/**
 * Single-use account-bound tokens (password reset). Mirror of
 * `0005_account_tokens.sql`. Registration proof is not here: it lives in
 * `registration_intents` before any account exists. `consumed_at` records actual use;
 * `superseded_at` records invalidation without use; they are mutually
 * exclusive. The partial unique index allows at most one token per account
 * and purpose that is neither consumed nor superseded; an expired token still
 * counts until it is superseded, so issuance must supersede first. A consumed
 * token must have been consumed no later than its expiry (storage backstop;
 * validity at use time is established by the conditional UPDATE, not by the CHECK).
 *
 * Mirror limitation: `email` carries `COLLATE "C"` in SQL (see accounts.ts).
 */
export const accountTokens = upliftra.table(
  'account_tokens',
  {
    id: uuid('id').notNull().defaultRandom(),
    accountId: uuid('account_id').notNull(),
    purpose: text('purpose').notNull(),
    tokenHash: bytea('token_hash').notNull(),
    email: text('email').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    supersededAt: timestamp('superseded_at', { withTimezone: true }),
  },
  (t) => [
    primaryKey({ name: 'account_tokens_pkey', columns: [t.id] }),
    foreignKey({ name: 'account_tokens_account_id_fkey', columns: [t.accountId], foreignColumns: [accounts.id] }).onDelete('cascade'),
    unique('account_tokens_token_hash_key').on(t.tokenHash),
    check('account_tokens_token_hash_length_check', sql.raw('octet_length(token_hash) = 32')),
    check('account_tokens_purpose_check', sql.raw("purpose IN ('password_reset')")),
    check('account_tokens_email_lowercase_check', sql.raw('email = lower(email)')),
    check('account_tokens_email_ascii_check', sql.raw(String.raw`email ~ '^[\x21-\x7e]+$'`)),
    check('account_tokens_email_length_check', sql.raw('char_length(email) BETWEEN 6 AND 254')),
    check('account_tokens_email_shape_check', sql.raw(String.raw`email ~ '^[^@]+@[^@]+\.[^@]+$'`)),
    check('account_tokens_expires_after_created_check', sql.raw('expires_at > created_at')),
    check('account_tokens_lifetime_check', sql.raw("purpose = 'password_reset' AND expires_at - created_at <= interval '30 minutes'")),
    check('account_tokens_consumed_at_check', sql.raw('consumed_at IS NULL OR consumed_at >= created_at')),
    check('account_tokens_consumed_before_expiry_check', sql.raw('consumed_at IS NULL OR consumed_at <= expires_at')),
    check('account_tokens_superseded_at_check', sql.raw('superseded_at IS NULL OR superseded_at >= created_at')),
    check('account_tokens_single_outcome_check', sql.raw('consumed_at IS NULL OR superseded_at IS NULL')),
    index('idx_account_tokens_account_id').on(t.accountId),
    uniqueIndex('account_tokens_one_live_per_purpose')
      .on(t.accountId, t.purpose)
      .where(sql.raw('consumed_at IS NULL AND superseded_at IS NULL')),
  ],
)
