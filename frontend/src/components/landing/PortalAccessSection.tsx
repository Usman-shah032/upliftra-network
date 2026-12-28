import {
  ArrowRight,
  Briefcase,
  Building2,
  Check,
  GraduationCap,
  UserRoundCheck,
} from 'lucide-react'
import { Link } from 'react-router-dom'

import { legalPublications } from '../../data/legalDocuments'
import { registrationAvailability, useLegalRequirements } from '../../lib/legal'
import Badge from '../ui/Badge'
import ButtonLink from '../ui/ButtonLink'
import SectionHeading from './SectionHeading'

/**
 * The four member roles. Students register first (`open: true`, linking to
 * /register with the role preselected; a UI preference only, carrying no
 * authorization); whether that registration is open right now is read from
 * the backend and the published registry, exactly as the registration page
 * reads it, so the copy never claims more than the backend allows. The
 * other roles register in later phases: their cards say so and offer the
 * honest route that exists today (contact, or browsing the public content).
 */
const portals = [
  {
    role: 'student',
    open: true,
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
    to: '/register?role=student',
  },
  {
    role: 'professional',
    open: false,
    icon: Briefcase,
    title: 'Professional Portal',
    text: 'For working professionals who want to keep moving: sharpen skills, widen your network and prepare for the next role.',
    benefits: [
      'Career development resources',
      'Professional learning and upskilling',
      'Networking with peers and mentors (planned)',
      'Skill development paths',
    ],
    cta: 'Browse course outlines',
    to: '/learning',
  },
  {
    role: 'mentor',
    open: false,
    icon: UserRoundCheck,
    title: 'Mentor Portal',
    text: 'For experienced people who want to give back: share what you know and help students and professionals move forward.',
    benefits: [
      'Share your professional expertise',
      'Support students and professionals',
      'Speak at sessions and workshops',
      'Join mentorship programs as they launch',
    ],
    cta: 'Contact us about mentoring',
    to: '/contact#mentorship',
  },
  {
    role: 'recruiter',
    open: false,
    icon: Building2,
    title: 'Recruiter / Company Portal',
    text: 'For companies and recruiters looking for talent: record your interest in reaching students and professionals as recruitment tools open, and work with the ecosystem.',
    benefits: [
      'Talent discovery (planned)',
      'Posting internships, jobs and graduate programs (planned)',
      'Recruitment drives and sessions, arranged with the team',
      'Organization partnerships',
    ],
    cta: 'Contact us about hiring',
    to: '/contact#recruitment',
  },
]

/** What the section may say about student registration: open on the backend's word only. */
type StudentRegistration = 'open' | 'closed' | 'unknown'

const STUDENT_COPY: Record<StudentRegistration, { badge: string; description: string; notice: string }> = {
  open: {
    badge: 'Open',
    description:
      'Four roles, one ecosystem. Student registration is open now; professional, mentor and recruiter registration follow in later phases. Your portal shows your account, your profile and the site\'s resources today, with role-specific tools planned.',
    notice:
      'Student registration and the student portal are open. Professional, mentor and recruiter registration open in later phases; mentor and recruiter access is confirmed separately by Upliftra Network.',
  },
  closed: {
    badge: 'Opening soon',
    description:
      'Four roles, one ecosystem. Student registration opens first, once the legal documents are published; professional, mentor and recruiter registration follow in later phases. Your portal will show your account, your profile and the site\'s resources, with role-specific tools planned.',
    notice:
      'Student registration is not open yet; it opens once the legal documents are published. Professional, mentor and recruiter registration follow in later phases; mentor and recruiter access is confirmed separately by Upliftra Network.',
  },
  unknown: {
    badge: 'Students first',
    description:
      'Four roles, one ecosystem. Student registration comes first; professional, mentor and recruiter registration follow in later phases. Your portal shows your account, your profile and the site\'s resources, with role-specific tools planned.',
    notice:
      'Students register first; the registration page says whether registration is open right now. Professional, mentor and recruiter registration follow in later phases; mentor and recruiter access is confirmed separately by Upliftra Network.',
  },
}

function PortalAccessSection() {
  const requirements = useLegalRequirements()
  const studentRegistration: StudentRegistration =
    requirements.status === 'ready' ? (registrationAvailability(requirements.requirements, legalPublications).open ? 'open' : 'closed') : 'unknown'
  const copy = STUDENT_COPY[studentRegistration]
  return (
    <section className="bg-canvas" aria-labelledby="portal-access-heading">
      <div className="container-page section-y">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <SectionHeading
            id="portal-access-heading"
            eyebrow="Portals"
            title="Choose your path into the ecosystem."
            description={copy.description}
          />
          <div className="flex max-w-md shrink-0 items-start gap-3 rounded-card border border-line bg-surface px-4 py-3">
            <Badge variant="primary" className="mt-0.5 shrink-0">
              Beta
            </Badge>
            <p className="text-supporting text-muted">{copy.notice}</p>
          </div>
        </div>

        <ul className="mt-10 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {portals.map((portal) => (
            <li key={portal.role} className="h-full">
              <article className="flex h-full flex-col rounded-card border border-line bg-surface card-pad transition-[border-color,box-shadow] duration-200 hover:border-brand-200 hover:shadow-card">
                <span className="flex h-11 w-11 items-center justify-center rounded-control bg-brand-50 text-brand-600">
                  <portal.icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="mt-5 flex flex-wrap items-center gap-2">
                  <h3 className="text-subheading text-navy-900">{portal.title}</h3>
                  {portal.open ? (
                    <Badge variant={studentRegistration === 'open' ? 'success' : 'info'}>{copy.badge}</Badge>
                  ) : (
                    <Badge>Registration opens later</Badge>
                  )}
                </div>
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
                  <ButtonLink to={portal.to} variant={portal.open ? 'primary' : 'outline'} className="w-full">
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
