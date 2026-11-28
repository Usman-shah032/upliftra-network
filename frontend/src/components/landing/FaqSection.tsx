import { Link } from 'react-router-dom'

import FaqAccordion from '../ui/FaqAccordion'
import SectionHeading from './SectionHeading'
import { faqs } from '../../data/faqs'

const inlineLinkClass =
  'rounded-sm font-semibold text-brand-600 transition-colors duration-150 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30'

function FaqSection() {
  return (
    <section id="faq" className="scroll-mt-24 bg-surface" aria-labelledby="faq-heading">
      <div className="container-page section-y grid gap-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-16">
        <div>
          <SectionHeading
            id="faq-heading"
            eyebrow="FAQs"
            title="Questions people ask before joining."
            description="Short answers about the platform, opportunities, mentorship and collaboration."
          />
          <p className="mt-6 text-supporting text-muted">
            Need something else?{' '}
            <Link to="/faq" className={inlineLinkClass}>
              See all FAQs
            </Link>{' '}
            or{' '}
            <Link to="/contact" className={inlineLinkClass}>
              contact the team
            </Link>
            .
          </p>
        </div>

        <div className="container-reading lg:max-w-none">
          <FaqAccordion faqs={faqs} idPrefix="faq" />
        </div>
      </div>
    </section>
  )
}

export default FaqSection
