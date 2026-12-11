import { Outlet } from 'react-router-dom'

import Navbar from '../components/layout/Navbar'
import Footer from '../components/layout/Footer'
import RouteLoading, { RoutePending } from '../components/feedback/RouteLoading'
import { useRoutePending } from '../hooks/useRoutePending'

/**
 * Wraps the signed-in portal in the public site chrome. The `RequireAuth`
 * route inside it (app/guards.tsx) keeps the page itself from rendering
 * until the session is confirmed; the chrome, including the navbar's
 * account area, is shared with the public pages.
 */
type PortalLayoutProps = {
  /** Render the loading state instead of the page (initial lazy load). */
  pending?: boolean
}

function PortalLayout({ pending = false }: PortalLayoutProps) {
  const navigating = useRoutePending()

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      <Navbar />
      <RoutePending active={navigating && !pending} />

      <main id="main-content" className="flex-1">
        {pending ? <RouteLoading /> : <Outlet />}
      </main>

      <Footer />
    </div>
  )
}

/** Hydrate fallback: the same shell while the first route module loads. */
export function PortalLayoutFallback() {
  return <PortalLayout pending />
}

export default PortalLayout
