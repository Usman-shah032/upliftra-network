import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'

import SectionHeading from './SectionHeading'

const audiences = [
  {
    title: 'Students & graduates',
    text: 'Internships, scholarships, first jobs, mentors and practical skills for the start of your career.',
    href: '/opportunities',
    label: 'Explore opportunities',
  },
  {
    title: 'Working professionals',
    text: 'Keep learning, grow your network, find your next role and share what you know as a mentor.',
    href: '/learning',
    label: 'Keep growing',
  },
  {
    title: 'Mentors & trainers',
    text: 'Guide students and young professionals, run sessions and workshops, and build your professional profile.',
    href: '/register',
    label: 'Become a mentor',
  },
  {
    title: 'Companies & recruiters',
    text: 'Publish internships and jobs, discover candidates, run recruitment drives and build your employer brand.',
    href: '/register',
    label: 'Hire talent',
  },
  {
    title: 'Universities',
    text: 'Connect your students with industry through events, workshops, campus ambassadors and placements.',
    href: '/about',
    label: 'Partner with us',
  },
  {
    title: 'Organizations & startups',
    text: 'Share programs, volunteer roles and training, or find co-founders and early team members.',
    href: '/about',
    label: 'Collaborate',
  },
]

function AudienceSection() {
  return (
    <section className="bg-canvas">
      <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 sm:py-16 lg:px-8 lg:py-20">
        <SectionHeading
          eyebrow="Who it is for"
          title="One ecosystem, many journeys."
          description="Upliftra Network is designed around the people and organizations that make a career ecosystem work."
        />

        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {audiences.map((item) => (
            <article
              key={item.title}
              className="flex h-full flex-col rounded-2xl border border-line bg-white p-6 shadow-card transition hover:-translate-y-1 hover:border-brand-200 hover:shadow-float"
            >
              <h3 className="text-lg font-bold text-navy-900">{item.title}</h3>
              <p className="mt-2 flex-1 text-sm leading-6 text-muted">{item.text}</p>
              <Link
                to={item.href}
                className="mt-5 inline-flex items-center gap-2 border-t border-line pt-4 text-sm font-semibold text-brand-600 transition hover:text-brand-700"
              >
                {item.label}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}

export default AudienceSection
