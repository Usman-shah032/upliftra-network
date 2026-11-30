import { isRouteErrorResponse, useRouteError } from 'react-router-dom'

import Navbar from '../components/layout/Navbar'
import Footer from '../components/layout/Footer'
import Button from '../components/ui/Button'
import { buttonClassName } from '../components/ui/buttonStyles'
import { usePageMeta } from '../hooks/usePageMeta'
import NotFoundPage from '../pages/public/NotFoundPage'

/**
 * True when a lazily loaded route module could not be fetched: a dropped
 * connection, or a deployment that replaced the hashed chunk files while
 * this tab was open. Browsers report this as a TypeError with one of a few
 * known messages; anything else is treated as an ordinary error.
 */
function isModuleLoadError(error: unknown): boolean {
  if (!(error instanceof TypeError)) {
    return false
  }
  return /dynamically imported module|Importing a module script failed|Failed to fetch|Load failed|error loading dynamically imported module/i.test(
    error.message,
  )
}

/**
 * Shown when the page's code could not be downloaded. A reload fetches the
 * current files; it only happens when the visitor asks for it, so a
 * persistent outage never turns into a reload loop.
 */
function ModuleLoadErrorPage() {
  usePageMeta('Page could not be loaded')

  return (
    <section
      className="container-page flex min-h-[60vh] flex-col items-center justify-center section-y text-center"
      aria-labelledby="error-heading"
    >
      <p className="text-eyebrow text-brand-600">Connection problem</p>
      <h1 id="error-heading" className="mt-3 max-w-2xl text-title text-navy-900">
        This page could not be loaded.
      </h1>
      <p className="mt-4 max-w-md text-body text-muted">
        Part of the site did not download, usually because the connection
        dropped or the site was updated while this tab was open. Reloading
        fetches the latest version.
      </p>

      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Button type="button" onClick={() => window.location.reload()}>
          Reload the page
        </Button>
        {/* A full document load, so recovery does not depend on another
            chunk download succeeding. */}
        <a href="/" className={buttonClassName('outline', 'md')}>
          Back to home
        </a>
      </div>
    </section>
  )
}

/**
 * Rendered by React Router when a route throws, does not exist, or its
 * module fails to load. Keeps the normal site chrome around the message and
 * never exposes error details.
 */
function ErrorLayout() {
  const error = useRouteError()
  const moduleLoadFailed = !isRouteErrorResponse(error) && isModuleLoadError(error)

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      <Navbar />
      <main id="main-content" className="flex-1">
        {moduleLoadFailed ? <ModuleLoadErrorPage /> : <NotFoundPage />}
      </main>
      <Footer />
    </div>
  )
}

export default ErrorLayout
