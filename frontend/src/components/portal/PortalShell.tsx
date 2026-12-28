import { Outlet } from 'react-router-dom'

import PortalNav from './PortalNav'

/** Every portal page under the auth, legal and profile guards: the portal navigation, then the page. */
function PortalShell() {
  return (
    <>
      <PortalNav />
      <Outlet />
    </>
  )
}

export default PortalShell
