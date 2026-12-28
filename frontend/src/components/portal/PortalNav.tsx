import { NavLink } from 'react-router-dom'

import { useAuth } from '../../lib/auth'
import { portalNavFor } from '../../lib/portal/navigation.ts'

const linkClass = ({ isActive }: { isActive: boolean }) =>
  [
    'inline-flex h-10 shrink-0 items-center rounded-control px-3.5 text-sm font-semibold transition-colors duration-150',
    'focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30',
    isActive ? 'bg-brand-50 text-brand-700' : 'text-muted hover:bg-canvas hover:text-ink',
  ].join(' ')

/** The portal's section navigation, under the site header on every portal page; scrolls sideways on narrow screens. */
function PortalNav() {
  const { authorization } = useAuth()
  const items = portalNavFor(authorization)
  return (
    <nav aria-label="Portal" className="border-b border-line bg-surface">
      <div className="container-page">
        <ul className="-mx-1 flex gap-1 overflow-x-auto py-2">
          {items.map((item) => (
            <li key={item.to}>
              <NavLink to={item.to} end={item.end} className={linkClass}>
                {item.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </div>
    </nav>
  )
}

export default PortalNav
