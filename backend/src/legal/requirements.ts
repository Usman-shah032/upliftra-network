import { LEGAL_DOCUMENTS, type LegalAcceptanceOrigin, type LegalDocument } from '../db/constants.js'

/**
 * Legal compliance policy (Phase 8A.2 step B). Pure functions over the
 * configured document versions and the `legal_acceptances` history: what
 * the current requirements are, whether an account satisfies them, and
 * whether a set of client declarations names the current versions.
 *
 * Compliance is decided from explicit history only. A row is explicit when
 * its origin is `registration` or `reacceptance`; `legacy` rows (the
 * pre-0010 evidence copied from `accounts` by the migration) never satisfy
 * a requirement, whatever version they carry. Nothing here infers
 * acceptance from a login, an account's existence, its category or its
 * `accounts` columns: those columns are kept consistent with the history
 * by the store, but the history is the record.
 */

/** The current version identifier of each document or declaration, from validated configuration. */
export interface LegalVersions {
  readonly termsVersion: string
  readonly privacyVersion: string
  readonly adultEligibilityVersion: string
}

/** Which configured version applies to which document. */
export const LEGAL_VERSION_KEYS = {
  terms: 'termsVersion',
  privacy: 'privacyVersion',
  adult_eligibility: 'adultEligibilityVersion',
} as const satisfies Record<LegalDocument, keyof LegalVersions>

export interface LegalRequirement {
  readonly document: LegalDocument
  readonly version: string
}

/** One requirement per document, in the fixed `LEGAL_DOCUMENTS` order. */
export function legalRequirements(versions: LegalVersions): readonly LegalRequirement[] {
  return LEGAL_DOCUMENTS.map((document) => ({ document, version: versions[LEGAL_VERSION_KEYS[document]] }))
}

/** One `legal_acceptances` row of an account, as the store reads it. */
export interface LegalAcceptanceRecord {
  readonly document: LegalDocument
  readonly version: string
  readonly origin: LegalAcceptanceOrigin
  readonly acceptedAt: Date
  readonly recordedAt: Date
}

/** Only `registration` and `reacceptance` rows are explicit acceptances; `legacy` evidence is not. */
export function isExplicitAcceptance(record: Pick<LegalAcceptanceRecord, 'origin'>): boolean {
  return record.origin !== 'legacy'
}

export interface LegalDocumentStatus {
  readonly document: LegalDocument
  /** The version currently required. */
  readonly version: string
  /** Whether an explicit acceptance of exactly that version exists. */
  readonly accepted: boolean
  /** When that explicit acceptance was recorded (`accepted_at`); `null` when outstanding. */
  readonly acceptedAt: Date | null
}

export interface LegalComplianceStatus {
  readonly compliant: boolean
  readonly documents: readonly LegalDocumentStatus[]
  /** Documents without an explicit acceptance of the current version, in requirement order. */
  readonly outstanding: readonly LegalDocument[]
}

/**
 * Applies the requirements to an account's history. A requirement is met
 * only by an explicit row whose version equals the required one exactly:
 * an older or newer explicit version does not count, and a legacy row of
 * the same version does not count either.
 */
export function computeLegalCompliance(requirements: readonly LegalRequirement[], records: readonly LegalAcceptanceRecord[]): LegalComplianceStatus {
  const documents = requirements.map(({ document, version }): LegalDocumentStatus => {
    const match = records.find((record) => record.document === document && record.version === version && isExplicitAcceptance(record))
    return { document, version, accepted: match !== undefined, acceptedAt: match?.acceptedAt ?? null }
  })
  const outstanding = documents.filter((status) => !status.accepted).map((status) => status.document)
  return { compliant: outstanding.length === 0, documents, outstanding }
}

/**
 * What a client declares when it accepts: for every document, the version
 * it showed the member. Validation has already established that each
 * declaration carries `accepted: true`; the version is the part the policy
 * still has to check against the current requirement.
 */
export type LegalDeclarations = Readonly<Record<LegalDocument, { readonly version: string }>>

/** Documents whose declared version is not the current one, in requirement order. */
export function staleDeclarations(requirements: readonly LegalRequirement[], declarations: LegalDeclarations): LegalDocument[] {
  return requirements.filter(({ document, version }) => declarations[document].version !== version).map(({ document }) => document)
}
