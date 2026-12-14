import { sql } from 'drizzle-orm'
import { boolean, check, foreignKey, primaryKey, smallint, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { accounts } from './accounts.js'
import { upliftra } from './namespace.js'

/**
 * Education records, at most 20 per account. Mirror of `0008_profiles.sql`.
 * The ceiling is a database fact: `position` is bounded to 0..19 by CHECK and
 * unique per account by `profile_education_position_key`, so a twenty-first
 * row is unrepresentable whatever the application does. Years are plain
 * `smallint` values (the lint allows no `date` column); "not in the future"
 * is an application rule. A current record has no end year.
 */
export const profileEducation = upliftra.table(
  'profile_education',
  {
    id: uuid('id').notNull().defaultRandom(),
    accountId: uuid('account_id').notNull(),
    position: smallint('position').notNull(),
    institution: text('institution').notNull(),
    qualification: text('qualification').notNull(),
    fieldOfStudy: text('field_of_study'),
    startYear: smallint('start_year').notNull(),
    endYear: smallint('end_year'),
    isCurrent: boolean('is_current').notNull().default(false),
    description: text('description'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'profile_education_pkey', columns: [t.id] }),
    foreignKey({ name: 'profile_education_account_id_fkey', columns: [t.accountId], foreignColumns: [accounts.id] }).onDelete('cascade'),
    check('profile_education_institution_check', sql.raw(String.raw`institution = btrim(institution) AND char_length(institution) BETWEEN 1 AND 160 AND institution !~ '[\x01-\x1f\x7f]'`)),
    check('profile_education_qualification_check', sql.raw(String.raw`qualification = btrim(qualification) AND char_length(qualification) BETWEEN 1 AND 160 AND qualification !~ '[\x01-\x1f\x7f]'`)),
    check('profile_education_field_of_study_check', sql.raw(String.raw`field_of_study IS NULL OR (field_of_study = btrim(field_of_study) AND char_length(field_of_study) BETWEEN 1 AND 160 AND field_of_study !~ '[\x01-\x1f\x7f]')`)),
    check('profile_education_start_year_check', sql.raw('start_year BETWEEN 1900 AND 2100')),
    check('profile_education_end_year_check', sql.raw('end_year IS NULL OR (end_year BETWEEN 1900 AND 2100 AND end_year >= start_year)')),
    check('profile_education_current_check', sql.raw('NOT (is_current AND end_year IS NOT NULL)')),
    check('profile_education_description_check', sql.raw(String.raw`description IS NULL OR (description = btrim(description) AND char_length(description) BETWEEN 1 AND 1000 AND description !~ '[\x01-\x09\x0b-\x1f\x7f]')`)),
    check('profile_education_position_check', sql.raw('position BETWEEN 0 AND 19')),
    check('profile_education_updated_at_check', sql.raw('updated_at >= created_at')),
    uniqueIndex('profile_education_position_key').on(t.accountId, t.position),
  ],
)
