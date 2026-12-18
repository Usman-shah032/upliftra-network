import { ArrowRight } from 'lucide-react'

import ButtonLink from '../../components/ui/ButtonLink'
import SectionHeading from '../../components/landing/SectionHeading'
import { usePageMeta } from '../../hooks/usePageMeta'

const values = [
  {
    number: '01',
    title: 'Learn',
    description:
      'Build practical skills through learning experiences, workshops and industry insights.',
  },
  {
    number: '02',
    title: 'Connect',
    description:
      'Meet students, professionals, mentors, recruiters and organizations through sessions and the community.',
  },
  {
    number: '03',
    title: 'Grow',
    description:
      'Discover opportunities that help you develop your skills and move forward in your career.',
  },
]

const audiences = [
  {
    number: '01',
    title: 'Students & Graduates',
    description:
      'Explore internships, jobs, scholarships, workshops and career guidance.',
  },
  {
    number: '02',
    title: 'Professionals & Mentors',
    description:
      'Share experience, guide emerging talent and build meaningful connections.',
  },
  {
    number: '03',
    title: 'Companies & Recruiters',
    description:
      'Reach emerging talent through sessions and partnerships; candidate discovery on the platform is planned.',
  },
  {
    number: '04',
    title: 'Universities & Organizations',
    description:
      'Explore opportunities to collaborate on learning and career development.',
  },
]

function AboutPage() {
  usePageMeta(
    'About',
    'What Upliftra Network is building: a career ecosystem for students, professionals, mentors, companies and universities in Pakistan.',
  )

  return (
    <>
      {/* Introduction */}
      <section className="border-b border-line bg-surface" aria-labelledby="about-heading">
        <div className="container-page section-y grid gap-10 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:items-center lg:gap-16">
          <div>
            <p className="text-eyebrow text-brand-600">About Upliftra Network</p>
            <h1 id="about-heading" className="mt-3 text-title text-navy-900">
              Helping people take the next step in their{' '}
              <span className="text-brand-600">careers.</span>
            </h1>
            <p className="mt-5 container-reading text-body-lg text-muted">
              Upliftra Network is being developed as a professional and career
              ecosystem designed to bring learners, professionals, mentors and
              organizations closer to opportunities for growth.
            </p>
            <p className="mt-4 container-reading text-body text-muted">
              Our focus is practical learning, meaningful connections and
              helping people discover pathways to their personal and
              professional goals.
            </p>

            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <ButtonLink to="/opportunities" size="lg">
                Explore opportunities
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </ButtonLink>
              <ButtonLink to="/register" variant="outline" size="lg">
                Join Upliftra
              </ButtonLink>
            </div>
          </div>

          {/* The one dark accent on the page */}
          <div className="rounded-card bg-navy-900 p-7 text-white sm:p-9">
            <p className="text-eyebrow text-brand-200">Our direction</p>
            <p className="mt-3 text-heading text-white">
              More access.
              <span className="block text-brand-500">More connections.</span>
              More growth.
            </p>
            <p className="mt-5 text-body text-white/75">
              We aim to make career development more accessible by connecting
              people with useful resources, learning experiences and
              professional communities.
            </p>
            <div className="mt-8 border-t border-white/15 pt-6">
              <p className="text-label text-white">Learn. Connect. Grow.</p>
              <p className="mt-2 text-supporting text-white/60">
                A simple direction guiding the community we are building.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* What guides us */}
      <section className="bg-canvas" aria-labelledby="values-heading">
        <div className="container-page section-y">
          <SectionHeading
            id="values-heading"
            eyebrow="What guides us"
            title="Learning should lead to progress."
            description="We want people to do more than collect information. Our goal is to help them learn useful skills, meet the right people and take practical steps toward their goals."
          />

          <ol className="mt-10 grid divide-y divide-line border-y border-line md:grid-cols-3 md:divide-x md:divide-y-0">
            {values.map((value) => (
              <li key={value.number} className="py-6 md:px-6 md:py-8 md:first:pl-0 md:last:pr-0">
                <span className="text-meta text-brand-700">{value.number}</span>
                <h3 className="mt-4 text-subheading text-navy-900">{value.title}</h3>
                <p className="mt-2 container-reading text-supporting text-muted">
                  {value.description}
                </p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Who we serve */}
      <section className="border-y border-line bg-surface" aria-labelledby="audiences-heading">
        <div className="container-page section-y grid gap-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-16">
          <SectionHeading
            id="audiences-heading"
            eyebrow="Who we serve"
            title="One ecosystem, different journeys."
            description="Upliftra Network is designed to support people and organizations at different stages of learning, hiring and professional development."
          />

          <ul className="divide-y divide-line border-y border-line">
            {audiences.map((audience) => (
              <li key={audience.number} className="flex gap-5 py-5">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control bg-brand-50 text-sm font-bold text-brand-700">
                  {audience.number}
                </span>
                <div>
                  <h3 className="text-subheading text-navy-900">{audience.title}</h3>
                  <p className="mt-1 text-supporting text-muted">{audience.description}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Closing */}
      <section className="bg-canvas" aria-labelledby="about-cta-heading">
        <div className="container-page section-y">
          <div className="rounded-card bg-navy-900 px-6 py-10 text-white sm:px-10 sm:py-12 lg:px-14">
            <div className="flex flex-col gap-8 lg:flex-row lg:items-center lg:justify-between">
              <div className="max-w-2xl">
                <p className="text-eyebrow text-brand-200">Take your next step</p>
                <h2 id="about-cta-heading" className="mt-3 text-heading text-white">
                  Your growth journey starts here.
                </h2>
                <p className="mt-4 text-body text-white/75">
                  Explore learning resources, discover opportunities and connect
                  with the Upliftra Network community.
                </p>
              </div>
              <ButtonLink to="/register" variant="inverse" size="lg" className="shrink-0">
                Join Upliftra
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </ButtonLink>
            </div>
          </div>
        </div>
      </section>
    </>
  )
}

export default AboutPage
