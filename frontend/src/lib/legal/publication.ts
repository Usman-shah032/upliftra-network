import { LEGAL_DOCUMENT_KEYS, type LegalDocumentKey, type LegalPublication, type LegalRequirements } from './types.ts'

/**
 * Publication consistency: whether the documents this site publishes are
 * the ones the backend records acceptances of. Registration completion and
 * re-acceptance declare the backend's versions, so they are offered only
 * when every one of those versions is published here, as the same version;
 * a member must never be asked to accept a draft, or a version whose text
 * is not the one on the page. Pure functions over the two inputs; the
 * registry itself lives in `src/data/legalDocuments.ts`.
 */
export type LegalPublications = Readonly<Record<LegalDocumentKey, LegalPublication>>

export type RegistrationAvailability =
  | { open: true }
  /** `closed`: the backend's `REGISTRATION_OPEN` is false; `unpublished`: a document is still a draft here; `version-mismatch`: published, but not as the version the backend records. */
  | { open: false; reason: 'closed' | 'unpublished' | 'version-mismatch' }

/** The documents whose backend version is not published here as exactly that version, in the fixed order. */
export function publicationMismatches(requirements: LegalRequirements, publications: LegalPublications): LegalDocumentKey[] {
  return LEGAL_DOCUMENT_KEYS.filter((key) => {
    const publication = publications[key]
    return publication.status !== 'published' || publication.version !== requirements.documents[key].version
  })
}

/** True when every document the backend requires is published here as that version, so acceptance can be asked for. */
export function acceptanceAvailable(requirements: LegalRequirements, publications: LegalPublications): boolean {
  return publicationMismatches(requirements, publications).length === 0
}

/**
 * Whether public registration can be offered: the backend must have it
 * open and the publication must be consistent. The backend's flag is
 * checked first because it is the owner's explicit decision; the reasons
 * are for the message shown, never for a way around either condition.
 */
export function registrationAvailability(requirements: LegalRequirements, publications: LegalPublications): RegistrationAvailability {
  if (!requirements.registrationOpen) return { open: false, reason: 'closed' }
  const mismatches = publicationMismatches(requirements, publications)
  if (mismatches.length === 0) return { open: true }
  const unpublished = mismatches.some((key) => publications[key].status !== 'published')
  return { open: false, reason: unpublished ? 'unpublished' : 'version-mismatch' }
}

/** The effective date of a publication for display, from its ISO calendar date (`YYYY-MM-DD`), in words. */
export function formatEffectiveDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate)
  if (match === null) return isoDate
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
}
