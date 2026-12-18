import { Link } from 'react-router-dom'

import InfoNotice from '../feedback/InfoNotice'
import PageHeader from '../ui/PageHeader'
import LegalDocument from './LegalDocument'
import LegalVersionNotice from './LegalVersionNotice'
import { legalDocumentList, legalDocuments, type LegalDocumentId } from '../../data/legalDocuments'
import { usePageMeta } from '../../hooks/usePageMeta'
import { formatEffectiveDate } from '../../lib/legal'
import type { LegalSection } from '../../types/content'

type LegalDocumentPageProps = {
  id: LegalDocumentId
  sections: LegalSection[]
}

const linkClass =
  'font-semibold text-brand-600 transition-colors duration-150 hover:text-brand-700 focus-visible:outline-none focus-visible:rounded-sm focus-visible:ring-4 focus-visible:ring-focus/30'

/**
 * One legal document page. The registry entry decides the title, the
 * badge and the status notice: a draft is marked as pending approval and
 * not in effect; a published version shows its identifier and effective
 * date. The terms and the privacy policy also compare their published
 * version with the version the backend records for members. The body is
 * the shared long-form renderer, and every page links to the other four.
 */
function LegalDocumentPage({ id, sections }: LegalDocumentPageProps) {
  const entry = legalDocuments[id]
  const { publication } = entry
  usePageMeta(entry.title, entry.description)
  const published = publication.status === 'published'
  const others = legalDocumentList.filter((document) => document.id !== id)

  return (
    <>
      <PageHeader
        eyebrow="Legal"
        badge={published ? `Version ${publication.version}` : 'Draft, pending approval'}
        title={entry.title}
        description={entry.description}
      />

      <section className="bg-canvas" aria-label={entry.title}>
        <div className="container-page section-y-sm">
          {published ? (
            <p className="mb-6 text-supporting text-muted">
              Version <span className="font-semibold text-ink">{publication.version}</span>, effective{' '}
              <span className="font-semibold text-ink">{formatEffectiveDate(publication.effectiveDate)}</span>.
            </p>
          ) : (
            <InfoNotice title="This document is a draft awaiting final approval and is not yet in effect." className="mb-8 lg:mb-10">
              It does not create a binding agreement or an operative policy. The approved version will carry its
              version identifier and effective date here, and public registration stays closed until the documents are
              published. Questions about the draft can be raised through the{' '}
              <Link to="/contact" className={linkClass}>
                Contact page
              </Link>
              .
            </InfoNotice>
          )}

          {(id === 'terms' || id === 'privacy') && <LegalVersionNotice document={id} publication={publication} />}

          <LegalDocument sections={sections} />

          <nav aria-label="Other legal documents" className="mt-12 border-t border-line pt-8">
            <p className="text-eyebrow text-brand-600">Other legal documents</p>
            <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-supporting">
              {others.map((document) => (
                <li key={document.id}>
                  <Link to={document.path} className={linkClass}>
                    {document.title}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </section>
    </>
  )
}

export default LegalDocumentPage
