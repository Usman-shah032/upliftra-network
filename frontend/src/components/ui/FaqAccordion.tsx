import { useState } from 'react'
import { Minus, Plus } from 'lucide-react'

import type { Faq } from '../../types/content'

type FaqAccordionProps = {
  faqs: Faq[]
  /** Prefix for the generated element ids; must be unique per page. */
  idPrefix?: string
  /** Index of the item open on first render, or null for all closed. */
  defaultOpen?: number | null
}

/**
 * Accessible single-open accordion shared by the homepage FAQ section and
 * the FAQ page. Each question is a button that controls its answer panel.
 * Collapsed panels use the `hidden` attribute, so their content is never
 * reachable by keyboard; an opening panel fades in briefly (and not at all
 * under prefers-reduced-motion).
 */
function FaqAccordion({ faqs, idPrefix = 'faq', defaultOpen = 0 }: FaqAccordionProps) {
  const [openIndex, setOpenIndex] = useState<number | null>(defaultOpen)

  return (
    <div className="space-y-3">
      {faqs.map((faq, index) => {
        const open = openIndex === index
        const buttonId = `${idPrefix}-question-${index}`
        const panelId = `${idPrefix}-panel-${index}`

        return (
          <div
            key={faq.question}
            className={[
              'overflow-hidden rounded-card border bg-surface transition-colors duration-200',
              open ? 'border-brand-200' : 'border-line',
            ].join(' ')}
          >
            <h3>
              <button
                id={buttonId}
                type="button"
                aria-expanded={open}
                aria-controls={panelId}
                onClick={() => setOpenIndex(open ? null : index)}
                className="focus-outline-inset flex min-h-14 w-full items-center justify-between gap-4 px-5 py-4 text-left transition-colors duration-150 hover:bg-canvas focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-focus/30"
              >
                <span className="text-label text-ink sm:text-base sm:leading-6">
                  {faq.question}
                </span>
                <span
                  aria-hidden="true"
                  className={[
                    'flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-colors duration-150',
                    open ? 'bg-brand-600 text-white' : 'bg-brand-50 text-brand-700',
                  ].join(' ')}
                >
                  {open ? <Minus className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                </span>
              </button>
            </h3>
            <div
              id={panelId}
              role="region"
              aria-labelledby={buttonId}
              hidden={!open}
              className="border-t border-line px-5 py-4"
            >
              <p className="animate-reveal text-supporting text-muted motion-reduce:animate-none">
                {faq.answer}
              </p>
            </div>
          </div>
        )
      })}
    </div>
  )
}

export default FaqAccordion
