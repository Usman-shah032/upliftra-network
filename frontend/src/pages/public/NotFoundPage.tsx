import { useRouteError } from 'react-router-dom'

import ButtonLink from '../../components/ui/ButtonLink'
import { usePageMeta } from '../../hooks/usePageMeta'

/**
 * Shown for unknown routes and for unexpected render errors inside the
 * public layout. Replaces React Router's developer error screen.
 */
function NotFoundPage() {
  const error = useRouteError() as { status?: number } | undefined
  const isNotFound = !error || error.status === 404

  usePageMeta(isNotFound ? 'Page not found' : 'Something went wrong')

  return (
    <div className="mx-auto flex min-h-[70vh] max-w-2xl flex-col items-center justify-center px-4 py-20 text-center sm:px-6">
      <p className="text-sm font-semibold uppercase tracking-[0.18em] text-brand-600">
        {isNotFound ? 'Error 404' : 'Unexpected error'}
      </p>
      <h1 className="mt-3 text-3xl font-bold tracking-tight text-navy-900 sm:text-4xl">
        {isNotFound
          ? 'We could not find that page.'
          : 'Something went wrong on our side.'}
      </h1>
      <p className="mt-4 max-w-md text-base leading-7 text-muted">
        {isNotFound
          ? 'The link may be out of date, or the page has not been published yet.'
          : 'Please try again. If the problem continues, let the Upliftra team know.'}
      </p>

      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <ButtonLink to="/">Back to home</ButtonLink>
        <ButtonLink to="/opportunities" variant="outline">
          Explore opportunities
        </ButtonLink>
      </div>
    </div>
  )
}

export default NotFoundPage
