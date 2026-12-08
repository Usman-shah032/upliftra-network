import { sql } from 'drizzle-orm'
import { check, foreignKey, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { accounts } from './accounts.js'
import { upliftra } from './namespace.js'

/**
 * One password hash per account, kept apart from `accounts` so that ordinary
 * account reads never return a hash. Mirror of `0002_accounts.sql`.
 * The CHECK is a storage-format bound (PHC string, bounded length); algorithm
 * and parameter policy are application validation in a later phase.
 */
export const accountPasswords = upliftra.table(
  'account_passwords',
  {
    accountId: uuid('account_id').notNull(),
    passwordHash: text('password_hash').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'account_passwords_pkey', columns: [t.accountId] }),
    foreignKey({ name: 'account_passwords_account_id_fkey', columns: [t.accountId], foreignColumns: [accounts.id] }).onDelete('cascade'),
    check(
      'account_passwords_hash_format_check',
      sql.raw(String.raw`password_hash ~ '^\$[a-z0-9-]{1,32}\$' AND char_length(password_hash) <= 512`),
    ),
  ],
)
