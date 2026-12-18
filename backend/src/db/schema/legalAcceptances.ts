import { sql } from 'drizzle-orm'
import { check, foreignKey, primaryKey, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { accounts } from './accounts.js'
import { upliftra } from './namespace.js'

/**
 * Append-only history of legal acceptances. Mirror of
 * `0010_legal_acceptances.sql` (authored, applied by the owner and verified on
 * 17 December 2026). One row per account, document and version: `document`
 * is `terms`, `privacy` or `adult_eligibility`; `version` the exact identifier
 * of the document or declaration accepted; `origin` says how the row came to
 * exist (`registration`, `reacceptance`, or `legacy` for evidence copied from
 * the account's existing columns by the migration). `accepted_at` and
 * `recorded_at` are server clocks: the runtime role cannot insert either, so
 * for every row it writes both default to now() and are equal, which is also
 * why it can never write a `legacy` row (legacy rows must be retrospective,
 * `accepted_at < recorded_at`). Legacy rows describe the terms or the privacy
 * policy only: no adult eligibility declaration was ever collected before
 * this table existed, and none is invented. The primary key includes the
 * origin, so a legacy row and an explicit acceptance of the same version
 * coexist; the partial unique index forbids a second explicit record of the
 * same document version (retry-safe, history never rewritten), and a legacy
 * row never satisfies an explicit acceptance requirement. Cascades with the
 * account; the runtime role may read and append, never update or delete.
 */
export const legalAcceptances = upliftra.table(
  'legal_acceptances',
  {
    accountId: uuid('account_id').notNull(),
    document: text('document').notNull(),
    version: text('version').notNull(),
    origin: text('origin').notNull(),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }).notNull().defaultNow(),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'legal_acceptances_pkey', columns: [t.accountId, t.document, t.version, t.origin] }),
    foreignKey({ name: 'legal_acceptances_account_id_fkey', columns: [t.accountId], foreignColumns: [accounts.id] }).onDelete('cascade'),
    check('legal_acceptances_document_check', sql.raw("document IN ('terms', 'privacy', 'adult_eligibility')")),
    check('legal_acceptances_version_check', sql.raw("version ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$'")),
    check('legal_acceptances_origin_check', sql.raw("origin IN ('registration', 'reacceptance', 'legacy')")),
    check('legal_acceptances_recorded_at_check', sql.raw('recorded_at >= accepted_at')),
    check('legal_acceptances_legacy_document_check', sql.raw("origin <> 'legacy' OR document IN ('terms', 'privacy')")),
    check('legal_acceptances_legacy_retrospective_check', sql.raw("origin <> 'legacy' OR accepted_at < recorded_at")),
    uniqueIndex('legal_acceptances_explicit_key').on(t.accountId, t.document, t.version).where(sql.raw("origin <> 'legacy'")),
  ],
)
