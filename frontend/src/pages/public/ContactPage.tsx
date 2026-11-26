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
      'For students and graduates who want guidance, and for professionals who want to mentor, speak at a session or run a workshop.',
    include: [
      'Your field and current stage (studying, graduate, working)',
      'The kind of guidance you want, or the experience you can share',
      'How much time you can commit',
    ],
    action: { label: 'Explore mentorship', to: '/mentors' },
    secondary: { label: 'Register as a mentor', to: '/register' },
  },
  {
    id: 'recruitment',
    icon: Briefcase,
    title: 'Recruitment and hiring',
    description:
      'For companies and recruiters who want to publish internships, jobs or graduate programs, or run a recruitment drive with the community.',
    include: [
      'Your organization and the roles you are hiring for',
      'Location, format and eligibility',
      'The official application route candidates should use',
    ],
    action: { label: 'Join as a company or recruiter', to: '/register' },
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

      <section className="bg-canvas">
        <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 sm:py-14 lg:px-8 lg:py-16">
          <InfoNotice title="Direct contact details are being confirmed.">
            An official email address and other direct channels will be published
            here once they are verified. Until then, the Upliftra Network WhatsApp
            community is the way to reach the team, and the options below point
            you to the right place for each kind of inquiry.
          </InfoNotice>

          <div className="mt-10 grid gap-5 md:grid-cols-2">
            {inquiries.map((inquiry) => (
              <article
                key={inquiry.id}
                id={inquiry.id}
                className="flex scroll-mt-28 flex-col rounded-2xl border border-line bg-white p-6 shadow-card sm:p-7"
              >
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
                  <inquiry.icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <h2 className="mt-5 text-xl font-bold tracking-tight text-navy-900">
                  {inquiry.title}
                </h2>
                <p className="mt-2 text-sm leading-7 text-muted">{inquiry.description}</p>

                <p className="mt-5 text-xs font-bold uppercase tracking-[0.18em] text-subtle">
                  Helpful to include
                </p>
                <ul className="mt-2 flex-1 space-y-1.5">
                  {inquiry.include.map((item) => (
                    <li key={item} className="flex gap-2 text-sm leading-6 text-muted">
                      <span aria-hidden="true" className="text-brand-600">
                        &bull;
                      </span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>

                <div className="mt-6 flex flex-wrap gap-3">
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
            ))}
          </div>

          <div className="mt-10 flex flex-col gap-5 rounded-2xl border border-line bg-white p-6 sm:flex-row sm:items-center sm:justify-between sm:p-7">
            <div className="flex gap-4">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
                <CircleHelp className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-lg font-bold tracking-tight text-navy-900">
                  Before you reach out
                </h2>
                <p className="mt-1 text-sm leading-6 text-muted">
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
