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

      <section className="bg-canvas">
        <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 sm:py-14 lg:px-8 lg:py-16">
          <div className="grid gap-10 xl:grid-cols-[1.3fr_0.7fr] xl:gap-16">
            <div>
              <h2 className="sr-only">Frequently asked questions</h2>
              <FaqAccordion faqs={faqs} idPrefix="faq-page" />
            </div>

            <aside className="h-fit rounded-2xl border border-line bg-white p-6 shadow-card sm:p-7 xl:sticky xl:top-24">
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-brand-600">
                Still have a question?
              </p>
              <h2 className="mt-2 text-xl font-bold tracking-tight text-navy-900">
                Reach the team directly.
              </h2>
              <p className="mt-2 text-sm leading-7 text-muted">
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
        </div>
      </section>
    </>
  )
}

export default FaqPage
