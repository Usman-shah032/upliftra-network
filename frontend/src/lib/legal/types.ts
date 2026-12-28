/**
 * Types of the legal acceptance contract (`backend/src/modules/legal/router.ts`,
 * `backend/src/legal/*`, documented in backend/README.md → "Legal
 * acceptance"). Three versioned requirements apply to every member: the
 * terms, the privacy policy and the explicit adult eligibility declaration.
 * The backend decides compliance from its acceptance history on every
 * request; everything here is navigation and presentation.
 */

import type { AccountCategory } from '../auth/types.ts'

/** The closed document vocabulary, in the order the backend lists it. */
export const LEGAL_DOCUMENT_KEYS = ['terms', 'privacy', 'adult_eligibility'] as const
export type LegalDocumentKey = (typeof LEGAL_DOCUMENT_KEYS)[number]

/** `GET /api/v1/legal/requirements`: the current version of each document, the minimum age, and whether registration is open. */
export type LegalRequirements = {
  minimumAge: number
  documents: Readonly<Record<LegalDocumentKey, { version: string }>>
  /** The backend's `REGISTRATION_OPEN`; anything but an explicit `true` in the answer is read as closed. */
  registrationOpen: boolean
  /**
   * The backend's `REGISTRATION_CATEGORIES`: the categories a registration
   * may be completed with, in the fixed order (the student-first launch
   * lists students only). A backend that does not report the list offers
   * every category, as before; the backend refuses a closed one anyway.
   */
  registrationCategories: readonly AccountCategory[]
}

/**
 * The publication state of a document or declaration on this site, kept in
 * `src/data/legalDocuments.ts` and flipped by the owner on publication. A
 * draft has no effective date; a published version carries the real one.
 */
export type LegalPublication =
  | { status: 'draft'; version: string; effectiveDate: null }
  | { status: 'published'; version: string; effectiveDate: string }

/** One document of the member's standing: the current version, whether an explicit acceptance of exactly that version exists, and when. */
export type LegalDocumentStanding = {
  version: string
  accepted: boolean
  /** ISO-8601 timestamp of the explicit acceptance, or `null`. */
  acceptedAt: string | null
}

/** The `legal` object of `POST /login`, `GET /me`, `GET /legal/status` and `POST /legal/accept`. */
export type LegalStanding = {
  compliant: boolean
  documents: Readonly<Record<LegalDocumentKey, LegalDocumentStanding>>
}

/** One explicit declaration: the version the person saw, and that they accepted it. */
export type LegalDeclaration = { version: string; accepted: true }

/** The declarations object sent at registration (`legal`) and to `POST /legal/accept`. */
export type LegalDeclarations = Readonly<Record<LegalDocumentKey, LegalDeclaration>>

/** Error codes of the legal routes and of the restricted state, reacted to by name. */
export const LEGAL_ERROR_CODES = {
  /** 403: signed in, but the current version of a document has not been explicitly accepted; `details` names the outstanding documents. */
  acceptanceRequired: 'LEGAL_ACCEPTANCE_REQUIRED',
  /** 409: a declaration names a version that is not the current one; reload the requirements. */
  versionMismatch: 'LEGAL_VERSION_MISMATCH',
} as const
