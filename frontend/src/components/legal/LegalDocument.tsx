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
        className="h-fit rounded-2xl border border-line bg-white p-5 lg:sticky lg:top-24"
      >
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-brand-600">
          On this page
        </p>
        <ol className="mt-4 space-y-2 text-sm">
          {sections.map((section, index) => (
            <li key={section.id}>
              <Link
                to={`#${section.id}`}
                className="flex gap-2 rounded-lg px-2 py-1 text-muted transition hover:bg-canvas hover:text-brand-600 focus:outline-none focus-visible:ring-4 focus-visible:ring-brand-600/15"
              >
                <span className="w-5 shrink-0 font-semibold text-subtle">{index + 1}.</span>
                <span>{section.title}</span>
              </Link>
            </li>
          ))}
        </ol>
      </nav>

      <article className="min-w-0">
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
              <p key={paragraph} className="mt-4 text-base leading-7 text-muted">
                {paragraph}
              </p>
            ))}
            {section.items && (
              <ul className="mt-4 space-y-2 pl-5">
                {section.items.map((item) => (
                  <li key={item} className="list-disc text-base leading-7 text-muted">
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
