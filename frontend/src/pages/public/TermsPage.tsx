import { Link } from 'react-router-dom'

import InfoNotice from '../../components/feedback/InfoNotice'
import LegalDocument from '../../components/legal/LegalDocument'
import PageHeader from '../../components/ui/PageHeader'
import { termsSections } from '../../data/terms'
import { usePageMeta } from '../../hooks/usePageMeta'

function TermsPage() {
  usePageMeta(
    'Terms and Conditions',
    'Draft terms and conditions for using Upliftra Network: platform purpose, eligibility, acceptable use, content, mentorship conduct and intellectual property.',
  )

  return (
    <>
      <PageHeader
        eyebrow="Terms"
        badge="Draft"
        title="Terms and Conditions"
        description="The expectations for using Upliftra Network: what the platform is for, who it is for, how members are expected to behave and how content is handled."
      />

      <section className="bg-canvas" aria-label="Terms and conditions draft">
        <div className="container-page section-y-sm">
          <InfoNotice title="This page is a draft and is not yet in effect." className="mb-8 lg:mb-10">
            It has not been approved and does not create a binding agreement. The
            approved version will state its effective date and will be published
            before accounts launch. Questions about the draft can be raised through
            the{' '}
            <Link
              to="/contact"
              className="font-semibold text-brand-600 transition-colors duration-150 hover:text-brand-700 focus-visible:outline-none focus-visible:rounded-sm focus-visible:ring-4 focus-visible:ring-focus/30"
            >
              Contact page
            </Link>
            .
          </InfoNotice>

          <LegalDocument sections={termsSections} />
        </div>
      </section>
    </>
  )
}

export default TermsPage
