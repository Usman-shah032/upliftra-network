import { sql } from 'drizzle-orm'
import { check, index, primaryKey, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core'
import { upliftra } from './namespace.js'

/**
 * Central account identity. Mirror of `backend/db/migrations/0002_accounts.sql`.
 * Registration is email-first: a row exists only after mailbox ownership was
 * proven through `registration_intents`, so `email_verified_at` is NOT NULL
 * and never later than `created_at`; no unverified account state exists.
 *
 * Mirror limitation: the SQL declares `email` with `COLLATE "C"` so that
 * `lower()`, equality and the unique constraint are locale-independent;
 * drizzle-orm 0.45 has no column collation API, so the SQL file remains the
 * authority for that clause.
 */
export const accounts = upliftra.table(
  'accounts',
  {
    id: uuid('id').notNull().defaultRandom(),
    email: text('email').notNull(),
    displayName: text('display_name').notNull(),
    category: text('category').notNull(),
    status: text('status').notNull().default('active'),
    statusChangedAt: timestamp('status_changed_at', { withTimezone: true }).notNull().defaultNow(),
    emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }).notNull(),
    termsVersion: text('terms_version').notNull(),
    termsAcceptedAt: timestamp('terms_accepted_at', { withTimezone: true }).notNull(),
    privacyVersion: text('privacy_version').notNull(),
    privacyAcknowledgedAt: timestamp('privacy_acknowledged_at', { withTimezone: true }).notNull(),
    deletionRequestedAt: timestamp('deletion_requested_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'accounts_pkey', columns: [t.id] }),
    unique('accounts_email_key').on(t.email),
    check('accounts_email_lowercase_check', sql.raw('email = lower(email)')),
    check('accounts_email_ascii_check', sql.raw(String.raw`email ~ '^[\x21-\x7e]+$'`)),
    check('accounts_email_length_check', sql.raw('char_length(email) BETWEEN 6 AND 254')),
    check('accounts_email_shape_check', sql.raw(String.raw`email ~ '^[^@]+@[^@]+\.[^@]+$'`)),
    check('accounts_display_name_length_check', sql.raw('char_length(display_name) BETWEEN 1 AND 120')),
    check('accounts_display_name_trimmed_check', sql.raw('display_name = btrim(display_name)')),
    check('accounts_category_check', sql.raw("category IN ('student', 'professional', 'mentor', 'recruiter')")),
    check('accounts_status_check', sql.raw("status IN ('active', 'suspended', 'deactivated')")),
    check('accounts_status_changed_at_check', sql.raw('status_changed_at >= created_at')),
    check('accounts_email_verified_at_check', sql.raw('email_verified_at <= created_at')),
    check('accounts_terms_version_check', sql.raw("terms_version ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$'")),
    check('accounts_privacy_version_check', sql.raw("privacy_version ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$'")),
    check('accounts_deletion_request_check', sql.raw("deletion_requested_at IS NULL OR status IN ('deactivated', 'suspended')")),
    check('accounts_updated_at_check', sql.raw('updated_at >= created_at')),
    index('idx_accounts_deletion_due').on(t.deletionRequestedAt).where(sql.raw('deletion_requested_at IS NOT NULL')),
  ],
)
