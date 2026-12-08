import { sql } from 'drizzle-orm'
import { check, primaryKey, smallint, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core'
import { bytea, upliftra } from './namespace.js'

/**
 * Email-first registration intents. Mirror of `0007_registration_intents.sql`.
 * One row per canonical address holds only the SHA-256 of the current
 * registration token and its timing; no password, profile, role, legal or
 * IP data is stored before mailbox ownership is proven. There is no foreign
 * key because no account exists yet: completion deletes the row in the same
 * transaction that inserts the account. A resend replaces `token_hash` in
 * place (`issued_at`, `expires_at`, `issue_count` move with it), so every
 * earlier link is invalid the instant the resend commits.
 *
 * Mirror limitation: `email` carries `COLLATE "C"` in SQL (see accounts.ts).
 */
export const registrationIntents = upliftra.table(
  'registration_intents',
  {
    id: uuid('id').notNull().defaultRandom(),
    email: text('email').notNull(),
    tokenHash: bytea('token_hash').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    issuedAt: timestamp('issued_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    issueCount: smallint('issue_count').notNull().default(1),
  },
  (t) => [
    primaryKey({ name: 'registration_intents_pkey', columns: [t.id] }),
    unique('registration_intents_email_key').on(t.email),
    unique('registration_intents_token_hash_key').on(t.tokenHash),
    check('registration_intents_token_hash_length_check', sql.raw('octet_length(token_hash) = 32')),
    check('registration_intents_email_lowercase_check', sql.raw('email = lower(email)')),
    check('registration_intents_email_ascii_check', sql.raw(String.raw`email ~ '^[\x21-\x7e]+$'`)),
    check('registration_intents_email_length_check', sql.raw('char_length(email) BETWEEN 6 AND 254')),
    check('registration_intents_email_shape_check', sql.raw(String.raw`email ~ '^[^@]+@[^@]+\.[^@]+$'`)),
    check('registration_intents_issued_at_check', sql.raw('issued_at >= created_at')),
    check('registration_intents_expires_after_issued_check', sql.raw('expires_at > issued_at')),
    check('registration_intents_lifetime_check', sql.raw("expires_at - issued_at <= interval '2 hours'")),
    check('registration_intents_issue_count_check', sql.raw('issue_count BETWEEN 1 AND 5')),
  ],
)
