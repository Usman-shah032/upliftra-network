import { ArrowRight } from 'lucide-react'

import ButtonLink from '../ui/ButtonLink'

/** The single closing invitation: a calm navy panel with two actions. */
function FinalCtaSection() {
  return (
    <section className="bg-surface" aria-labelledby="final-cta-heading">
      <div className="container-page pb-14 pt-4 sm:pb-16 lg:pb-20">
        <div className="rounded-card bg-navy-900 px-6 py-10 text-white sm:px-10 sm:py-12 lg:px-14 lg:py-14">
          <div className="flex flex-col gap-8 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-2xl">
              <p className="text-eyebrow text-brand-200">Get started</p>
              <h2 id="final-cta-heading" className="mt-3 text-heading text-white">
                Make your next move with Upliftra Network.
              </h2>
              <p className="mt-4 text-body text-white/75">
                Join as a student, professional, mentor or recruiter, explore
                opportunities and connect with mentors, companies and
                universities that are building the ecosystem with us.
              </p>
            </div>

            <div className="flex shrink-0 flex-col gap-3 sm:flex-row">
              <ButtonLink to="/register" variant="inverse" size="lg">
                Join Upliftra
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </ButtonLink>
              <ButtonLink
                to="/opportunities"
                variant="ghost"
                size="lg"
                className="border border-white/25 text-white hover:bg-white/10 hover:text-white focus-visible:ring-white/40"
              >
                Explore opportunities
              </ButtonLink>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

export default FinalCtaSection
