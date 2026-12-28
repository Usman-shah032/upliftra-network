import { Building2, Check, Handshake, School } from 'lucide-react'

import ButtonLink from '../ui/ButtonLink'
import SectionHeading from './SectionHeading'

const partnerTypes = [
  {
    icon: Building2,
    title: 'Companies & recruiters',
    points: [
      'Publish internships, jobs and graduate programs (planned)',
      'Run recruitment drives with the community; candidate discovery on the platform is planned',
      'Nominate experts for workshops and mentorship',
    ],
  },
  {
    icon: School,
    title: 'Universities',
    points: [
      'Joint workshops, career sessions and industry talks',
      'Campus Ambassador program for student engagement (planned)',
      'Internship awareness and placement support (planned)',
    ],
  },
  {
    icon: Handshake,
    title: 'Organizations & institutes',
    points: [
      'Volunteer programs, training initiatives and competitions',
      'Incubation, startup mentorship and accelerator programs (planned)',
      'Sector-specific networking and career programs',
    ],
  },
]

/**
 * The homepage's one dark band: organizations' collaboration routes as
 * three bordered columns on navy, with the hiring and partnership contact
 * actions (recruiter registration opens in a later phase).
 */
function PartnersSection() {
  return (
    <section
      id="partners"
      className="scroll-mt-24 bg-navy-900 text-white"
      aria-labelledby="partners-heading"
    >
      <div className="container-page section-y">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <SectionHeading
            id="partners-heading"
            eyebrow="For organizations"
            title="Partner with Upliftra Network."
            description="Reach emerging talent, strengthen your employer brand and connect academia with industry through structured collaboration."
            tone="dark"
          />
          <div className="flex shrink-0 flex-col gap-3 sm:flex-row">
            <ButtonLink to="/contact#recruitment" variant="inverse" size="lg">
              Contact us about hiring
            </ButtonLink>
            <ButtonLink
              to="/contact#partnerships"
              variant="ghost"
              size="lg"
              className="border border-white/25 text-white hover:bg-white/10 hover:text-white focus-visible:ring-white/40"
            >
              Discuss a partnership
            </ButtonLink>
          </div>
        </div>

        <ul className="mt-10 grid divide-y divide-white/10 border-y border-white/10 md:grid-cols-3 md:divide-x md:divide-y-0">
          {partnerTypes.map((type) => (
            <li key={type.title} className="py-6 md:px-6 md:py-8 md:first:pl-0 md:last:pr-0">
              <span className="flex h-11 w-11 items-center justify-center rounded-control bg-white/10 text-brand-200">
                <type.icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <h3 className="mt-4 text-subheading text-white">{type.title}</h3>
              <ul className="mt-3 space-y-2">
                {type.points.map((point) => (
                  <li key={point} className="flex items-start gap-2 text-supporting text-white/75">
                    <Check className="mt-1 h-4 w-4 shrink-0 text-brand-500" aria-hidden="true" />
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

export default PartnersSection
