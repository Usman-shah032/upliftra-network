import { Link } from 'react-router-dom'

import FaqAccordion from '../ui/FaqAccordion'
import SectionHeading from './SectionHeading'
import { faqs } from '../../data/faqs'

function FaqSection() {
  return (
    <section id="faq" className="scroll-mt-24 bg-white">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:px-6 sm:py-16 lg:grid-cols-[0.8fr_1.2fr] lg:gap-16 lg:px-8 lg:py-20">
        <div>
          <SectionHeading
            eyebrow="FAQs"
            title="Questions people ask before joining."
            description="Short answers about the platform, opportunities, mentorship and collaboration."
          />
          <p className="mt-6 text-sm leading-7 text-muted">
            Need something else?{' '}
            <Link to="/faq" className="font-semibold text-brand-600 hover:text-brand-700">
              See all FAQs
            </Link>{' '}
            or{' '}
            <Link to="/contact" className="font-semibold text-brand-600 hover:text-brand-700">
              contact the team
            </Link>
            .
          </p>
        </div>

        <FaqAccordion faqs={faqs} idPrefix="faq" />
      </div>
    </section>
  )
}

export default FaqSection
