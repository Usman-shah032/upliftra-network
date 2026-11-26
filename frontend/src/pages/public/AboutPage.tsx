
import { Link } from 'react-router-dom'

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
      'Connect with students, professionals, mentors, recruiters and organizations.',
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
    title: 'Students & Graduates',
    description:
      'Explore internships, jobs, scholarships, workshops and career guidance.',
    icon: '01',
  },
  {
    title: 'Professionals & Mentors',
    description:
      'Share experience, guide emerging talent and build meaningful connections.',
    icon: '02',
  },
  {
    title: 'Companies & Recruiters',
    description:
      'Connect with emerging talent and discover potential candidates.',
    icon: '03',
  },
  {
    title: 'Universities & Organizations',
    description:
      'Explore opportunities to collaborate on learning and career development.',
    icon: '04',
  },
]

function AboutPage() {
  usePageMeta(
    'About',
    'What Upliftra Network is building: a career ecosystem for students, professionals, mentors, companies and universities in Pakistan.',
  )

  return (
    <div className="min-h-screen bg-[#f4f7fb] text-[#172033]">
      <section className="relative overflow-hidden border-b border-[#dce3ec] bg-white">
        <div className="pointer-events-none absolute -right-20 -top-24 h-80 w-80 rounded-full bg-blue-100/80 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 left-1/4 h-72 w-72 rounded-full bg-sky-100/60 blur-3xl" />

        <div className="relative mx-auto grid max-w-7xl gap-12 px-6 py-16 sm:py-20 lg:grid-cols-[1.15fr_0.85fr] lg:items-center lg:px-8 lg:py-24">
          <div>
            <span className="inline-flex items-center rounded-full border border-blue-100 bg-blue-50 px-4 py-2 text-sm font-semibold text-[#1769e0]">
              About Upliftra Network
            </span>

            <h1 className="mt-6 max-w-3xl text-4xl font-extrabold leading-tight tracking-tight text-[#0b1f3a] sm:text-5xl lg:text-6xl">
              Helping people take the next step in their
              <span className="text-[#1769e0]"> careers.</span>
            </h1>

            <p className="mt-6 max-w-2xl text-base leading-8 text-[#5e6b7d] sm:text-lg">
              Upliftra Network is being developed as a professional and
              career ecosystem designed to bring learners, professionals,
              mentors and organizations closer to opportunities for growth.
            </p>

            <p className="mt-4 max-w-2xl leading-7 text-[#5e6b7d]">
              Our focus is practical learning, meaningful connections and
              helping people discover pathways to their personal and
              professional goals.
            </p>

            <div className="mt-8 flex flex-wrap gap-3">
              <Link
                to="/opportunities"
                className="inline-flex items-center justify-center rounded-xl bg-[#1769e0] px-6 py-3.5 text-sm font-bold text-white shadow-lg shadow-blue-900/15 transition hover:-translate-y-0.5 hover:bg-[#0b1f3a]"
              >
                Explore opportunities →
              </Link>

              <Link
                to="/register"
                className="inline-flex items-center justify-center rounded-xl border border-[#dce3ec] bg-white px-6 py-3.5 text-sm font-bold text-[#172033] transition hover:border-blue-200 hover:bg-blue-50"
              >
                Join Upliftra
              </Link>
            </div>
          </div>

          <div className="relative">
            <div className="absolute -inset-3 rounded-[2rem] bg-gradient-to-br from-blue-100 to-slate-100 blur-xl" />

            <div className="relative overflow-hidden rounded-3xl bg-[#0b1f3a] p-7 text-white shadow-2xl sm:p-9">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white/10 text-xl font-extrabold tracking-tight text-white ring-1 ring-white/15">
                UN
              </div>

              <p className="mt-8 text-sm font-semibold uppercase tracking-[0.18em] text-blue-200">
                Our direction
              </p>

              <h2 className="mt-3 text-3xl font-bold leading-snug sm:text-4xl">
                More access.
                <span className="block text-blue-300">
                  More connections.
                </span>
                More growth.
              </h2>

              <p className="mt-5 leading-7 text-white/70">
                We aim to make career development more accessible by
                connecting people with useful resources, learning
                experiences and professional communities.
              </p>

              <div className="mt-8 border-t border-white/15 pt-6">
                <p className="text-sm font-semibold text-white">
                  Learn. Connect. Grow.
                </p>
                <p className="mt-2 text-sm leading-6 text-white/60">
                  A simple direction guiding the community we are building.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-6 py-14 lg:px-8 lg:py-20">
        <div className="max-w-3xl">
          <p className="text-sm font-bold uppercase tracking-[0.18em] text-[#1769e0]">
            What guides us
          </p>
          <h2 className="mt-3 text-3xl font-extrabold tracking-tight text-[#0b1f3a] sm:text-4xl">
            Learning should lead to progress.
          </h2>
          <p className="mt-4 leading-8 text-[#5e6b7d]">
            We want people to do more than collect information. Our goal
            is to help them learn useful skills, meet the right people and
            take practical steps toward their goals.
          </p>
        </div>

        <div className="mt-9 grid gap-5 md:grid-cols-3">
          {values.map((value) => (
            <article
              key={value.number}
              className="rounded-2xl border border-[#dce3ec] bg-white p-7 transition hover:-translate-y-1 hover:shadow-lg hover:shadow-slate-900/5"
            >
              <span className="text-sm font-extrabold tracking-widest text-[#1769e0]">
                {value.number}
              </span>
              <h3 className="mt-5 text-2xl font-bold text-[#0b1f3a]">
                {value.title}
              </h3>
              <p className="mt-3 text-sm leading-7 text-[#5e6b7d]">
                {value.description}
              </p>
            </article>
          ))}
        </div>
      </section>

      <section className="border-y border-[#dce3ec] bg-white">
        <div className="mx-auto max-w-7xl px-6 py-14 lg:px-8 lg:py-20">
          <div className="max-w-3xl">
            <p className="text-sm font-bold uppercase tracking-[0.18em] text-[#1769e0]">
              Who we serve
            </p>
            <h2 className="mt-3 text-3xl font-extrabold tracking-tight text-[#0b1f3a] sm:text-4xl">
              One ecosystem, different journeys.
            </h2>
            <p className="mt-4 leading-7 text-[#5e6b7d]">
              Upliftra Network is designed to support people and
              organizations at different stages of learning, hiring
              and professional development.
            </p>
          </div>

          <div className="mt-9 grid gap-5 sm:grid-cols-2">
            {audiences.map((audience) => (
              <article
                key={audience.icon}
                className="flex gap-5 rounded-2xl border border-[#dce3ec] bg-[#f8fafc] p-6 transition hover:border-blue-200 hover:bg-white hover:shadow-md"
              >
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-sm font-extrabold text-[#1769e0]">
                  {audience.icon}
                </span>

                <div>
                  <h3 className="text-lg font-bold text-[#0b1f3a]">
                    {audience.title}
                  </h3>
                  <p className="mt-2 text-sm leading-7 text-[#5e6b7d]">
                    {audience.description}
                  </p>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-6 py-14 lg:px-8 lg:py-20">
        <div className="relative overflow-hidden rounded-3xl bg-[#0b1f3a] px-7 py-10 text-white sm:px-10 sm:py-14">
          <div className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-[#1769e0]/40 blur-3xl" />

          <div className="relative flex flex-col gap-7 md:flex-row md:items-center md:justify-between">
            <div className="max-w-2xl">
              <p className="text-sm font-bold uppercase tracking-[0.16em] text-blue-200">
                Take your next step
              </p>
              <h2 className="mt-3 text-3xl font-extrabold leading-tight sm:text-4xl">
                Your growth journey starts here.
              </h2>
              <p className="mt-4 leading-7 text-white/70">
                Explore learning resources, discover opportunities and
                connect with the Upliftra Network community.
              </p>
            </div>

            <Link
              to="/register"
              className="inline-flex shrink-0 items-center justify-center rounded-xl bg-white px-6 py-3.5 text-sm font-bold text-[#0b1f3a] transition hover:-translate-y-0.5 hover:bg-blue-50"
            >
              Join the community →
            </Link>
          </div>
        </div>
      </section>
    </div>
  )
}

export default AboutPage
