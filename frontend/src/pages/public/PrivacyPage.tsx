import { Link } from 'react-router-dom'

import InfoNotice from '../../components/feedback/InfoNotice'
import LegalDocument from '../../components/legal/LegalDocument'
import PageHeader from '../../components/ui/PageHeader'
import { privacySections } from '../../data/privacy'
import { usePageMeta } from '../../hooks/usePageMeta'

function PrivacyPage() {
  usePageMeta(
    'Privacy',
    'Draft privacy information for Upliftra Network: how the website handles information today and how it intends to once accounts launch.',
  )

  return (
    <>
      <PageHeader
        eyebrow="Privacy"
        badge="Draft"
        title="Privacy information"
        description="How the Upliftra Network website handles information today, and how we intend to handle it as accounts and new features are introduced."
      />

      <section className="bg-canvas" aria-label="Privacy information draft">
        <div className="container-page section-y-sm">
          <InfoNotice title="This page is a draft and is not yet in effect." className="mb-8 lg:mb-10">
            It has not been approved and is not a final legal policy. The approved
            version will be published with an effective date before any feature
            that stores personal information launches. Questions about the draft
            can be raised through the{' '}
            <Link
              to="/contact"
              className="font-semibold text-brand-600 transition-colors duration-150 hover:text-brand-700 focus-visible:outline-none focus-visible:rounded-sm focus-visible:ring-4 focus-visible:ring-focus/30"
            >
              Contact page
            </Link>
            .
          </InfoNotice>

          <LegalDocument sections={privacySections} />
        </div>
      </section>
    </>
  )
}

export default PrivacyPage
