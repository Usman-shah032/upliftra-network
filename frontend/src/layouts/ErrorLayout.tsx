import Navbar from '../components/layout/Navbar'
import Footer from '../components/layout/Footer'
import NotFoundPage from '../pages/public/NotFoundPage'

/**
 * Rendered by React Router when a public route throws or does not exist.
 * Keeps the normal site chrome around the error message.
 */
function ErrorLayout() {
  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      <Navbar />
      <main id="main-content" className="flex-1">
        <NotFoundPage />
      </main>
      <Footer />
    </div>
  )
}

export default ErrorLayout
