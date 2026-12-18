import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Navigate, Outlet, useLocation, useSearchParams } from 'react-router-dom'

import Alert from '../components/feedback/Alert'
import RouteLoading from '../components/feedback/RouteLoading'
import Badge from '../components/ui/Badge'
import Button from '../components/ui/Button'
import ButtonLink from '../components/ui/ButtonLink'
import { CAPABILITY_ROLES, guardAnonymousOnly, guardCapability, guardLegalCompliance, guardProtected, type MemberCapability } from '../lib/auth/guards.ts'
import { NEXT_PARAMETER } from '../lib/auth/redirect.ts'
import { useAuth, type RoleRequest } from '../lib/auth'
import { ProfileProvider } from '../lib/profile'
import { formatDate } from '../lib/profile/display.ts'

/**
 * Layout routes that gate their children on the authentication state.
 * All of them wait while the first `GET /me` is in flight so neither a
 * protected page nor a sign-in form is painted for the wrong person.
 */

/** Children render only for a confirmed session; anyone else goes to sign-in and comes back afterwards. */
export function RequireAuth() {
  const { status, authorization, refresh } = useAuth()
  const location = useLocation()
  const decision = guardProtected(status, `${location.pathname}${location.search}`)

  // Right after a login the answer carried no authorization; one GET /me
  // fetches it for the whole portal. Once per session, so a failed refresh
  // never loops; the capability guards offer their own retry.
  const fetchedAuthorization = useRef(false)
  const needsAuthorization = status === 'authenticated' && authorization === null
  useEffect(() => {
    if (!needsAuthorization || fetchedAuthorization.current) return
    fetchedAuthorization.current = true
    void refresh()
  }, [needsAuthorization, refresh])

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

/**
 * Member pages: a signed-in person whose explicit acceptance of the current
 * legal documents is missing or outdated is sent to the acceptance page
 * first and comes back afterwards. While the standing is unknown (the
 * answer carried none, or a protected request just answered
 * `LEGAL_ACCEPTANCE_REQUIRED`) one `GET /me` fetches it before deciding;
 * when that settles without an answer the retry state is shown, never the
 * page. The backend enforces the same requirement on every request, so this
 * is navigation, not authorization.
 */
export function RequireLegalCompliance() {
  const { status, legal, refresh } = useAuth()
  const location = useLocation()
  const decision = guardLegalCompliance(status, legal, `${location.pathname}${location.search}`)
  const needsRefresh = decision.kind === 'refresh'
  const [attempt, setAttempt] = useState(0)
  const [settled, setSettled] = useState(false)

  useEffect(() => {
    if (!needsRefresh) return
    let active = true
    void refresh().finally(() => {
      if (active) setSettled(true)
    })
    return () => {
      active = false
    }
  }, [needsRefresh, attempt, refresh])

  switch (decision.kind) {
    case 'wait':
      return <RouteLoading />
    case 'refresh':
      return settled ? (
        <SessionUnavailable
          onRetry={() => {
            setSettled(false)
            setAttempt((count) => count + 1)
          }}
        />
      ) : (
        <RouteLoading />
      )
    case 'render':
      return <Outlet />
    case 'redirect':
      return <Navigate to={decision.to} replace />
    case 'unavailable':
      return <SessionUnavailable onRetry={() => void refresh()} />
  }
}

/** The signed-in portal: every page under it shares one profile state for the current account. */
export function PortalProfile() {
  return (
    <ProfileProvider>
      <Outlet />
    </ProfileProvider>
  )
}

type RequireCapabilityProps = {
  capability: MemberCapability
  /** What the gated area is called in the explanation, for example "the mentor portal". */
  areaLabel: string
}

/**
 * Capability-gated pages. The decision uses the backend's own
 * `authorization` from `GET /me`: while it is unknown (right after a
 * login) the session is refreshed first; without the capability the
 * person sees the actual status of their role request, never the page.
 * The backend checks the role tables again on every protected request,
 * so this guard is navigation, not authorization.
 */
export function RequireCapability({ capability, areaLabel }: RequireCapabilityProps) {
  const { status, authorization, refresh } = useAuth()
  const location = useLocation()
  const decision = guardCapability(status, authorization, capability, `${location.pathname}${location.search}`)
  const needsRefresh = decision.kind === 'refresh'
  // One GET /me per attempt. When it settles and the authorization is still
  // unknown, the session check failed: the retry state is shown instead of
  // an endless loading indicator, and "Try again" starts the next attempt.
  const [attempt, setAttempt] = useState(0)
  const [settled, setSettled] = useState(false)

  useEffect(() => {
    if (!needsRefresh) return
    let active = true
    void refresh().finally(() => {
      if (active) setSettled(true)
    })
    return () => {
      active = false
    }
  }, [needsRefresh, attempt, refresh])

  switch (decision.kind) {
    case 'wait':
      return <RouteLoading />
    case 'refresh':
      return settled ? (
        <SessionUnavailable
          onRetry={() => {
            setSettled(false)
            setAttempt((count) => count + 1)
          }}
        />
      ) : (
        <RouteLoading />
      )
    case 'render':
      return <Outlet />
    case 'redirect':
      return <Navigate to={decision.to} replace />
    case 'unavailable':
      return <SessionUnavailable onRetry={() => void refresh()} />
    case 'forbidden':
      return <RoleRequestStatus capability={capability} areaLabel={areaLabel} request={decision.request} />
  }
}

const ROLE_LABELS: Record<MemberCapability, string> = {
  'mentor:access': 'Mentor',
  'recruiter:access': 'Recruiter / Company',
}

const STATUS_BADGES: Record<RoleRequest['status'], { label: string; variant: 'warning' | 'success' | 'danger' | 'default' }> = {
  pending: { label: 'Pending review', variant: 'warning' },
  approved: { label: 'Approved', variant: 'success' },
  suspended: { label: 'Suspended', variant: 'danger' },
  revoked: { label: 'Revoked', variant: 'danger' },
}

function statusExplanation(request: RoleRequest | null, roleLabel: string, areaLabel: string): ReactNode {
  if (request === null) {
    return (
      <>
        Your account has not requested {roleLabel.toLowerCase()} access. Access to {areaLabel} is confirmed by Upliftra Network
        separately and is never granted by the role chosen at registration. If you would like to take part as a{' '}
        {roleLabel.toLowerCase()}, contact the Upliftra team.
      </>
    )
  }
  switch (request.status) {
    case 'pending':
      return (
        <>
          Your {roleLabel.toLowerCase()} request is waiting for review by Upliftra Network. Nothing more is needed from you right
          now; {areaLabel} opens as soon as it is approved. Meanwhile, completing your profile helps the review.
        </>
      )
    case 'approved':
      // The request is approved but the capability is absent: the account
      // may be inactive, or the answer is older than a change. A refresh
      // is the honest next step.
      return <>Your {roleLabel.toLowerCase()} request is recorded as approved, but this session does not yet carry the access. Refresh to check again.</>
    case 'suspended':
      return <>Your {roleLabel.toLowerCase()} access is currently suspended, so {areaLabel} is not available. Contact Upliftra Network if you think this is a mistake.</>
    case 'revoked':
      return <>Your {roleLabel.toLowerCase()} access has been revoked, so {areaLabel} is not available. Contact Upliftra Network if you think this is a mistake.</>
  }
}

function RoleRequestStatus({ capability, areaLabel, request }: RequireCapabilityProps & { request: RoleRequest | null }) {
  const { refresh } = useAuth()
  const roleLabel = ROLE_LABELS[capability]
  const badge = request === null ? null : STATUS_BADGES[request.status]
  const requested = request === null ? '' : formatDate(request.requestedAt)
  const decided = request?.decidedAt ? formatDate(request.decidedAt) : ''

  return (
    <section className="container-page section-y" aria-labelledby="role-status-heading">
      <div className="mx-auto max-w-2xl">
        <p className="text-eyebrow text-brand-600">{roleLabel} access</p>
        <h1 id="role-status-heading" className="mt-3 text-title text-navy-900">
          {request === null ? `${roleLabel} access has not been requested.` : `Your ${roleLabel.toLowerCase()} request`}
        </h1>
        {badge && (
          <div className="mt-4">
            <Badge variant={badge.variant}>{badge.label}</Badge>
          </div>
        )}
        <p className="mt-4 text-body text-muted">{statusExplanation(request, roleLabel, areaLabel)}</p>

        {request !== null && (
          <dl className="mt-6 grid gap-4 rounded-card border border-line bg-surface p-5 text-supporting sm:grid-cols-2">
            <div>
              <dt className="text-label text-ink">Role requested</dt>
              <dd className="mt-1 text-muted">{CAPABILITY_ROLES[capability] === 'mentor' ? 'Mentor' : 'Recruiter / Company'}</dd>
            </div>
            {requested && (
              <div>
                <dt className="text-label text-ink">Requested on</dt>
                <dd className="mt-1 text-muted">{requested}</dd>
              </div>
            )}
            {decided && (
              <div>
                <dt className="text-label text-ink">Decided on</dt>
                <dd className="mt-1 text-muted">{decided}</dd>
              </div>
            )}
          </dl>
        )}

        <Alert variant="info" className="mt-6">
          Access is granted by Upliftra Network on the server. The role chosen at registration records your intent only.
        </Alert>

        <div className="mt-8 flex flex-wrap gap-3">
          <ButtonLink to="/portal">Back to your portal</ButtonLink>
          <ButtonLink to="/portal/profile" variant="outline">
            Complete your profile
          </ButtonLink>
          <Button type="button" variant="ghost" onClick={() => void refresh()}>
            Check again
          </Button>
        </div>
      </div>
    </section>
  )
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
