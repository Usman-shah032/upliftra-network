import { Outlet } from 'react-router-dom'

import Navbar from '../components/layout/Navbar'
import Footer from '../components/layout/Footer'
import RouteLoading, { RoutePending } from '../components/feedback/RouteLoading'
import { useRoutePending } from '../hooks/useRoutePending'

type PublicLayoutProps = {
  /** Render the loading state instead of the page (initial lazy load). */
  pending?: boolean
}

function PublicLayout({ pending = false }: PublicLayoutProps) {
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
export function PublicLayoutFallback() {
  return <PublicLayout pending />
}

export default PublicLayout
