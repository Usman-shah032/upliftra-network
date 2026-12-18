import {
  ArrowRight,
  BrainCircuit,
  Briefcase,
  CalendarDays,
  Compass,
  GraduationCap,
  MessagesSquare,
  Rocket,
  UserRoundCheck,
} from 'lucide-react'
import { Link } from 'react-router-dom'

import Badge from '../ui/Badge'
import SectionHeading from './SectionHeading'

/**
 * Status reflects what a visitor can actually do today:
 * - live: the public page and its content are available to browse
 * - preview: the page exists, but the account-based service behind it
 *   (profiles, requests, matching) is not operational yet
 * - soon: planned capability, no page yet
 */
type ModuleStatus = 'live' | 'preview' | 'soon'

type Module = {
  icon: typeof Briefcase
  title: string
  text: string
  href?: string
  status: ModuleStatus
}

/* Semantic badge per status; text is the 700 shade, so each pair passes 4.5:1. */
const statusBadge: Record<ModuleStatus, { label: string; variant: 'success' | 'primary' | 'default' }> = {
  live: { label: 'Available', variant: 'success' },
  preview: { label: 'Planned', variant: 'primary' },
  soon: { label: 'Planned', variant: 'default' },
}

const modules: Module[] = [
  {
    icon: Briefcase,
    title: 'Opportunities',
    text: 'Informational career pathways across jobs, internships, scholarships, fellowships, competitions and training programs, searchable by category, level and format.',
    href: '/opportunities',
    status: 'live',
  },
  {
    icon: UserRoundCheck,
    title: 'Mentorship',
    text: 'Career guidance, technical mentorship and industry insight from experienced professionals. Mentor profiles and requests are planned.',
    href: '/mentors',
    status: 'preview',
  },
  {
    icon: GraduationCap,
    title: 'Learning Hub',
    text: 'Course outlines across technology, business and professional skills; enrolment, progress tracking and certificates are planned.',
    href: '/learning',
    status: 'live',
  },
  {
    icon: CalendarDays,
    title: 'Events & Workshops',
    text: 'Expert talks, hands-on workshops, career sessions and networking events, online and on campus.',
    href: '/events',
    status: 'live',
  },
  {
    icon: MessagesSquare,
    title: 'Community',
    text: 'Interest-based professional circles for discussion, questions and knowledge sharing.',
    status: 'soon',
  },
  {
    icon: Rocket,
    title: 'Startup Ecosystem',
    text: 'Startup profiles, co-founder and talent discovery, and business mentorship for founders.',
    status: 'soon',
  },
  {
    icon: BrainCircuit,
    title: 'AI Mentor Matching',
    text: 'Planned: suggest relevant mentors based on your profile, interests, skills and career goals once mentor profiles exist.',
    status: 'soon',
  },
  {
    icon: Compass,
    title: 'AI Career Coach',
    text: 'Planned: personalized career guidance, skill development suggestions and learning recommendations built on your goals and progress.',
    status: 'soon',
  },
]

function ModulesSection() {
  return (
    <section className="bg-surface" aria-labelledby="modules-heading">
      <div className="container-page section-y">
        <SectionHeading
          id="modules-heading"
          eyebrow="Platform"
          title="Everything your career needs, in one place."
          description="Each module is being built to work with the others, so that what you learn, who you meet and where you apply will connect."
          align="center"
        />

        <ul className="mt-10 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {modules.map((module) => {
            const badge = statusBadge[module.status]
            const body = (
              <>
                <div className="flex items-start justify-between gap-3">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control bg-brand-50 text-brand-600">
                    <module.icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <Badge variant={badge.variant}>{badge.label}</Badge>
                </div>
                <h3 className="mt-5 text-subheading text-navy-900">
                  {module.title}
                </h3>
                <p className="mt-2 flex-1 text-supporting text-muted">{module.text}</p>
                {module.href && (
                  <span className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-brand-600">
                    Explore {module.title.toLowerCase()}
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </span>
                )}
              </>
            )

            // Interactive cards (linked) respond to hover; planned modules
            // are informational and sit on the canvas tone so the difference
            // is visible without relying on colour alone.
            return (
              <li key={module.title} className="h-full">
                {module.href ? (
                  <Link
                    to={module.href}
                    className="flex h-full flex-col rounded-card border border-line bg-surface card-pad transition-[border-color,box-shadow] duration-200 hover:border-brand-200 hover:shadow-float focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30"
                  >
                    {body}
                  </Link>
                ) : (
                  <article className="flex h-full flex-col rounded-card border border-dashed border-line-strong bg-canvas card-pad">
                    {body}
                  </article>
                )}
              </li>
            )
          })}
        </ul>
      </div>
    </section>
  )
}

export default ModulesSection
