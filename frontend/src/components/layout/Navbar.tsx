import { useEffect, useState } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { Menu, X } from 'lucide-react'

import logo from '../../assets/upliftra-logo.png'
import { primaryNav, site } from '../../config/site'
import ButtonLink from '../ui/ButtonLink'

function Navbar() {
  const [open, setOpen] = useState(false)
  const location = useLocation()

  // Close the mobile menu whenever the route changes. Tracked during render
  // (React-recommended) rather than in an effect.
  const [lastPath, setLastPath] = useState(location.pathname)
  if (location.pathname !== lastPath) {
    setLastPath(location.pathname)
    setOpen(false)
  }

  // Close on Escape.
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  const linkClass = ({ isActive }: { isActive: boolean }) =>
    [
      'inline-flex h-11 items-center rounded-xl px-4 text-sm font-semibold transition-colors',
      'focus:outline-none focus-visible:ring-4 focus-visible:ring-brand-600/15',
      isActive
        ? 'bg-brand-50 text-brand-600'
        : 'text-muted hover:bg-canvas hover:text-brand-600',
    ].join(' ')

  return (
    <header className="sticky top-0 z-50 w-full border-b border-line bg-white/95 shadow-[0_2px_18px_rgba(23,32,51,0.06)] backdrop-blur-md">
      <div className="mx-auto flex h-[72px] max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <Link
          to="/"
          aria-label={`${site.name} home`}
          className="flex shrink-0 items-center rounded-xl focus:outline-none focus-visible:ring-4 focus-visible:ring-brand-600/15"
        >
          <img
            src={logo}
            alt={site.name}
            width={438}
            height={240}
            className="h-12 w-auto object-contain sm:h-14"
          />
        </Link>

        {/* Desktop navigation */}
        <nav aria-label="Primary" className="hidden items-center gap-1 lg:flex">
          {primaryNav.map((item) => (
            <NavLink key={item.path} to={item.path} end={item.path === '/'} className={linkClass}>
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="hidden items-center gap-2 lg:flex">
          <ButtonLink to="/login" variant="ghost">
            Sign in
          </ButtonLink>
          <ButtonLink to="/register">Join Upliftra</ButtonLink>
        </div>

        {/* Mobile toggle */}
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          aria-controls="mobile-navigation"
          aria-label={open ? 'Close menu' : 'Open menu'}
          className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-line bg-white text-ink transition hover:border-brand-600 hover:text-brand-600 focus:outline-none focus-visible:ring-4 focus-visible:ring-brand-600/15 lg:hidden"
        >
          {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {/* Mobile navigation panel */}
      <div
        id="mobile-navigation"
        hidden={!open}
        className="border-t border-line bg-white lg:hidden"
      >
        <nav aria-label="Mobile" className="mx-auto max-w-7xl px-4 py-4 sm:px-6">
          <ul className="flex flex-col gap-1">
            {primaryNav.map((item) => (
              <li key={item.path}>
                <NavLink
                  to={item.path}
                  end={item.path === '/'}
                  className={({ isActive }) =>
                    [
                      'flex h-12 items-center rounded-xl px-4 text-base font-semibold',
                      isActive
                        ? 'bg-brand-50 text-brand-600'
                        : 'text-ink hover:bg-canvas hover:text-brand-600',
                    ].join(' ')
                  }
                >
                  {item.label}
                </NavLink>
              </li>
            ))}
          </ul>

          <div className="mt-4 grid grid-cols-2 gap-3 border-t border-line pt-4">
            <ButtonLink to="/login" variant="outline" size="lg">
              Sign in
            </ButtonLink>
            <ButtonLink to="/register" size="lg">
              Join Upliftra
            </ButtonLink>
          </div>
        </nav>
      </div>
    </header>
  )
}

export default Navbar
