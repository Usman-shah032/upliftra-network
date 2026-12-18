import { ArrowLeft } from 'lucide-react'
import { Link, Outlet } from 'react-router-dom'

import logo from '../assets/upliftra-logo.png'
import { site } from '../config/site'
import RouteLoading, { RoutePending } from '../components/feedback/RouteLoading'
import { useRoutePending } from '../hooks/useRoutePending'

const pillars = [
  { title: 'Learn', text: 'Practical skills, courses and sessions' },
  { title: 'Connect', text: 'Professionals, organizations and, as it opens, mentors' },
  { title: 'Grow', text: 'Opportunities that turn skills into progress' },
]

const footerLinkClass =
  'inline-flex min-h-9 items-center rounded-sm transition-colors duration-150 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30'

/**
 * Two-column shell for the authentication pages: a calm brand panel on
 * large screens and the form column everywhere. The form pages carry their
 * own logo on small screens, so this layout shows none there.
 */
type AuthLayoutProps = {
  /** Render the loading state instead of the page (initial lazy load). */
  pending?: boolean
}

function AuthLayout({ pending = false }: AuthLayoutProps) {
  const navigating = useRoutePending()

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <RoutePending active={navigating && !pending} belowHeader={false} />
      <div className="grid min-h-screen lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        {/* Brand panel */}
        <section
          aria-label={`About ${site.name}`}
          className="hidden bg-navy-900 text-white lg:flex lg:flex-col lg:justify-between"
        >
          <div className="p-10">
            <Link
              to="/"
              aria-label={`${site.name} home`}
              className="inline-flex rounded-control focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white/40"
            >
              <img
                src={logo}
                alt={site.name}
                width={263}
                height={144}
                className="h-12 w-auto object-contain"
              />
            </Link>
          </div>

          <div className="max-w-md px-10 pb-16">
            <p className="text-eyebrow text-brand-200">{site.tagline}</p>

            <p className="mt-4 text-heading text-white">
              Build your career.
              <span className="block text-brand-500">Discover your future.</span>
            </p>

            <p className="mt-4 text-body text-white/75">
              Explore career pathways, practical learning and sessions, and
              build your profile in one growing career ecosystem; mentorship
              and organization connections are planned.
            </p>

            <ul className="mt-8 divide-y divide-white/10 border-y border-white/10">
              {pillars.map((pillar) => (
                <li key={pillar.title} className="flex items-baseline gap-4 py-3">
                  <span className="w-20 shrink-0 text-label text-white">{pillar.title}</span>
                  <span className="text-supporting text-white/70">{pillar.text}</span>
                </li>
              ))}
            </ul>
          </div>

          <p className="px-10 pb-8 text-caption text-white/60">
            © {new Date().getFullYear()} {site.name}. All rights reserved.
          </p>
        </section>

        {/* Form column */}
        <section className="flex min-h-screen flex-col">
          <div className="flex items-center justify-end px-5 py-3 sm:px-8 lg:hidden">
            <Link
              to="/"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-control px-2 text-label text-muted transition-colors duration-150 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to home
            </Link>
          </div>

          <main className="flex flex-1 items-center justify-center px-5 py-8 sm:px-8 sm:py-12">
            <div className="w-full max-w-md">
              {pending ? <RouteLoading compact /> : <Outlet />}
            </div>
          </main>

          <footer className="flex flex-wrap items-center justify-center gap-x-2 px-5 py-5 text-caption text-subtle">
            <span>{site.name}</span>
            <span aria-hidden="true">•</span>
            <Link to="/terms" className={footerLinkClass}>
              Terms
            </Link>
            <span aria-hidden="true">•</span>
            <Link to="/privacy" className={footerLinkClass}>
              Privacy
            </Link>
            <span aria-hidden="true">•</span>
            <Link to="/cookies" className={footerLinkClass}>
              Cookies
            </Link>
            <span aria-hidden="true">•</span>
            <Link to="/community-guidelines" className={footerLinkClass}>
              Guidelines
            </Link>
            <span aria-hidden="true">•</span>
            <Link to="/data-rights" className={footerLinkClass}>
              Data rights
            </Link>
          </footer>
        </section>
      </div>
    </div>
  )
}

/** Hydrate fallback: the same shell while the first route module loads. */
export function AuthLayoutFallback() {
  return <AuthLayout pending />
}

export default AuthLayout
