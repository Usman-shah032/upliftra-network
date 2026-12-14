import { sql } from 'drizzle-orm'
import { check, foreignKey, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { accounts } from './accounts.js'
import { upliftra } from './namespace.js'

/**
 * Member profile head, one row per account. Mirror of `0008_profiles.sql`.
 * The row is created lazily by the first profile write; an account without a
 * row reads as an empty profile with `visibility = 'private'`. Display name
 * stays in `accounts`. Text columns are trimmed, bounded and free of control
 * characters by CHECK; `about` may contain line feeds. `visibility` is stored
 * metadata only: no read path discloses a profile to another member in
 * Phase 7G. Cascades with the account; the runtime role may never delete it.
 */
export const profiles = upliftra.table(
  'profiles',
  {
    accountId: uuid('account_id').notNull(),
    headline: text('headline'),
    about: text('about'),
    location: text('location'),
    visibility: text('visibility').notNull().default('private'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'profiles_pkey', columns: [t.accountId] }),
    foreignKey({ name: 'profiles_account_id_fkey', columns: [t.accountId], foreignColumns: [accounts.id] }).onDelete('cascade'),
    check('profiles_headline_check', sql.raw(String.raw`headline IS NULL OR (headline = btrim(headline) AND char_length(headline) BETWEEN 1 AND 120 AND headline !~ '[\x01-\x1f\x7f]')`)),
    check('profiles_about_check', sql.raw(String.raw`about IS NULL OR (about = btrim(about) AND char_length(about) BETWEEN 1 AND 2000 AND about !~ '[\x01-\x09\x0b-\x1f\x7f]')`)),
    check('profiles_location_check', sql.raw(String.raw`location IS NULL OR (location = btrim(location) AND char_length(location) BETWEEN 1 AND 120 AND location !~ '[\x01-\x1f\x7f]')`)),
    check('profiles_visibility_check', sql.raw("visibility IN ('private', 'members')")),
    check('profiles_updated_at_check', sql.raw('updated_at >= created_at')),
  ],
)
