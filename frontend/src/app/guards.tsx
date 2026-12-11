import { Navigate, Outlet, useLocation, useSearchParams } from 'react-router-dom'

import Alert from '../components/feedback/Alert'
import RouteLoading from '../components/feedback/RouteLoading'
import Button from '../components/ui/Button'
import { guardAnonymousOnly, guardProtected } from '../lib/auth/guards.ts'
import { NEXT_PARAMETER } from '../lib/auth/redirect.ts'
import { useAuth } from '../lib/auth'

/**
 * Layout routes that gate their children on the authentication state.
 * Both wait while the first `GET /me` is in flight so neither a protected
 * page nor a sign-in form is painted for the wrong person.
 */

/** Children render only for a confirmed session; anyone else goes to sign-in and comes back afterwards. */
export function RequireAuth() {
  const { status, refresh } = useAuth()
  const location = useLocation()
  const decision = guardProtected(status, `${location.pathname}${location.search}`)

  switch (decision.kind) {
    case 'wait':
      return <RouteLoading />
    case 'render':
      return <Outlet />
    case 'redirect':
      return <Navigate to={decision.to} replace />
    case 'unavailable':
      return <SessionUnavailable onRetry={() => void refresh()} />
  }
}

/** Sign-in and registration pages: a signed-in person is sent on instead. */
export function RedirectIfAuthenticated() {
  const { status } = useAuth()
  const [searchParams] = useSearchParams()
  const decision = guardAnonymousOnly(status, searchParams.get(NEXT_PARAMETER))

  switch (decision.kind) {
    case 'wait':
      return <RouteLoading compact />
    case 'redirect':
      return <Navigate to={decision.to} replace />
    case 'render':
    case 'unavailable':
      return <Outlet />
  }
}

function SessionUnavailable({ onRetry }: { onRetry: () => void }) {
  return (
    <section className="container-page section-y" aria-labelledby="session-unavailable-heading">
      <div className="mx-auto max-w-2xl">
        <p className="text-eyebrow text-brand-600">Portal</p>
        <h1 id="session-unavailable-heading" className="mt-3 text-title text-navy-900">
          Your session could not be checked.
        </h1>
        <p className="mt-4 text-body text-muted">
          The server could not be reached, so it is not known whether you are
          signed in. Nothing has been changed. Try again once your connection
          is back.
        </p>
        <Alert variant="warning" className="mt-6">
          You were not signed out. The page will load as soon as the server answers.
        </Alert>
        <div className="mt-8 flex flex-wrap gap-3">
          <Button type="button" onClick={onRetry}>
            Try again
          </Button>
        </div>
      </div>
    </section>
  )
}
