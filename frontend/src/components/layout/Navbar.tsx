import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { Menu, X } from 'lucide-react'

import logo from '../../assets/upliftra-logo.png'
import { primaryNav, site } from '../../config/site'
import ButtonLink from '../ui/ButtonLink'

function Navbar() {
  const [open, setOpen] = useState(false)
  const toggleRef = useRef<HTMLButtonElement>(null)
  const location = useLocation()

  // Close the mobile menu whenever the route changes. Tracked during render
  // (React-recommended) rather than in an effect.
  const [lastPath, setLastPath] = useState(location.pathname)
  if (location.pathname !== lastPath) {
    setLastPath(location.pathname)
    setOpen(false)
  }

  // Close on Escape and return focus to the toggle, so keyboard users are
  // not left on a link inside the now-inert panel.
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        toggleRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  const desktopLinkClass = ({ isActive }: { isActive: boolean }) =>
    [
      'inline-flex h-10 items-center rounded-control px-3.5 text-sm font-semibold',
      'transition-colors duration-150',
      'focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30',
      isActive ? 'bg-brand-50 text-brand-700' : 'text-muted hover:bg-canvas hover:text-ink',
    ].join(' ')

  const mobileLinkClass = ({ isActive }: { isActive: boolean }) =>
    [
      'flex h-12 items-center rounded-control px-4 text-base font-semibold',
      'transition-colors duration-150',
      'focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30',
      isActive ? 'bg-brand-50 text-brand-700' : 'text-ink hover:bg-canvas',
    ].join(' ')

  return (
    <header className="sticky top-0 z-50 w-full border-b border-line bg-surface">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-[60] focus:rounded-control focus:bg-surface focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-brand-700 focus:ring-4 focus:ring-focus/30"
      >
        Skip to content
      </a>

      <div className="container-page flex h-16 items-center justify-between gap-4 lg:h-[72px]">
        <Link
          to="/"
          aria-label={`${site.name} home`}
          className="flex shrink-0 items-center rounded-control focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30"
        >
          <img
            src={logo}
            alt={site.name}
            width={263}
            height={144}
            className="h-10 w-auto object-contain sm:h-11"
          />
        </Link>

        {/* Desktop navigation */}
        <nav aria-label="Primary" className="hidden items-center gap-1 lg:flex">
          {primaryNav.map((item) => (
            <NavLink
              key={item.path}
              to={item.path}
              end={item.path === '/'}
              className={desktopLinkClass}
            >
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="hidden items-center gap-2 lg:flex">
          <ButtonLink to="/login" variant="ghost" size="sm">
            Sign in
          </ButtonLink>
          <ButtonLink to="/register" size="sm">
            Join Upliftra
          </ButtonLink>
        </div>

        {/* Mobile toggle */}
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          ref={toggleRef}
          aria-controls="mobile-navigation"
          aria-label={open ? 'Close menu' : 'Open menu'}
          className="inline-flex h-11 w-11 items-center justify-center rounded-control border border-control-border bg-surface text-ink transition-colors duration-150 hover:border-brand-600 hover:text-brand-600 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30 lg:hidden"
        >
          {open ? <X className="h-5 w-5" aria-hidden="true" /> : <Menu className="h-5 w-5" aria-hidden="true" />}
        </button>
      </div>

      {/* Mobile navigation panel. Overlays the page instead of pushing it
          down, animates its height and opacity, and is inert while closed
          so its links never receive keyboard focus. */}
      <div
        id="mobile-navigation"
        inert={!open}
        className={[
          'absolute inset-x-0 top-full grid border-b border-line bg-surface shadow-float lg:hidden',
          'transition-[grid-template-rows,opacity] duration-200',
          open ? 'grid-rows-[1fr] opacity-100' : 'pointer-events-none grid-rows-[0fr] opacity-0',
        ].join(' ')}
      >
        <div className="overflow-hidden">
          <nav aria-label="Mobile" className="container-page py-4">
            <ul className="flex flex-col gap-1">
              {primaryNav.map((item) => (
                <li key={item.path}>
                  <NavLink to={item.path} end={item.path === '/'} className={mobileLinkClass}>
                    {item.label}
                  </NavLink>
                </li>
              ))}
            </ul>

            <div className="mt-4 grid grid-cols-2 gap-3 border-t border-line pt-4">
              <ButtonLink to="/login" variant="outline">
                Sign in
              </ButtonLink>
              <ButtonLink to="/register">Join Upliftra</ButtonLink>
            </div>
          </nav>
        </div>
      </div>
    </header>
  )
}

export default Navbar
