import {
  ArrowUpRight,
  Briefcase,
  CircleHelp,
  Handshake,
  MessageCircle,
  Users,
} from 'lucide-react'

import InfoNotice from '../../components/feedback/InfoNotice'
import ButtonLink from '../../components/ui/ButtonLink'
import PageHeader from '../../components/ui/PageHeader'
import { site } from '../../config/site'
import { usePageMeta } from '../../hooks/usePageMeta'

/**
 * Inquiry routes. Only verified channels are used: the WhatsApp community
 * from config/site.ts and existing in-app pages. No email address, phone
 * number or office address is shown because none has been confirmed yet.
 */
const inquiries = [
  {
    id: 'general',
    icon: MessageCircle,
    title: 'General questions',
    description:
      'Questions about the platform, upcoming sessions, courses or how to get started.',
    include: [
      'Whether you are a student, professional or organization',
      'What you are trying to do or find',
      'A link to the page or session you are asking about',
    ],
    action: {
      label: 'Ask in the WhatsApp community',
      to: site.links.whatsappCommunity,
      external: true,
    },
  },
  {
    id: 'mentorship',
    icon: Users,
    title: 'Mentorship',
    description:
      'For students and graduates who want guidance, and for professionals who want to mentor, speak at a session or run a workshop. Mentor registration opens in a later phase; record your interest here meanwhile.',
    include: [
      'Your field and current stage (studying, graduate, working)',
      'The kind of guidance you want, or the experience you can share',
      'How much time you can commit',
    ],
    action: { label: 'Explore mentorship', to: '/mentors' },
    secondary: { label: 'Sessions and workshops', to: '/events' },
  },
  {
    id: 'recruitment',
    icon: Briefcase,
    title: 'Recruitment and hiring',
    description:
      'For companies and recruiters who want to share internships, jobs or graduate programs with the community or run a recruitment drive. Recruiter registration and publishing listings on the platform are planned for a later phase.',
    include: [
      'Your organization and the roles you are hiring for',
      'Location, format and eligibility',
      'The official application route candidates should use',
    ],
    action: {
      label: 'Ask in the WhatsApp community',
      to: site.links.whatsappCommunity,
      external: true,
    },
  },
  {
    id: 'partnerships',
    icon: Handshake,
    title: 'Partnerships',
    description:
      'For universities, institutes and organizations interested in joint workshops, campus programs, training initiatives, competitions or sponsorship.',
    include: [
      'Your organization and your role in it',
      'The kind of collaboration you have in mind',
      'Timing and the audience you want to reach',
    ],
    action: {
      label: 'Reach the team on WhatsApp',
      to: site.links.whatsappCommunity,
      external: true,
    },
  },
]

function ContactPage() {
  usePageMeta(
    'Contact',
    'Reach the Upliftra Network team for general questions, mentorship, recruitment and partnership inquiries.',
  )

  return (
    <>
      <PageHeader
        eyebrow="Contact"
        title="Get in touch with the Upliftra Network team."
        description="Whether you are exploring the platform, want to mentor or be mentored, or represent an organization that wants to collaborate, pick the option that fits and tell us what you need."
      >
        <ButtonLink to={site.links.whatsappCommunity} external size="lg">
          Join the WhatsApp community
          <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
        </ButtonLink>
        <ButtonLink to="/faq" variant="outline" size="lg">
          Read the FAQs
        </ButtonLink>
      </PageHeader>

      <section className="bg-canvas" aria-labelledby="inquiries-heading">
        <div className="container-page section-y-sm">
          <InfoNotice title="Direct contact details are being confirmed.">
            An official email address and other direct channels will be published
            here once they are verified. Until then, the Upliftra Network WhatsApp
            community is the way to reach the team, and the options below point
            you to the right place for each kind of inquiry.
          </InfoNotice>

          <h2 id="inquiries-heading" className="mt-10 text-heading text-navy-900">
            Choose the inquiry that fits.
          </h2>

          <ul className="mt-6 grid gap-4 md:grid-cols-2">
            {inquiries.map((inquiry) => (
              <li key={inquiry.id} className="h-full">
                <article
                  id={inquiry.id}
                  className="flex h-full scroll-mt-28 flex-col rounded-card border border-line bg-surface card-pad"
                >
                  <span className="flex h-11 w-11 items-center justify-center rounded-control bg-brand-50 text-brand-600">
                    <inquiry.icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <h3 className="mt-5 text-subheading text-navy-900">{inquiry.title}</h3>
                  <p className="mt-2 text-supporting text-muted">{inquiry.description}</p>

                  <p className="mt-5 text-eyebrow text-subtle">Helpful to include</p>
                  <ul className="mt-2 flex-1 space-y-1.5">
                    {inquiry.include.map((item) => (
                      <li key={item} className="flex gap-2 text-supporting text-muted">
                        <span aria-hidden="true" className="text-brand-600">
                          &bull;
                        </span>
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>

                  <div className="mt-6 flex flex-wrap gap-3 border-t border-line pt-5">
                    <ButtonLink to={inquiry.action.to} external={inquiry.action.external}>
                      {inquiry.action.label}
                      {inquiry.action.external && (
                        <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                      )}
                    </ButtonLink>
                    {inquiry.secondary && (
                      <ButtonLink to={inquiry.secondary.to} variant="outline">
                        {inquiry.secondary.label}
                      </ButtonLink>
                    )}
                  </div>
                </article>
              </li>
            ))}
          </ul>

          <div className="mt-8 flex flex-col gap-5 rounded-card border border-line bg-surface card-pad sm:flex-row sm:items-center sm:justify-between">
            <div className="flex gap-4">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control bg-brand-50 text-brand-600">
                <CircleHelp className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-subheading text-navy-900">Before you reach out</h2>
                <p className="mt-1 container-reading text-supporting text-muted">
                  The FAQs cover who can join, what is listed, how mentorship works
                  and how organizations collaborate. Opportunities on the site are
                  informational pathways, so confirm deadlines with the provider.
                </p>
              </div>
            </div>
            <ButtonLink to="/faq" variant="outline" className="shrink-0">
              Browse the FAQs
            </ButtonLink>
          </div>
        </div>
      </section>
    </>
  )
}

export default ContactPage
