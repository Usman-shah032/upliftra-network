import { ArrowRight, ArrowUpRight, MessageCircle, Sparkles } from 'lucide-react'
import { Link } from 'react-router-dom'

import ButtonLink from '../ui/ButtonLink'
import SectionHeading from './SectionHeading'
import { site } from '../../config/site'

/**
 * Community access and the invitation to give back, side by side. The
 * closing invitation to join the platform lives in FinalCtaSection, so this
 * section stays focused on connections.
 */
function CommunitySection() {
  return (
    <section className="bg-canvas" aria-labelledby="community-heading">
      <div className="container-page section-y">
        <SectionHeading
          id="community-heading"
          eyebrow="Community"
          title="Grow with the Upliftra community."
          description="Connections, conversations and announcements happen in the WhatsApp community today; the in-platform community is planned."
        />

        <div className="mt-10 grid gap-4 md:grid-cols-2">
          <article className="flex flex-col rounded-card border border-line bg-surface card-pad">
            <span className="flex h-11 w-11 items-center justify-center rounded-control bg-success-50 text-success-700">
              <MessageCircle className="h-5 w-5" aria-hidden="true" />
            </span>
            <h3 className="mt-5 text-subheading text-navy-900">Join the WhatsApp community</h3>
            <p className="mt-2 flex-1 text-supporting text-muted">
              Session announcements, opportunity alerts and discussions happen
              in our WhatsApp community until the planned in-platform community
              opens.
            </p>
            <div className="mt-6">
              <ButtonLink to={site.links.whatsappCommunity} external>
                Join the WhatsApp community
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </ButtonLink>
            </div>
          </article>

          <article className="flex flex-col rounded-card border border-line bg-surface card-pad">
            <span className="flex h-11 w-11 items-center justify-center rounded-control bg-brand-50 text-brand-600">
              <Sparkles className="h-5 w-5" aria-hidden="true" />
            </span>
            <h3 className="mt-5 text-subheading text-navy-900">
              Your experience can help someone move forward.
            </h3>
            <p className="mt-2 flex-1 text-supporting text-muted">
              Mentor a student, speak at a session or run a workshop. Mentor
              registration opens in a later phase; until then, contact us to
              record your interest. Mentor access is confirmed separately by
              Upliftra Network.
            </p>
            <div className="mt-6">
              <Link
                to="/contact#mentorship"
                className="inline-flex min-h-11 items-center gap-1.5 rounded-control text-sm font-semibold text-brand-600 transition-colors duration-150 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30"
              >
                Contact us about mentoring
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </article>
        </div>
      </div>
    </section>
  )
}

export default CommunitySection
