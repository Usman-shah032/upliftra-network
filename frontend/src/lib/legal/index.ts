export { createLegalApi, legalApi, parseLegalRequirements, parseLegalStanding, type LegalApi } from './api.ts'
export {
  LEGAL_ACCEPTANCE_REQUIRED_MESSAGE,
  LEGAL_DOCUMENT_LABELS,
  LEGAL_DOCUMENT_PATHS,
  LEGAL_REQUIREMENTS_UNAVAILABLE_MESSAGE,
  LEGAL_VERSION_CHANGED_MESSAGE,
  allConfirmed,
  buildDeclarations,
  describeLegalError,
  isLegalAcceptanceRequired,
  isLegalVersionMismatch,
  needsAcceptance,
  outstandingDocuments,
} from './declarations.ts'
export {
  acceptanceAvailable,
  formatEffectiveDate,
  publicationMismatches,
  registrationAvailability,
  type LegalPublications,
  type RegistrationAvailability,
} from './publication.ts'
export { useLegalRequirements, type LegalRequirementsState } from './useLegalRequirements.ts'
export { LEGAL_DOCUMENT_KEYS, LEGAL_ERROR_CODES } from './types.ts'
export type {
  LegalDeclaration,
  LegalDeclarations,
  LegalDocumentKey,
  LegalDocumentStanding,
  LegalPublication,
  LegalRequirements,
  LegalStanding,
} from './types.ts'
