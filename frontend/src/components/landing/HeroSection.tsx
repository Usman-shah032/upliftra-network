import { ArrowRight } from 'lucide-react'

import ButtonLink from '../ui/ButtonLink'
import { site } from '../../config/site'

const audiences = [
  'Students',
  'Graduates',
  'Professionals',
  'Mentors',
  'Companies',
  'Universities',
]

function HeroSection() {
  return (
    <section className="relative isolate overflow-hidden bg-navy-900 text-white">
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
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-10 bg-gradient-to-r from-navy-900/95 via-navy-900/80 to-navy-900/45"
      />

      <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6 sm:py-24 lg:px-8 lg:py-32">
        <div className="max-w-3xl">
          <p className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-4 py-2 text-xs font-bold uppercase tracking-[0.16em] text-white/90 backdrop-blur-sm">
            <span className="h-2 w-2 rounded-full bg-brand-500" aria-hidden="true" />
            Career development platform · {site.region}
          </p>

          <h1 className="mt-6 text-4xl font-extrabold leading-[1.08] tracking-tight sm:text-5xl lg:text-6xl">
            Build your career with
            <span className="block text-brand-500">Upliftra Network.</span>
          </h1>

          <p className="mt-6 max-w-2xl text-base leading-7 text-white/80 sm:text-lg sm:leading-8">
            One platform for opportunities, mentorship, practical learning and
            events. Discover your next step, learn from experienced people and
            connect with companies and universities that are looking for you.
          </p>

          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            <ButtonLink to="/opportunities" size="lg">
              Explore opportunities
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </ButtonLink>
            <ButtonLink to="/mentors" size="lg" variant="inverse">
              Find a mentor
            </ButtonLink>
            <ButtonLink
              to="/register"
              size="lg"
              variant="ghost"
              className="text-white hover:bg-white/10 hover:text-white"
            >
              Join Upliftra
            </ButtonLink>
          </div>

          <ul className="mt-10 flex flex-wrap gap-x-5 gap-y-2 text-sm font-medium text-white/70">
            {audiences.map((item) => (
              <li key={item} className="flex items-center gap-2">
                <span className="h-1 w-1 rounded-full bg-brand-500" aria-hidden="true" />
                {item}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  )
}

export default HeroSection
