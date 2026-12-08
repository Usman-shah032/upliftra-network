import { sql } from 'drizzle-orm'
import { check, foreignKey, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { accounts } from './accounts.js'
import { upliftra } from './namespace.js'

/**
 * Administrative role memberships. Mirror of `0003_roles.sql`.
 * The runtime role has SELECT only; every row is written by owner-executed
 * migrator SQL, so a compromised runtime credential cannot create or
 * re-activate an administrator.
 */
export const adminRoles = upliftra.table(
  'admin_roles',
  {
    accountId: uuid('account_id').notNull(),
    role: text('role').notNull(),
    grantedAt: timestamp('granted_at', { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (t) => [
    primaryKey({ name: 'admin_roles_pkey', columns: [t.accountId, t.role] }),
    foreignKey({ name: 'admin_roles_account_id_fkey', columns: [t.accountId], foreignColumns: [accounts.id] }).onDelete('cascade'),
    check('admin_roles_role_check', sql.raw("role IN ('admin', 'moderator')")),
    check('admin_roles_revoked_at_check', sql.raw('revoked_at IS NULL OR revoked_at >= granted_at')),
  ],
)
