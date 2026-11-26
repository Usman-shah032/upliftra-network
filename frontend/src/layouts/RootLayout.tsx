import { Outlet } from 'react-router-dom'

import ScrollToTop from '../components/layout/ScrollToTop'

function RootLayout() {
  return (
    <>
      <ScrollToTop />
      <Outlet />
    </>
  )
}

export default RootLayout
