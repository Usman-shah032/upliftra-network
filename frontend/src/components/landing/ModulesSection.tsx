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

const statusBadge: Record<ModuleStatus, { label: string; className: string }> = {
  live: {
    label: 'Available',
    className: 'bg-success-50 text-success-600',
  },
  preview: {
    label: 'Preview',
    className: 'bg-brand-50 text-brand-700',
  },
  soon: {
    label: 'In development',
    className: 'border border-line bg-white text-subtle',
  },
}

const modules: Module[] = [
  {
    icon: Briefcase,
    title: 'Opportunities',
    text: 'Jobs, internships, scholarships, fellowships, competitions and training programs in one searchable portal.',
    href: '/opportunities',
    status: 'live',
  },
  {
    icon: UserRoundCheck,
    title: 'Mentorship',
    text: 'Career guidance, technical mentorship and industry insight from experienced professionals. Mentor profiles and requests open with accounts.',
    href: '/mentors',
    status: 'preview',
  },
  {
    icon: GraduationCap,
    title: 'Learning Hub',
    text: 'Structured learning paths and practical courses across technology, business and professional skills.',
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
    text: 'Planned: suggest relevant mentors based on your profile, interests, skills and career goals once profiles and mentorship accounts exist.',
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
    <section className="bg-canvas">
      <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 sm:py-16 lg:px-8 lg:py-20">
        <SectionHeading
          eyebrow="Platform"
          title="Everything your career needs, in one place."
          description="Each module is built to work with the others, so what you learn, who you meet and where you apply all connect."
          align="center"
        />

        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {modules.map((module) => {
            const badge = statusBadge[module.status]
            const body = (
              <>
                <div className="flex items-start justify-between gap-3">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
                    <module.icon className="h-6 w-6" aria-hidden="true" />
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider ${badge.className}`}
                  >
                    {badge.label}
                  </span>
                </div>
                <h3 className="mt-5 text-lg font-bold text-navy-900">{module.title}</h3>
                <p className="mt-2 flex-1 text-sm leading-6 text-muted">{module.text}</p>
                {module.href && (
                  <span className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-brand-600">
                    Explore {module.title.toLowerCase()}
                    <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" aria-hidden="true" />
                  </span>
                )}
              </>
            )

            const classes =
              'group flex h-full flex-col rounded-2xl border border-line bg-white p-6 shadow-card transition'

            return module.href ? (
              <Link
                key={module.title}
                to={module.href}
                className={`${classes} hover:-translate-y-1 hover:border-brand-200 hover:shadow-float`}
              >
                {body}
              </Link>
            ) : (
              <article key={module.title} className={`${classes} opacity-90`}>
                {body}
              </article>
            )
          })}
        </div>
      </div>
    </section>
  )
}

export default ModulesSection
