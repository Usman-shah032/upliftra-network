import { useRouteError } from 'react-router-dom'

import ButtonLink from '../../components/ui/ButtonLink'
import { usePageMeta } from '../../hooks/usePageMeta'

/**
 * Shown for unknown routes and for unexpected render errors inside the
 * public layout. Replaces React Router's developer error screen and never
 * exposes error details.
 */
function NotFoundPage() {
  const error = useRouteError() as { status?: number } | undefined
  const isNotFound = !error || error.status === 404

  usePageMeta(isNotFound ? 'Page not found' : 'Something went wrong')

  return (
    <section
      className="container-page flex min-h-[60vh] flex-col items-center justify-center section-y text-center"
      aria-labelledby="error-heading"
    >
      <p className="text-eyebrow text-brand-600">
        {isNotFound ? 'Error 404' : 'Unexpected error'}
      </p>
      <h1 id="error-heading" className="mt-3 max-w-2xl text-title text-navy-900">
        {isNotFound ? 'We could not find that page.' : 'Something went wrong on our side.'}
      </h1>
      <p className="mt-4 max-w-md text-body text-muted">
        {isNotFound
          ? 'The link may be out of date, or the page has not been published yet.'
          : 'Please try again. If the problem continues, let the Upliftra team know.'}
      </p>

      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <ButtonLink to="/">Back to home</ButtonLink>
        <ButtonLink to="/opportunities" variant="outline">
          Explore opportunities
        </ButtonLink>
        <ButtonLink to="/contact" variant="ghost">
          Contact the team
        </ButtonLink>
      </div>
    </section>
  )
}

export default NotFoundPage
