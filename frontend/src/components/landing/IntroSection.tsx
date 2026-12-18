import { ArrowRight, BookOpen, TrendingUp, Users } from 'lucide-react'
import { Link } from 'react-router-dom'

const pillars = [
  {
    icon: BookOpen,
    title: 'Learn',
    text: 'Practical, career-oriented learning through course outlines, workshops and industry sessions.',
  },
  {
    icon: Users,
    title: 'Connect',
    text: 'A growing professional community today, with mentor and recruiter connections on the platform planned.',
  },
  {
    icon: TrendingUp,
    title: 'Grow',
    text: 'Pathways into internships, jobs, scholarships and collaborations that turn skills into real progress.',
  },
]

/**
 * Editorial introduction: a reading-width explanation on the left and the
 * three platform pillars as a simple bordered list on the right.
 */
function IntroSection() {
  return (
    <section className="bg-surface" aria-labelledby="intro-heading">
      <div className="container-page section-y grid gap-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:items-center lg:gap-16">
        <div>
          <p className="text-eyebrow text-brand-600">What is Upliftra Network</p>
          <h2 id="intro-heading" className="mt-3 text-heading text-navy-900">
            One platform for your whole career journey.
          </h2>
          <p className="mt-4 container-reading text-body-lg text-muted">
            Upliftra Network is bringing career development, professional
            networking, mentorship, learning and opportunities into one
            connected ecosystem.
          </p>
          <p className="mt-3 container-reading text-body text-muted">
            Start as a student, grow as a professional, give back as a mentor,
            or collaborate as an organization.
          </p>
          <Link
            to="/about"
            className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-control text-sm font-semibold text-brand-600 transition-colors duration-150 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30"
          >
            Read about our mission
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>

        <ul className="divide-y divide-line border-y border-line">
          {pillars.map((pillar) => (
            <li key={pillar.title} className="flex gap-4 py-5">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control bg-brand-50 text-brand-600">
                <pillar.icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <h3 className="text-subheading text-navy-900">{pillar.title}</h3>
                <p className="mt-1 text-supporting text-muted">{pillar.text}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

export default IntroSection
