import { z } from 'zod'
import { LEGAL_VERSION_PATTERN } from '../db/constants.js'

/**
 * Body schemas for legal declarations, shared by registration completion
 * (`legal` field of `POST /auth/register/complete`) and re-acceptance
 * (`POST /legal/accept`). Each document is declared separately and
 * explicitly: the version the member was shown and `accepted: true`. A
 * missing document, a false or absent `accepted`, an unknown field or a
 * malformed version is a validation failure; whether the version is the
 * current one is the policy's decision (`LEGAL_VERSION_MISMATCH`), made
 * after validation. Rules are fixed and value-free (see `parseBody`).
 */

export const legalVersionSchema = z
  .string()
  .max(128)
  .refine((value) => LEGAL_VERSION_PATTERN.test(value))

const legalDeclarationSchema = z.strictObject({
  version: legalVersionSchema,
  accepted: z.literal(true),
})

export const legalDeclarationsSchema = z.strictObject({
  terms: legalDeclarationSchema,
  privacy: legalDeclarationSchema,
  adult_eligibility: legalDeclarationSchema,
})

/** `POST /legal/accept`: the declarations alone. */
export const legalAcceptBodySchema = legalDeclarationsSchema

export type LegalDeclarationsBody = z.infer<typeof legalDeclarationsSchema>

/** Fixed wording per field; merged into the authentication rules for the registration body. */
export const LEGAL_FIELD_RULES: Readonly<Record<string, string>> = {
  legal: 'must declare acceptance of the terms, the privacy policy and the adult eligibility requirement',
  terms: 'must declare the version of the terms shown and accepted: true',
  privacy: 'must declare the version of the privacy policy shown and accepted: true',
  adult_eligibility: 'must declare the version of the adult eligibility requirement shown and accepted: true',
  version: 'must be the version identifier shown with the document',
  accepted: 'must be true to accept this document',
}
