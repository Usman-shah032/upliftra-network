import { Outlet } from 'react-router-dom'

import Navbar from '../components/layout/Navbar'
import Footer from '../components/layout/Footer'

/**
 * Wraps the portal placeholder in the public site chrome so visitors who
 * land here can navigate back. Replaced by the authenticated shell once
 * accounts exist.
 */
function PortalLayout() {
  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      <Navbar />

      <main id="main-content" className="flex-1">
        <Outlet />
      </main>

      <Footer />
    </div>
  )
}

export default PortalLayout
