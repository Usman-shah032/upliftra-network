import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Pause, Play } from 'lucide-react'
import { Link } from 'react-router-dom'

import ButtonLink from '../ui/ButtonLink'
import { site } from '../../config/site'
import { useMediaQuery } from '../../hooks/useMediaQuery'

const audiences = [
  'students',
  'graduates',
  'professionals',
  'mentors',
  'companies',
  'universities',
]

/**
 * The looping background video is only worth its 650 kB on wide screens
 * where it is actually visible behind the text, and never for visitors who
 * asked for reduced motion. Below this the hero is the poster alone.
 */
const VIDEO_MEDIA_QUERY = '(min-width: 1024px) and (prefers-reduced-motion: no-preference)'

/**
 * Remembered for the rest of the session so that leaving the homepage and
 * coming back does not restart motion a visitor explicitly stopped.
 */
let pausedByVisitor = false

function HeroSection() {
  const audienceLine = `${audiences.slice(0, -1).join(', ')} and ${audiences[audiences.length - 1]}`

  const eligible = useMediaQuery(VIDEO_MEDIA_QUERY)
  // The <video> element (and with it the only request for the MP4) exists
  // only once the page has finished its critical loading on an eligible
  // screen. It is kept afterwards so a viewport change does not download
  // the file twice; it is simply paused and hidden while ineligible.
  const [attached, setAttached] = useState(false)
  const [paused, setPaused] = useState(pausedByVisitor)
  const [playing, setPlaying] = useState(false)
  const [failed, setFailed] = useState(false)
  const videoRef = useRef<HTMLVideoElement>(null)

  // Attach the source after the window load event. The homepage module is
  // itself loaded lazily, so the event may already have fired; in that
  // case attach on the next task instead of waiting for an event that will
  // never come.
  useEffect(() => {
    if (!eligible || attached || failed) {
      return
    }
    let cancelled = false
    const attach = () => {
      if (!cancelled) {
        setAttached(true)
      }
    }
    if (document.readyState === 'complete') {
      const timer = window.setTimeout(attach, 0)
      return () => {
        cancelled = true
        window.clearTimeout(timer)
      }
    }
    window.addEventListener('load', attach, { once: true })
    return () => {
      cancelled = true
      window.removeEventListener('load', attach)
    }
  }, [eligible, attached, failed])

  const active = eligible && attached && !paused && !failed

  // Keep the element's playback in step with `active`. Autoplay is only
  // attempted muted and inline; if the browser still refuses, the poster
  // stays and the control offers to start playback on request.
  useEffect(() => {
    const video = videoRef.current
    if (!video) {
      return
    }
    if (!active) {
      video.pause()
      return
    }
    let cancelled = false
    const attempt = video.play()
    if (attempt) {
      attempt.catch((error: unknown) => {
        // Only an autoplay refusal should switch the control to "Play".
        // An AbortError (play interrupted by pause(), a source change or
        // unmount) is a normal part of the lifecycle, not a refusal.
        const name = error instanceof DOMException ? error.name : ''
        if (!cancelled && name === 'NotAllowedError') {
          setPaused(true)
        }
      })
    }
    return () => {
      cancelled = true
    }
  }, [active])

  function togglePlayback() {
    const next = !paused
    pausedByVisitor = next
    setPaused(next)
  }

  const showVideo = attached && !failed
  const showControl = showVideo && eligible

  return (
    <section
      className="relative isolate overflow-hidden bg-navy-900 text-white"
      aria-labelledby="hero-heading"
    >
      {/* Background layers, back to front: solid navy (section background),
          a still frame of the video, then the looping video itself on
          eligible screens. The still frame is also the video poster, so the
          first paint shows it before any video data arrives, and it stays
          visible when playback is deferred, paused, unavailable or refused. */}
      <img
        src="/hero-poster.webp"
        alt=""
        aria-hidden="true"
        width={1366}
        height={768}
        decoding="async"
        fetchPriority="high"
        className="absolute inset-0 -z-30 h-full w-full object-cover"
      />
      {showVideo && (
        <video
          ref={videoRef}
          className={[
            'absolute inset-0 -z-20 h-full w-full object-cover',
            'transition-opacity duration-500 motion-reduce:transition-none',
            // Hidden until the first frame is actually playing, so the
            // poster never gives way to a blank or black frame.
            playing ? 'opacity-100' : 'opacity-0',
            eligible ? '' : 'hidden',
          ].join(' ')}
          loop
          muted
          playsInline
          preload="auto"
          poster="/hero-poster.webp"
          disablePictureInPicture
          aria-hidden="true"
          onPlaying={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onError={() => setFailed(true)}
        >
          <source src="/hero-background.mp4" type="video/mp4" />
        </video>
      )}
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
            One platform for career pathways, practical learning and events,
            with mentorship and recruiter connections planned. Discover your
            next step, learn from experienced speakers and build a profile
            ready for the companies and universities joining the ecosystem.
          </p>

          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
            <ButtonLink to="/opportunities" size="lg">
              Explore opportunities
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </ButtonLink>
            <ButtonLink to="/mentors" size="lg" variant="inverse">
              Explore mentorship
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

      {/* WCAG 2.2.2: moving content that starts automatically and lasts
          longer than five seconds needs a way to pause it. Shown only while
          the video is in use; hidden on poster-only screens. */}
      {showControl && (
        <button
          type="button"
          onClick={togglePlayback}
          aria-label={playing ? 'Pause background video' : 'Play background video'}
          className="absolute bottom-4 right-4 z-10 inline-flex h-11 w-11 items-center justify-center rounded-full border border-white/20 bg-navy-900/60 text-white transition-colors duration-150 hover:bg-navy-900/85 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white/40 sm:bottom-6 sm:right-6"
        >
          {playing ? (
            <Pause className="h-5 w-5" aria-hidden="true" />
          ) : (
            <Play className="h-5 w-5" aria-hidden="true" />
          )}
        </button>
      )}
    </section>
  )
}

export default HeroSection
