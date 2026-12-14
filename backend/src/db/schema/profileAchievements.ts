import { sql } from 'drizzle-orm'
import { check, foreignKey, primaryKey, smallint, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { accounts } from './accounts.js'
import { upliftra } from './namespace.js'

/**
 * Qualifications and achievements, at most 30 per account (`position` 0..29,
 * unique per account). Mirror of `0008_profiles.sql`. `kind` is a closed
 * vocabulary; an issue date is an optional year with an optional month (a
 * month needs a year). Credential URLs and profile images are deferred and
 * have no column here.
 */
export const profileAchievements = upliftra.table(
  'profile_achievements',
  {
    id: uuid('id').notNull().defaultRandom(),
    accountId: uuid('account_id').notNull(),
    position: smallint('position').notNull(),
    kind: text('kind').notNull(),
    title: text('title').notNull(),
    issuer: text('issuer'),
    issuedYear: smallint('issued_year'),
    issuedMonth: smallint('issued_month'),
    description: text('description'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'profile_achievements_pkey', columns: [t.id] }),
    foreignKey({ name: 'profile_achievements_account_id_fkey', columns: [t.accountId], foreignColumns: [accounts.id] }).onDelete('cascade'),
    check('profile_achievements_kind_check', sql.raw("kind IN ('qualification', 'certification', 'award', 'publication', 'other')")),
    check('profile_achievements_title_check', sql.raw(String.raw`title = btrim(title) AND char_length(title) BETWEEN 1 AND 160 AND title !~ '[\x01-\x1f\x7f]'`)),
    check('profile_achievements_issuer_check', sql.raw(String.raw`issuer IS NULL OR (issuer = btrim(issuer) AND char_length(issuer) BETWEEN 1 AND 160 AND issuer !~ '[\x01-\x1f\x7f]')`)),
    check('profile_achievements_issued_year_check', sql.raw('issued_year IS NULL OR issued_year BETWEEN 1900 AND 2100')),
    check('profile_achievements_issued_month_check', sql.raw('issued_month IS NULL OR issued_month BETWEEN 1 AND 12')),
    check('profile_achievements_issued_pair_check', sql.raw('issued_month IS NULL OR issued_year IS NOT NULL')),
    check('profile_achievements_description_check', sql.raw(String.raw`description IS NULL OR (description = btrim(description) AND char_length(description) BETWEEN 1 AND 1000 AND description !~ '[\x01-\x09\x0b-\x1f\x7f]')`)),
    check('profile_achievements_position_check', sql.raw('position BETWEEN 0 AND 29')),
    check('profile_achievements_updated_at_check', sql.raw('updated_at >= created_at')),
    uniqueIndex('profile_achievements_position_key').on(t.accountId, t.position),
  ],
)
