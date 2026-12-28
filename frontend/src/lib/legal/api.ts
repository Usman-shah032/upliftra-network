import { createJsonClient, unexpectedResponse, type FetchLike } from '../api/client.ts'
import { ACCOUNT_CATEGORIES, type AccountCategory } from '../auth/types.ts'
import { LEGAL_DOCUMENT_KEYS, type LegalDeclarations, type LegalDocumentStanding, type LegalRequirements, type LegalStanding } from './types.ts'

/**
 * Typed client for `/api/v1/legal`, built on the shared JSON client: same
 * origin, cookie credentials, the backend's error envelope as `ApiError`.
 * The account is never named in a request; the backend reads it from the
 * session. Nothing is written to storage and nothing is logged.
 */

export const LEGAL_API_BASE = '/api/v1/legal'

export type LegalApiOptions = {
  fetch?: FetchLike
  baseUrl?: string
}

export type LegalApi = {
  /** The current versions and the minimum age; public, so it also works before sign-in and in the restricted state. */
  requirements(signal?: AbortSignal): Promise<LegalRequirements>
  /** The signed-in member's own standing. */
  status(signal?: AbortSignal): Promise<LegalStanding>
  /** Records the explicit acceptance of the current versions and answers the new standing. Idempotent. */
  accept(declarations: LegalDeclarations, signal?: AbortSignal): Promise<LegalStanding>
}

export function createLegalApi({ fetch: fetchImpl, baseUrl = LEGAL_API_BASE }: LegalApiOptions = {}): LegalApi {
  const client = createJsonClient(baseUrl, fetchImpl)
  const request = client.request

  function standingOf(value: unknown): LegalStanding {
    const standing = parseLegalStanding((value as { legal?: unknown } | undefined)?.legal)
    if (standing === null) throw unexpectedResponse(200)
    return standing
  }

  return {
    async requirements(signal) {
      const requirements = parseLegalRequirements(await request('/requirements', { method: 'GET', signal }))
      if (requirements === null) throw unexpectedResponse(200)
      return requirements
    },
    async status(signal) {
      return standingOf(await request('/status', { method: 'GET', signal }))
    },
    async accept(declarations, signal) {
      return standingOf(await request('/accept', { method: 'POST', body: declarations, signal }))
    },
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/** A version identifier as the backend stores it: 1-128 characters, letters, digits, `.`, `_` or `-`, starting alphanumeric. */
export function isLegalVersion(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(value)
}

/**
 * The requirements when the answer is well-formed for every document,
 * otherwise `null`. A document missing from the answer, or a version
 * outside the identifier shape, is refused as a whole: a form built on a
 * partial answer could only send declarations the backend would reject.
 */
export function parseLegalRequirements(value: unknown): LegalRequirements | null {
  if (!isRecord(value) || !isRecord(value['documents'])) return null
  const minimumAge = value['minimumAge']
  if (typeof minimumAge !== 'number' || !Number.isInteger(minimumAge) || minimumAge < 0) return null
  const documents: Partial<Record<string, { version: string }>> = {}
  for (const key of LEGAL_DOCUMENT_KEYS) {
    const document = value['documents'][key]
    if (!isRecord(document) || !isLegalVersion(document['version'])) return null
    documents[key] = { version: document['version'] }
  }
  // Registration is open only on the backend's explicit word; a missing or
  // malformed flag closes it rather than refusing the answer, so the
  // acceptance page (which needs only the versions) keeps working.
  return {
    minimumAge,
    documents: documents as LegalRequirements['documents'],
    registrationOpen: value['registrationOpen'] === true,
    registrationCategories: parseRegistrationCategories(value['registrationCategories']),
  }
}

/**
 * The categories the backend reports, in the fixed order, unknown words
 * dropped. A missing or malformed list, or one with no known category,
 * means every category: the backend decides what it accepts, and the form
 * only avoids offering what the backend has said it refuses.
 */
function parseRegistrationCategories(value: unknown): readonly AccountCategory[] {
  if (!Array.isArray(value)) return ACCOUNT_CATEGORIES
  const reported = new Set(value.filter((entry): entry is AccountCategory => (ACCOUNT_CATEGORIES as readonly unknown[]).includes(entry)))
  const categories = ACCOUNT_CATEGORIES.filter((category) => reported.has(category))
  return categories.length === 0 ? ACCOUNT_CATEGORIES : categories
}

function parseDocumentStanding(value: unknown): LegalDocumentStanding | null {
  if (!isRecord(value) || !isLegalVersion(value['version']) || typeof value['accepted'] !== 'boolean') return null
  const acceptedAt = value['acceptedAt']
  if (acceptedAt !== null && typeof acceptedAt !== 'string') return null
  return { version: value['version'], accepted: value['accepted'], acceptedAt }
}

/**
 * The standing when the answer carries a well-formed one, otherwise
 * `null`. A malformed standing is never read as compliant: the caller
 * treats `null` as "unknown, ask the backend again", and the backend
 * enforces the requirement on every protected request regardless.
 */
export function parseLegalStanding(value: unknown): LegalStanding | null {
  if (!isRecord(value) || typeof value['compliant'] !== 'boolean' || !isRecord(value['documents'])) return null
  const documents: Partial<Record<string, LegalDocumentStanding>> = {}
  for (const key of LEGAL_DOCUMENT_KEYS) {
    const document = parseDocumentStanding(value['documents'][key])
    if (document === null) return null
    documents[key] = document
  }
  const parsed = documents as LegalStanding['documents']
  // The backend's word is final, but a claim of compliance with a document
  // marked unaccepted is contradictory and is read as not compliant.
  const compliant = value['compliant'] && LEGAL_DOCUMENT_KEYS.every((key) => parsed[key].accepted)
  return { compliant, documents: parsed }
}

/** The application's client, bound to the browser's `fetch` at call time so tests can replace it. */
export const legalApi: LegalApi = createLegalApi()
