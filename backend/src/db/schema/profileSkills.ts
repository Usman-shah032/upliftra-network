import { sql } from 'drizzle-orm'
import { check, foreignKey, primaryKey, smallint, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { accounts } from './accounts.js'
import { upliftra } from './namespace.js'

/**
 * Skills, at most 50 per account (`position` 0..49, unique per account).
 * Mirror of `0008_profiles.sql`. `skill` is the display label; `skill_key`
 * is the canonical key the application derives deterministically before the
 * write (Step C), and the primary key `(account_id, skill_key)` is what makes
 * a skill unique per account. The database deliberately does not relate the
 * key to the label with `lower()`: PostgreSQL's `lower()` and JavaScript's
 * case mapping are not identical across collations, so the derivation lives
 * in one place, in application code, and the SQL keeps only the structural
 * rules (trimmed, 1..60 characters, no control characters, no double space).
 * Rows are replaced as a whole list, never updated, so there is no
 * `updated_at` and no UPDATE grant.
 *
 * Mirror limitation: `skill_key` carries `COLLATE "C"` in SQL (see accounts.ts).
 */
export const profileSkills = upliftra.table(
  'profile_skills',
  {
    accountId: uuid('account_id').notNull(),
    skillKey: text('skill_key').notNull(),
    skill: text('skill').notNull(),
    level: text('level'),
    position: smallint('position').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'profile_skills_pkey', columns: [t.accountId, t.skillKey] }),
    foreignKey({ name: 'profile_skills_account_id_fkey', columns: [t.accountId], foreignColumns: [accounts.id] }).onDelete('cascade'),
    check('profile_skills_skill_key_check', sql.raw(String.raw`skill_key = btrim(skill_key) AND char_length(skill_key) BETWEEN 1 AND 60 AND skill_key !~ '[\x01-\x1f\x7f]' AND skill_key !~ '  '`)),
    check('profile_skills_skill_check', sql.raw(String.raw`skill = btrim(skill) AND char_length(skill) BETWEEN 1 AND 60 AND skill !~ '[\x01-\x1f\x7f]' AND skill !~ '  '`)),
    check('profile_skills_level_check', sql.raw("level IS NULL OR level IN ('beginner', 'intermediate', 'advanced', 'expert')")),
    check('profile_skills_position_check', sql.raw('position BETWEEN 0 AND 49')),
    uniqueIndex('profile_skills_position_key').on(t.accountId, t.position),
  ],
)
