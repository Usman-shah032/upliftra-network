import { ArrowRight } from 'lucide-react'

import ButtonLink from '../ui/ButtonLink'

function FinalCtaSection() {
  return (
    <section className="bg-canvas">
      <div className="mx-auto max-w-7xl px-4 pb-16 pt-4 sm:px-6 sm:pb-20 lg:px-8">
        <div className="relative overflow-hidden rounded-3xl bg-navy-900 px-6 py-12 text-white sm:px-10 sm:py-14 lg:px-14">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full bg-brand-600/40 blur-3xl"
          />
          <div className="relative flex flex-col gap-8 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-2xl">
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-brand-200">
                Get started
              </p>
              <h2 className="mt-3 text-3xl font-bold leading-tight tracking-tight sm:text-4xl">
                Make your next move with Upliftra Network.
              </h2>
              <p className="mt-4 text-base leading-7 text-white/75">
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
                className="border border-white/20 text-white hover:bg-white/10 hover:text-white"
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
