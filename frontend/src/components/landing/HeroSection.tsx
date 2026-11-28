import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'

import ButtonLink from '../ui/ButtonLink'
import { site } from '../../config/site'

const audiences = [
  'students',
  'graduates',
  'professionals',
  'mentors',
  'companies',
  'universities',
]

function HeroSection() {
  const audienceLine = `${audiences.slice(0, -1).join(', ')} and ${audiences[audiences.length - 1]}`

  return (
    <section
      className="relative isolate overflow-hidden bg-navy-900 text-white"
      aria-labelledby="hero-heading"
    >
      {/* Background layers, back to front: solid navy (section background),
          a still frame of the video, then the looping video itself. The
          still frame is also the video poster, so the first paint shows it
          before any video data arrives, and it stays visible when playback
          fails, is disabled, or the visitor prefers reduced motion. */}
      <img
        src="/hero-poster.webp"
        alt=""
        aria-hidden="true"
        width={1366}
        height={768}
        decoding="async"
        className="absolute inset-0 -z-30 h-full w-full object-cover"
      />
      <video
        className="absolute inset-0 -z-20 h-full w-full object-cover motion-reduce:hidden"
        autoPlay
        loop
        muted
        playsInline
        preload="metadata"
        poster="/hero-poster.webp"
        disablePictureInPicture
        aria-hidden="true"
      >
        <source src="/hero-background.mp4" type="video/mp4" />
      </video>
      {/* Readability overlay: strongest behind the text column, lighter on
          the right so the video stays visible on wide screens. */}
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-10 bg-gradient-to-r from-navy-900/95 via-navy-900/85 to-navy-900/50"
      />

      <div className="container-page py-14 sm:py-20 lg:py-28">
        <div className="max-w-3xl">
          <p className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-meta uppercase tracking-[0.14em] text-white/90">
            <span className="h-1.5 w-1.5 rounded-full bg-brand-500" aria-hidden="true" />
            Career development platform · {site.region}
          </p>

          <h1 id="hero-heading" className="mt-5 text-display text-white">
            Build your career with
            <span className="block text-brand-500">Upliftra Network.</span>
          </h1>

          <p className="mt-5 container-reading text-body text-white/80 sm:text-body-lg">
            One platform for opportunities, mentorship, practical learning and
            events. Discover your next step, learn from experienced people and
            connect with companies and universities that are looking for you.
          </p>

          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
            <ButtonLink to="/opportunities" size="lg">
              Explore opportunities
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </ButtonLink>
            <ButtonLink to="/mentors" size="lg" variant="inverse">
              Find a mentor
            </ButtonLink>
            <Link
              to="/register"
              className="inline-flex min-h-11 items-center gap-1.5 self-start rounded-control px-2 text-sm font-semibold text-white underline-offset-4 transition-colors duration-150 hover:text-brand-200 hover:underline focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white/40 sm:px-3"
            >
              Join Upliftra
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>

          <p className="mt-8 text-supporting text-white/70">
            Built for {audienceLine}.
          </p>
        </div>
      </div>
    </section>
  )
}

export default HeroSection
