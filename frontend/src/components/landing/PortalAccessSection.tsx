import {
  ArrowRight,
  Briefcase,
  Building2,
  Check,
  GraduationCap,
  UserRoundCheck,
} from 'lucide-react'
import { Link } from 'react-router-dom'

import Badge from '../ui/Badge'
import ButtonLink from '../ui/ButtonLink'
import SectionHeading from './SectionHeading'

/**
 * The four roles the registration form supports today. The `role` value is
 * passed to /register as a query parameter so the form can preselect it;
 * it is a UI preference only and carries no authorization.
 */
const portals = [
  {
    role: 'student',
    icon: GraduationCap,
    title: 'Student Portal',
    text: 'For students and recent graduates starting out: explore career paths and find the people and resources that help you take the first step.',
    benefits: [
      'Career exploration and guidance',
      'Courses and learning paths',
      'Internships, jobs and scholarships',
      'Mentorship from professionals (planned)',
    ],
    cta: 'Join as a student',
  },
  {
    role: 'professional',
    icon: Briefcase,
    title: 'Professional Portal',
    text: 'For working professionals who want to keep moving: sharpen skills, widen your network and prepare for the next role.',
    benefits: [
      'Career development resources',
      'Professional learning and upskilling',
      'Networking with peers and mentors (planned)',
      'Skill development paths',
    ],
    cta: 'Join as a professional',
  },
  {
    role: 'mentor',
    icon: UserRoundCheck,
    title: 'Mentor Portal',
    text: 'For experienced people who want to give back: share what you know and help students and professionals move forward.',
    benefits: [
      'Share your professional expertise',
      'Support students and professionals',
      'Speak at sessions and workshops',
      'Join mentorship programs as they launch',
    ],
    cta: 'Join as a mentor',
  },
  {
    role: 'recruiter',
    icon: Building2,
    title: 'Recruiter / Company Portal',
    text: 'For companies and recruiters looking for talent: record your interest in reaching students and professionals as recruitment tools open, and work with the ecosystem.',
    benefits: [
      'Talent discovery (planned)',
      'Posting internships, jobs and graduate programs (planned)',
      'Recruitment drives and sessions, arranged with the team',
      'Organization partnerships',
    ],
    cta: 'Join as a recruiter',
  },
]

function PortalAccessSection() {
  return (
    <section className="bg-canvas" aria-labelledby="portal-access-heading">
      <div className="container-page section-y">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <SectionHeading
            id="portal-access-heading"
            eyebrow="Portals"
            title="Choose your path into the ecosystem."
            description="Four ways to join. Pick yours to open registration with the right role already selected; your portal shows your account and profile today, with role-specific tools planned."
          />
          <div className="flex max-w-md shrink-0 items-start gap-3 rounded-card border border-line bg-surface px-4 py-3">
            <Badge variant="primary" className="mt-0.5 shrink-0">
              Beta
            </Badge>
            <p className="text-supporting text-muted">
              Account creation and your portal are available. Mentor and recruiter tools are planned, and mentor and
              recruiter access is confirmed separately by Upliftra Network.
            </p>
          </div>
        </div>

        <ul className="mt-10 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {portals.map((portal) => (
            <li key={portal.role} className="h-full">
              <article className="flex h-full flex-col rounded-card border border-line bg-surface card-pad transition-[border-color,box-shadow] duration-200 hover:border-brand-200 hover:shadow-card">
                <span className="flex h-11 w-11 items-center justify-center rounded-control bg-brand-50 text-brand-600">
                  <portal.icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <h3 className="mt-5 text-subheading text-navy-900">{portal.title}</h3>
                <p className="mt-2 text-supporting text-muted">{portal.text}</p>
                <ul className="mt-5 flex-1 space-y-2 border-t border-line pt-5">
                  {portal.benefits.map((benefit) => (
                    <li key={benefit} className="flex items-start gap-2 text-supporting text-ink">
                      <Check className="mt-1 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
                      <span>{benefit}</span>
                    </li>
                  ))}
                </ul>
                <div className="mt-6">
                  <ButtonLink
                    to={`/register?role=${portal.role}`}
                    variant="outline"
                    className="w-full"
                  >
                    {portal.cta}
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </ButtonLink>
                </div>
              </article>
            </li>
          ))}
        </ul>

        <p className="mt-8 text-supporting text-muted">
          Universities, institutes, startups and other organizations are part of
          the ecosystem too.{' '}
          <Link
            to="#partners"
            className="inline-flex min-h-9 items-center gap-1 rounded-sm font-semibold text-brand-600 transition-colors duration-150 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30"
          >
            See how organizations partner with Upliftra
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </p>
      </div>
    </section>
  )
}

export default PortalAccessSection
