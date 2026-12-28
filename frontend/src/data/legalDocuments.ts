/**
 * The registry of the site's legal documents: what each is called, where
 * it is published and its publication state. This file, not the document
 * texts, decides whether a document is in effect.
 *
 * Publication is an owner decision. Every entry starts as a draft with no
 * effective date; when the owner approves the final texts they set
 * `status: 'published'` and the real publication date on each entry, and
 * configure the backend's `LEGAL_*_VERSION` variables to the same version
 * identifiers. Until the terms, the privacy policy and the adult eligibility
 * declaration are published here as the versions the backend records,
 * registration completion and re-acceptance are not offered
 * (`src/lib/legal/publication.ts`), whatever the backend's own flag says.
 */

import type { LegalPublication, LegalPublications } from '../lib/legal'

export const LEGAL_DOCUMENT_IDS = ['terms', 'privacy', 'cookies', 'community-guidelines', 'data-rights'] as const
export type LegalDocumentId = (typeof LEGAL_DOCUMENT_IDS)[number]

export type LegalDocumentEntry = {
  id: LegalDocumentId
  /** The document's full title, as its page heading. */
  title: string
  /** The name used in navigation where space is short. */
  shortTitle: string
  path: `/${string}`
  /** The page's meta description. */
  description: string
  publication: LegalPublication
}

/**
 * Version 1.0 of every document and of the declaration, approved by the
 * owner and published with effect from 28 December 2026, the date the
 * texts went live. The backend's `LEGAL_*_VERSION` variables are `1.0`.
 */
const PUBLISHED_1_0: LegalPublication = { status: 'published', version: '1.0', effectiveDate: '2026-12-28' }

export const legalDocuments: Readonly<Record<LegalDocumentId, LegalDocumentEntry>> = {
  terms: {
    id: 'terms',
    title: 'Terms of Service',
    shortTitle: 'Terms of Service',
    path: '/terms',
    description:
      'The terms for using Upliftra Network: the free public beta, eligibility from 18, account responsibilities, acceptable use, your content, what we do not promise, liability limits and governing law.',
    publication: PUBLISHED_1_0,
  },
  privacy: {
    id: 'privacy',
    title: 'Privacy Policy',
    shortTitle: 'Privacy Policy',
    path: '/privacy',
    description:
      'What personal information Upliftra Network collects, why, who processes it, how long it is kept, how it is secured and the rights you have over it.',
    publication: PUBLISHED_1_0,
  },
  cookies: {
    id: 'cookies',
    title: 'Cookie Policy',
    shortTitle: 'Cookie Policy',
    path: '/cookies',
    description:
      'The one strictly necessary session cookie Upliftra Network sets when you sign in, what it does, and what the website does not use: no analytics, advertising or tracking.',
    publication: PUBLISHED_1_0,
  },
  'community-guidelines': {
    id: 'community-guidelines',
    title: 'Community Guidelines',
    shortTitle: 'Community Guidelines',
    path: '/community-guidelines',
    description:
      'The conduct expected of everyone on Upliftra Network, in its sessions and in the WhatsApp community: honesty, respect, safety, how to report a problem and what happens when the guidelines are broken.',
    publication: PUBLISHED_1_0,
  },
  'data-rights': {
    id: 'data-rights',
    title: 'Data Rights and Account Deletion Policy',
    shortTitle: 'Data Rights and Deletion',
    path: '/data-rights',
    description:
      'How to exercise your rights over the information Upliftra Network holds about you, how requests are verified, and exactly what account deletion removes and what remains.',
    publication: PUBLISHED_1_0,
  },
}

/** The documents in navigation order. */
export const legalDocumentList: readonly LegalDocumentEntry[] = LEGAL_DOCUMENT_IDS.map((id) => legalDocuments[id])

/**
 * The adult eligibility declaration is a statement, not a document with a
 * page; its wording is versioned like the documents because every member
 * explicitly accepts a given version of it.
 */
export const adultEligibilityDeclaration = {
  title: 'Adult eligibility declaration',
  text: 'I confirm that I am at least 18 years old.',
  publication: PUBLISHED_1_0,
} as const

/** The publication state of the three things the backend records acceptances of, keyed as the backend keys them. */
export const legalPublications: LegalPublications = {
  terms: legalDocuments.terms.publication,
  privacy: legalDocuments.privacy.publication,
  adult_eligibility: adultEligibilityDeclaration.publication,
}
