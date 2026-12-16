import { sql } from 'drizzle-orm'
import { bigint, check, foreignKey, primaryKey, smallint, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { accounts } from './accounts.js'
import { upliftra } from './namespace.js'

/**
 * Profile picture metadata, at most one row per account. Mirror of
 * `0009_profile_pictures.sql` (prepared; not applied anywhere). The image
 * bytes never enter the database: the row names the object in the private
 * bucket (`<account id>/<version>.jpg`, enforced by CHECK), its immutable
 * random version, and the facts of the stored derivative (JPEG, 256 x 256,
 * at most 512 KiB). A replacement writes a new version and a new object
 * key into the same row; the previous object is deleted afterwards, outside
 * the transaction. Cascades with the account.
 */
export const profilePictures = upliftra.table(
  'profile_pictures',
  {
    accountId: uuid('account_id').notNull(),
    version: text('version').notNull(),
    objectKey: text('object_key').notNull(),
    contentType: text('content_type').notNull().default('image/jpeg'),
    byteSize: bigint('byte_size', { mode: 'number' }).notNull(),
    width: smallint('width').notNull(),
    height: smallint('height').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'profile_pictures_pkey', columns: [t.accountId] }),
    foreignKey({ name: 'profile_pictures_account_id_fkey', columns: [t.accountId], foreignColumns: [accounts.id] }).onDelete('cascade'),
    check('profile_pictures_version_check', sql.raw(String.raw`version ~ '^[0-9a-f]{32}$'`)),
    check('profile_pictures_object_key_check', sql.raw(String.raw`object_key = account_id::text || '/' || version || '.jpg'`)),
    check('profile_pictures_content_type_check', sql.raw("content_type = 'image/jpeg'")),
    check('profile_pictures_byte_size_check', sql.raw('byte_size BETWEEN 1 AND 524288')),
    check('profile_pictures_width_check', sql.raw('width = 256')),
    check('profile_pictures_height_check', sql.raw('height = 256')),
    check('profile_pictures_updated_at_check', sql.raw('updated_at >= created_at')),
    uniqueIndex('profile_pictures_object_key_key').on(t.objectKey),
  ],
)
