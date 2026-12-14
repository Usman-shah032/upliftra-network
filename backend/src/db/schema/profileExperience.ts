import { sql } from 'drizzle-orm'
import { boolean, check, foreignKey, primaryKey, smallint, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { accounts } from './accounts.js'
import { upliftra } from './namespace.js'

/**
 * Experience records, at most 30 per account (`position` 0..29, unique per
 * account). Mirror of `0008_profiles.sql`. Start is a year and month; the end
 * is either absent or a complete year and month not before the start; a
 * current record has no end. "Not in the future" is an application rule.
 */
export const profileExperience = upliftra.table(
  'profile_experience',
  {
    id: uuid('id').notNull().defaultRandom(),
    accountId: uuid('account_id').notNull(),
    position: smallint('position').notNull(),
    organization: text('organization').notNull(),
    title: text('title').notNull(),
    location: text('location'),
    startYear: smallint('start_year').notNull(),
    startMonth: smallint('start_month').notNull(),
    endYear: smallint('end_year'),
    endMonth: smallint('end_month'),
    isCurrent: boolean('is_current').notNull().default(false),
    description: text('description'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'profile_experience_pkey', columns: [t.id] }),
    foreignKey({ name: 'profile_experience_account_id_fkey', columns: [t.accountId], foreignColumns: [accounts.id] }).onDelete('cascade'),
    check('profile_experience_organization_check', sql.raw(String.raw`organization = btrim(organization) AND char_length(organization) BETWEEN 1 AND 160 AND organization !~ '[\x01-\x1f\x7f]'`)),
    check('profile_experience_title_check', sql.raw(String.raw`title = btrim(title) AND char_length(title) BETWEEN 1 AND 160 AND title !~ '[\x01-\x1f\x7f]'`)),
    check('profile_experience_location_check', sql.raw(String.raw`location IS NULL OR (location = btrim(location) AND char_length(location) BETWEEN 1 AND 120 AND location !~ '[\x01-\x1f\x7f]')`)),
    check('profile_experience_start_year_check', sql.raw('start_year BETWEEN 1900 AND 2100')),
    check('profile_experience_start_month_check', sql.raw('start_month BETWEEN 1 AND 12')),
    check('profile_experience_end_year_check', sql.raw('end_year IS NULL OR end_year BETWEEN 1900 AND 2100')),
    check('profile_experience_end_month_check', sql.raw('end_month IS NULL OR end_month BETWEEN 1 AND 12')),
    check('profile_experience_end_pair_check', sql.raw('(end_year IS NULL) = (end_month IS NULL)')),
    check('profile_experience_end_after_start_check', sql.raw('end_year IS NULL OR (end_year * 12 + end_month) >= (start_year * 12 + start_month)')),
    check('profile_experience_current_check', sql.raw('NOT (is_current AND end_year IS NOT NULL)')),
    check('profile_experience_description_check', sql.raw(String.raw`description IS NULL OR (description = btrim(description) AND char_length(description) BETWEEN 1 AND 2000 AND description !~ '[\x01-\x09\x0b-\x1f\x7f]')`)),
    check('profile_experience_position_check', sql.raw('position BETWEEN 0 AND 29')),
    check('profile_experience_updated_at_check', sql.raw('updated_at >= created_at')),
    uniqueIndex('profile_experience_position_key').on(t.accountId, t.position),
  ],
)
