import { sql } from 'drizzle-orm'
import { check, foreignKey, index, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { accounts } from './accounts.js'
import { upliftra } from './namespace.js'

/**
 * Mentor and recruiter role requests and decisions. Mirror of `0003_roles.sql`.
 * The runtime role may INSERT only `account_id` and `role`, so every
 * runtime-created row takes the `pending` default; it has no UPDATE or DELETE.
 */
export const accountRoles = upliftra.table(
  'account_roles',
  {
    accountId: uuid('account_id').notNull(),
    role: text('role').notNull(),
    status: text('status').notNull().default('pending'),
    requestedAt: timestamp('requested_at', { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    decidedBy: uuid('decided_by'),
  },
  (t) => [
    primaryKey({ name: 'account_roles_pkey', columns: [t.accountId, t.role] }),
    foreignKey({ name: 'account_roles_account_id_fkey', columns: [t.accountId], foreignColumns: [accounts.id] }).onDelete('cascade'),
    foreignKey({ name: 'account_roles_decided_by_fkey', columns: [t.decidedBy], foreignColumns: [accounts.id] }).onDelete('set null'),
    check('account_roles_role_check', sql.raw("role IN ('mentor', 'recruiter')")),
    check('account_roles_status_check', sql.raw("status IN ('pending', 'approved', 'suspended', 'revoked')")),
    check(
      'account_roles_decision_consistency_check',
      sql.raw("(status = 'pending') = (decided_at IS NULL) AND (status <> 'pending' OR decided_by IS NULL)"),
    ),
    check('account_roles_decided_at_check', sql.raw('decided_at IS NULL OR decided_at >= requested_at')),
    check('account_roles_decided_by_check', sql.raw('decided_by IS NULL OR decided_by <> account_id')),
    index('idx_account_roles_decided_by').on(t.decidedBy),
  ],
)
