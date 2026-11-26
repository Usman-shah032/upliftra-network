import { ArrowRight, BookOpen, TrendingUp, Users } from 'lucide-react'
import { Link } from 'react-router-dom'

import SectionHeading from './SectionHeading'

const pillars = [
  {
    icon: BookOpen,
    title: 'Learn',
    text: 'Practical, career-oriented learning through courses, workshops and industry sessions.',
  },
  {
    icon: Users,
    title: 'Connect',
    text: 'Mentors, professionals, recruiters, universities and a growing professional community.',
  },
  {
    icon: TrendingUp,
    title: 'Grow',
    text: 'Internships, jobs, scholarships and collaborations that turn skills into real progress.',
  },
]

function IntroSection() {
  return (
    <section className="bg-white">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:px-6 sm:py-16 lg:grid-cols-[1fr_1.1fr] lg:items-center lg:gap-16 lg:px-8 lg:py-20">
        <div>
          <SectionHeading
            eyebrow="What is Upliftra Network"
            title="One platform for your whole career journey."
            description="Upliftra Network brings career development, professional networking, mentorship, learning and opportunities into one connected ecosystem. Start as a student, grow as a professional, give back as a mentor, or hire and collaborate as an organization."
          />
          <Link
            to="/about"
            className="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-brand-600 transition hover:text-brand-700"
          >
            Read about our mission
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>

        <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-1">
          {pillars.map((pillar) => (
            <article
              key={pillar.title}
              className="flex gap-4 rounded-2xl border border-line bg-canvas p-5 transition hover:border-brand-200 hover:bg-white hover:shadow-float"
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
                <pillar.icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <h3 className="text-lg font-bold text-navy-900">{pillar.title}</h3>
                <p className="mt-1 text-sm leading-6 text-muted">{pillar.text}</p>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}

export default IntroSection
