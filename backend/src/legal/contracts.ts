import { ADULT_ELIGIBILITY_MINIMUM_AGE, type AccountCategory, type LegalDocument } from '../db/constants.js'
import type { LegalComplianceStatus, LegalRequirement } from './requirements.js'

/**
 * Response contracts of `/api/v1/legal` and of the `legal` object that
 * `POST /auth/login` and `GET /auth/me` carry. Every timestamp is ISO-8601.
 * Only the signed-in member's own standing is ever serialised, and only
 * against the current requirements: legacy evidence, other versions and
 * other accounts' rows never appear.
 */

export interface PublicLegalRequirements {
  /** The approved minimum age the adult eligibility declaration asserts. */
  readonly minimumAge: number
  readonly documents: Readonly<Record<LegalDocument, { readonly version: string }>>
  /** Whether the registration routes accept new accounts right now (`REGISTRATION_OPEN`). */
  readonly registrationOpen: boolean
  /** The categories a registration may be completed with (`REGISTRATION_CATEGORIES`), in the fixed order; the form offers only these. */
  readonly registrationCategories: readonly AccountCategory[]
}

export interface PublicLegalDocumentStatus {
  readonly version: string
  readonly accepted: boolean
  readonly acceptedAt: string | null
}

export interface PublicLegalStatus {
  readonly compliant: boolean
  readonly documents: Readonly<Record<LegalDocument, PublicLegalDocumentStatus>>
}

export function publicLegalRequirements(
  requirements: readonly LegalRequirement[],
  registrationOpen: boolean,
  registrationCategories: readonly AccountCategory[],
): PublicLegalRequirements {
  const documents = {} as Record<LegalDocument, { version: string }>
  for (const { document, version } of requirements) documents[document] = { version }
  return { minimumAge: ADULT_ELIGIBILITY_MINIMUM_AGE, documents, registrationOpen, registrationCategories: [...registrationCategories] }
}

export function publicLegalStatus(status: LegalComplianceStatus): PublicLegalStatus {
  const documents = {} as Record<LegalDocument, PublicLegalDocumentStatus>
  for (const { document, version, accepted, acceptedAt } of status.documents) {
    documents[document] = { version, accepted, acceptedAt: acceptedAt ? acceptedAt.toISOString() : null }
  }
  return { compliant: status.compliant, documents }
}
