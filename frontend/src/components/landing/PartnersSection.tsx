import { Building2, Check, Handshake, School } from 'lucide-react'

import ButtonLink from '../ui/ButtonLink'
import SectionHeading from './SectionHeading'

const partnerTypes = [
  {
    icon: Building2,
    title: 'Companies & recruiters',
    points: [
      'Publish internships, jobs and graduate programs',
      'Run recruitment drives and discover candidates',
      'Nominate experts for workshops and mentorship',
    ],
  },
  {
    icon: School,
    title: 'Universities',
    points: [
      'Joint workshops, career sessions and industry talks',
      'Campus Ambassador program for student engagement',
      'Internship awareness and placement support',
    ],
  },
  {
    icon: Handshake,
    title: 'Organizations & institutes',
    points: [
      'Volunteer programs, training initiatives and competitions',
      'Incubation, startup mentorship and accelerator programs',
      'Sector-specific networking and career programs',
    ],
  },
]

function PartnersSection() {
  return (
    <section id="partners" className="scroll-mt-24 bg-navy-900 text-white">
      <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 sm:py-16 lg:px-8 lg:py-20">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <SectionHeading
            eyebrow="For organizations"
            title="Partner with Upliftra Network."
            description="Reach emerging talent, strengthen your employer brand and connect academia with industry through structured collaboration."
            tone="dark"
          />
          <div className="flex shrink-0 flex-col gap-3 sm:flex-row">
            <ButtonLink to="/register?role=recruiter" variant="inverse" size="lg">
              Join as a company or recruiter
            </ButtonLink>
            <ButtonLink
              to="/contact#partnerships"
              variant="ghost"
              size="lg"
              className="border border-white/20 text-white hover:bg-white/10 hover:text-white"
            >
              Discuss a partnership
            </ButtonLink>
          </div>
        </div>

        <div className="mt-10 grid gap-4 md:grid-cols-3">
          {partnerTypes.map((type) => (
            <article
              key={type.title}
              className="rounded-2xl border border-white/10 bg-white/5 p-6 backdrop-blur-sm"
            >
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/10 text-brand-200">
                <type.icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <h3 className="mt-4 text-lg font-bold">{type.title}</h3>
              <ul className="mt-3 space-y-2">
                {type.points.map((point) => (
                  <li key={point} className="flex items-start gap-2 text-sm leading-6 text-white/75">
                    <Check className="mt-1 h-4 w-4 shrink-0 text-brand-500" aria-hidden="true" />
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}

export default PartnersSection
