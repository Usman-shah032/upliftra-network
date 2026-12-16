import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { LogOut, Menu, X } from 'lucide-react'

import logo from '../../assets/upliftra-logo.png'
import { primaryNav, site } from '../../config/site'
import { describeAuthError, useAuth } from '../../lib/auth'
import { profilePictureUrl } from '../../lib/profile/picture.ts'
import Avatar from '../ui/Avatar'
import Button from '../ui/Button'
import ButtonLink from '../ui/ButtonLink'

function Navbar() {
  const [open, setOpen] = useState(false)
  const toggleRef = useRef<HTMLButtonElement>(null)
  const location = useLocation()
  const navigate = useNavigate()
  const { status, account, logout } = useAuth()
  const [signingOut, setSigningOut] = useState(false)
  const [signOutError, setSignOutError] = useState<string>()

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

  // The portal is the only protected area today; its guard redirects to
  // sign-in on its own once the session is gone.
  const onProtectedRoute = location.pathname === '/portal' || location.pathname.startsWith('/portal/')

  async function handleSignOut() {
    if (signingOut) return
    setSigningOut(true)
    setSignOutError(undefined)
    try {
      await logout()
      // From a protected page the guard has already replaced the entry with
      // sign-in; replacing again keeps a single sign-in entry in history.
      navigate('/login', { replace: onProtectedRoute, state: { notice: 'signed-out' } })
    } catch (error) {
      // The local state is already cleared; the backend may still hold the
      // session, so say so rather than pretend.
      setSignOutError(describeAuthError(error))
    } finally {
      setSigningOut(false)
    }
  }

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

  // While the session is still being checked the account area stays empty
  // and keeps its width, so the header neither flashes "Sign in" at a
  // signed-in person nor shifts when the answer arrives. When the check
  // failed, public pages still offer sign-in (it may well work), but the
  // portal's own "your session could not be checked" page is not
  // contradicted by a "Sign in" button next to it.
  const signedIn = status === 'authenticated' && account !== null
  const showAnonymousLinks = status === 'anonymous' || (status === 'unavailable' && !onProtectedRoute)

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

        <div className="hidden min-h-10 items-center gap-2 lg:flex">
          {signedIn ? (
            <>
              <NavLink
                to="/portal"
                className={desktopLinkClass}
                aria-label={`Portal, signed in as ${account.displayName}`}
              >
                <Avatar src={profilePictureUrl(account.picture)} name={account.displayName} size="xs" className="mr-2" />
                <span className="max-w-40 truncate">{account.displayName}</span>
              </NavLink>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => void handleSignOut()}
                loading={signingOut}
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                Sign out
              </Button>
            </>
          ) : !showAnonymousLinks ? null : (
            <>
              <ButtonLink to="/login" variant="ghost" size="sm">
                Sign in
              </ButtonLink>
              <ButtonLink to="/register" size="sm">
                Join Upliftra
              </ButtonLink>
            </>
          )}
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

      {signOutError && (
        <div role="alert" className="border-t border-danger-600/20 bg-danger-50 px-4 py-2 text-center text-supporting text-danger-700">
          {signOutError}
        </div>
      )}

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
              {signedIn && (
                <li>
                  <NavLink to="/portal" className={mobileLinkClass}>
                    Portal
                  </NavLink>
                </li>
              )}
            </ul>

            {signedIn ? (
              <div className="mt-4 border-t border-line pt-4">
                <div className="flex items-center gap-3 px-1">
                  <Avatar src={profilePictureUrl(account.picture)} name={account.displayName} size="sm" />
                  <div className="min-w-0">
                    <p className="truncate text-label text-ink">{account.displayName}</p>
                    <p className="truncate text-caption text-muted">{account.email}</p>
                  </div>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  className="mt-4 w-full"
                  onClick={() => void handleSignOut()}
                  loading={signingOut}
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  Sign out
                </Button>
              </div>
            ) : !showAnonymousLinks ? null : (
              <div className="mt-4 grid grid-cols-2 gap-3 border-t border-line pt-4">
                <ButtonLink to="/login" variant="outline">
                  Sign in
                </ButtonLink>
                <ButtonLink to="/register">Join Upliftra</ButtonLink>
              </div>
            )}
          </nav>
        </div>
      </div>
    </header>
  )
}

export default Navbar
