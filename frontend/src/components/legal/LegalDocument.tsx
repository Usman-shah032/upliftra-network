import { Link } from 'react-router-dom'

import type { LegalSection } from '../../types/content'

type LegalDocumentProps = {
  sections: LegalSection[]
}

/**
 * Long-form information page body: an "On this page" list of anchors and
 * the numbered sections. Shared by the privacy and terms drafts.
 */
function LegalDocument({ sections }: LegalDocumentProps) {
  return (
    <div className="grid gap-10 lg:grid-cols-[260px_1fr] lg:gap-16">
      <nav
        aria-label="On this page"
        className="h-fit rounded-card border border-line bg-surface p-5 lg:sticky lg:top-24"
      >
        <p className="text-eyebrow text-brand-600">On this page</p>
        <ol className="mt-3 space-y-1 text-supporting">
          {sections.map((section, index) => (
            <li key={section.id}>
              <Link
                to={`#${section.id}`}
                className="flex min-h-9 items-center gap-2 rounded-lg px-2 py-1.5 text-muted transition-colors duration-150 hover:bg-canvas hover:text-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30"
              >
                <span className="w-5 shrink-0 font-semibold text-subtle">{index + 1}.</span>
                <span>{section.title}</span>
              </Link>
            </li>
          ))}
        </ol>
      </nav>

      <article className="min-w-0 container-reading">
        {sections.map((section, index) => (
          <section
            key={section.id}
            id={section.id}
            aria-labelledby={`${section.id}-heading`}
            className="scroll-mt-28 border-b border-line py-8 first:pt-0 last:border-b-0"
          >
            <h2
              id={`${section.id}-heading`}
              className="text-xl font-bold tracking-tight text-navy-900 sm:text-2xl"
            >
              <span className="mr-1 text-brand-600">{index + 1}.</span>{' '}
              {section.title}
            </h2>
            {section.paragraphs.map((paragraph) => (
              <p key={paragraph} className="mt-4 text-body text-muted">
                {paragraph}
              </p>
            ))}
            {section.items && (
              <ul className="mt-4 space-y-2 pl-5">
                {section.items.map((item) => (
                  <li key={item} className="list-disc text-body text-muted">
                    {item}
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </article>
    </div>
  )
}

export default LegalDocument
