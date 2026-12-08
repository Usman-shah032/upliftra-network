import { sql } from 'drizzle-orm'
import { check, primaryKey, text, timestamp } from 'drizzle-orm/pg-core'
import { upliftra } from './namespace.js'

/**
 * Migration history, written only by the migrator inside each migration's
 * single transaction. Mirror of `0001_schema_migrations.sql`. The runtime
 * role has no privilege on it; the application never reads or writes it.
 * `checksum` is the SHA-256 of the migration file supplied by the owner from
 * `journal.json`; it is never embedded in the file it describes.
 */
export const schemaMigrations = upliftra.table(
  'schema_migrations',
  {
    version: text('version').notNull(),
    name: text('name').notNull(),
    checksum: text('checksum').notNull(),
    appliedAt: timestamp('applied_at', { withTimezone: true }).notNull().defaultNow(),
    appliedBy: text('applied_by').notNull().default(sql`current_user`),
  },
  (t) => [
    primaryKey({ name: 'schema_migrations_pkey', columns: [t.version] }),
    check('schema_migrations_version_check', sql.raw("version ~ '^[0-9]{4}$'")),
    check('schema_migrations_name_check', sql.raw("name ~ '^[a-z][a-z0-9_]{0,63}$'")),
    check('schema_migrations_checksum_check', sql.raw("checksum ~ '^[0-9a-f]{64}$'")),
  ],
)
