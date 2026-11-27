import { ArrowUpRight, MessageCircle, Sparkles } from 'lucide-react'

import ButtonLink from '../ui/ButtonLink'
import { site } from '../../config/site'

function CommunitySection() {
  return (
    <section className="bg-canvas">
      <div className="mx-auto grid max-w-7xl gap-4 px-4 py-14 sm:px-6 sm:py-16 md:grid-cols-2 lg:px-8 lg:py-20">
        <article className="flex flex-col rounded-2xl border border-line bg-white p-7 shadow-card sm:p-8">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-success-50 text-success-600">
            <MessageCircle className="h-5 w-5" aria-hidden="true" />
          </span>
          <p className="mt-5 text-xs font-bold uppercase tracking-[0.18em] text-brand-600">
            Community
          </p>
          <h2 className="mt-2 text-2xl font-bold tracking-tight text-navy-900 sm:text-3xl">
            Grow with the Upliftra community.
          </h2>
          <p className="mt-3 flex-1 text-sm leading-7 text-muted">
            Session announcements, opportunity alerts and discussions happen
            in our WhatsApp community while the in-platform community is being
            built.
          </p>
          <div className="mt-6">
            <ButtonLink
              to={site.links.whatsappCommunity}
              external
              className="bg-[#168447] shadow-none hover:bg-[#116b39] focus-visible:ring-[#168447]/30"
            >
              Join the WhatsApp community
              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            </ButtonLink>
          </div>
        </article>

        <article className="flex flex-col rounded-2xl border border-line bg-white p-7 shadow-card sm:p-8">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
            <Sparkles className="h-5 w-5" aria-hidden="true" />
          </span>
          <p className="mt-5 text-xs font-bold uppercase tracking-[0.18em] text-brand-600">
            Give back
          </p>
          <h2 className="mt-2 text-2xl font-bold tracking-tight text-navy-900 sm:text-3xl">
            Your experience can help someone move forward.
          </h2>
          <p className="mt-3 flex-1 text-sm leading-7 text-muted">
            Mentor a student, speak at a session or run a workshop. Mentors
            and trainers will get a verified profile and a place in the
            ecosystem once accounts launch.
          </p>
          <div className="mt-6">
            <ButtonLink to="/register?role=mentor" variant="secondary">
              Become a mentor or speaker
            </ButtonLink>
          </div>
        </article>
      </div>
    </section>
  )
}

export default CommunitySection
