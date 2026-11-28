import { ArrowUpRight } from 'lucide-react'

import ButtonLink from '../../components/ui/ButtonLink'
import FaqAccordion from '../../components/ui/FaqAccordion'
import PageHeader from '../../components/ui/PageHeader'
import { site } from '../../config/site'
import { faqs } from '../../data/faqs'
import { usePageMeta } from '../../hooks/usePageMeta'

function FaqPage() {
  usePageMeta(
    'FAQs',
    'Answers to common questions about Upliftra Network: who can join, what is listed, how mentorship works and how organizations collaborate.',
  )

  return (
    <>
      <PageHeader
        eyebrow="FAQs"
        title="Questions people ask before joining."
        description="Short answers about the platform, opportunities, mentorship and collaboration. If your question is not here, the Contact page points you to the right place."
      >
        <ButtonLink to="/contact" size="lg">
          Contact the team
        </ButtonLink>
      </PageHeader>

      <section className="bg-canvas" aria-labelledby="faq-list-heading">
        <div className="container-page section-y-sm grid gap-10 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,0.6fr)] lg:gap-16">
          <div className="container-reading lg:max-w-none">
            <h2 id="faq-list-heading" className="sr-only">
              Frequently asked questions
            </h2>
            <FaqAccordion faqs={faqs} idPrefix="faq-page" />
          </div>

          <aside className="h-fit rounded-card border border-line bg-surface card-pad lg:sticky lg:top-24">
            <p className="text-eyebrow text-brand-600">Still have a question?</p>
            <h2 className="mt-2 text-subheading text-navy-900">Reach the team directly.</h2>
            <p className="mt-2 text-supporting text-muted">
              Tell us whether you are a student, professional or organization and
              what you are trying to do, and we will point you in the right
              direction.
            </p>
            <div className="mt-5 flex flex-col gap-3">
              <ButtonLink to="/contact">Go to the Contact page</ButtonLink>
              <ButtonLink to={site.links.whatsappCommunity} external variant="outline">
                Join the WhatsApp community
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </ButtonLink>
            </div>
          </aside>
        </div>
      </section>
    </>
  )
}

export default FaqPage
