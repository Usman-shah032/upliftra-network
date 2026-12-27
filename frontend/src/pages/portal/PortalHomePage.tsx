import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'

import Alert from '../../components/feedback/Alert'
import EmptyState from '../../components/feedback/EmptyState'
import InfoNotice from '../../components/feedback/InfoNotice'
import CompletionCard from '../../components/profile/CompletionCard'
import ProfileStatus from '../../components/profile/ProfileStatus'
import Avatar from '../../components/ui/Avatar'
import Badge from '../../components/ui/Badge'
import Button from '../../components/ui/Button'
import ButtonLink from '../../components/ui/ButtonLink'
import { usePageMeta } from '../../hooks/usePageMeta'
import { describeAuthError, useAuth, type RoleRequest } from '../../lib/auth'
import { dashboardModel, greetingFor, improvementActions, profileCounts, type RoleStanding } from '../../lib/profile/dashboard.ts'
import { CATEGORY_LABELS, formatDate } from '../../lib/profile/display.ts'
import { profilePictureUrl } from '../../lib/profile/picture.ts'

const REQUEST_STATUS: Record<RoleRequest['status'], { label: string; variant: 'warning' | 'success' | 'danger' }> = {
  pending: { label: 'Pending review', variant: 'warning' },
  approved: { label: 'Approved', variant: 'success' },
  suspended: { label: 'Suspended', variant: 'danger' },
  revoked: { label: 'Revoked', variant: 'danger' },
}

/**
 * The signed-in dashboard. Everything shown comes from the backend's
 * account, authorization and profile answers: the greeting and category
 * from the account, the completion and counts from the profile API, the
 * role standing from the authorization. Modules that do not exist yet
 * are shown as planned, with no invented activity.
 */
function PortalHomePage() {
  const { account, session, authorization, logoutAll, refresh } = useAuth()
  const navigate = useNavigate()
  const [signingOutAll, setSigningOutAll] = useState(false)
  const [error, setError] = useState<string>()

  usePageMeta('Portal', 'Your Upliftra Network account and profile.')

  // The guard renders this page only for a confirmed session.
  if (!account || !session) return null

  const model = dashboardModel(account, authorization)
  const greeting = greetingFor(new Date().getHours())

  async function handleLogoutAll() {
    if (signingOutAll) return
    setSigningOutAll(true)
    setError(undefined)
    try {
      await logoutAll()
      navigate('/login', { replace: true, state: { notice: 'signed-out-all' } })
    } catch (failure) {
      setError(describeAuthError(failure))
      setSigningOutAll(false)
    }
  }

  return (
    <section className="container-page section-y" aria-labelledby="portal-heading">
      <div className="mx-auto max-w-4xl">
        <p className="text-eyebrow text-brand-600">Portal</p>
        <h1 id="portal-heading" className="mt-3 text-title text-navy-900">
          {greeting}, {account.displayName}.
        </h1>
        <p className="mt-4 text-body text-muted">
          This is your Upliftra Network dashboard. Your profile is the foundation for opportunities, mentorship and learning as
          those modules open.
        </p>

        <div className="mt-8 grid gap-6 lg:grid-cols-[2fr_1fr]">
          <div className="space-y-6">
            <div className="rounded-card border border-line bg-surface p-5 sm:p-6">
              <div className="flex items-start gap-4">
                <Avatar src={profilePictureUrl(account.picture)} name={account.displayName} size="lg" />
                <div className="min-w-0 flex-1">
                  <p className="text-subheading text-navy-900">{account.displayName}</p>
                  <p className="mt-0.5 truncate text-supporting text-muted">{account.email}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Badge variant="primary">{CATEGORY_LABELS[account.category]}</Badge>
                    {model.standing && authorization !== null && <RoleBadge standing={model.standing} />}
                    {session.remembered && <Badge>Remembered on this device</Badge>}
                  </div>
                </div>
              </div>
              <dl className="mt-6 grid gap-4 border-t border-line pt-5 text-supporting sm:grid-cols-2">
                <div>
                  <dt className="text-label text-ink">Member since</dt>
                  <dd className="mt-1 text-muted">{formatDate(account.createdAt)}</dd>
                </div>
                <div>
                  <dt className="text-label text-ink">Session ends by</dt>
                  <dd className="mt-1 text-muted">{formatDate(session.expiresAt)}</dd>
                </div>
              </dl>
            </div>

            <ProfileStatus>
              {(profile, stale) => {
                const actions = improvementActions(profile)
                const counts = profileCounts(profile)
                return (
                  <>
                    <div>
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                        <h2 className="text-heading text-ink">Profile completion</h2>
                        <ButtonLink to="/portal/profile" variant="outline" size="sm">
                          Edit profile
                        </ButtonLink>
                      </div>
                      <CompletionCard completion={profile.completion} linkToEditor stale={stale} />
                    </div>

                    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      {(
                        [
                          ['Education', counts.education, 'education'],
                          ['Experience', counts.experience, 'experience'],
                          ['Skills', counts.skills, 'skills'],
                          ['Achievements', counts.achievements, 'achievements'],
                        ] as const
                      ).map(([label, count, tab]) => (
                        <Link
                          key={tab}
                          to={`/portal/profile?tab=${tab}`}
                          className="rounded-card border border-line bg-surface p-4 transition-[border-color,box-shadow] duration-200 hover:border-brand-200 hover:shadow-float focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30"
                        >
                          <dt className="text-label text-muted">{label}</dt>
                          <dd className="mt-1 text-heading text-navy-900">{count}</dd>
                        </Link>
                      ))}
                    </dl>

                    <div>
                      <h2 className="text-heading text-ink">Improve your profile</h2>
                      {actions.length === 0 ? (
                        <Alert variant="success" className="mt-3">
                          Every section is complete. Keep your profile current as things change.
                        </Alert>
                      ) : (
                        <ul className="mt-3 space-y-2">
                          {actions.map((action) => (
                            <li key={action.key}>
                              <Link
                                to={`/portal/profile?tab=${action.tab}`}
                                className="flex items-center gap-4 rounded-card border border-line bg-surface p-4 transition-[border-color,box-shadow] duration-200 hover:border-brand-200 hover:shadow-float focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30"
                              >
                                <div className="min-w-0 flex-1">
                                  <p className="text-label text-ink">{action.title}</p>
                                  <p className="mt-0.5 text-supporting text-muted">{action.description}</p>
                                </div>
                                <Badge variant="primary">+{action.weight}%</Badge>
                                <ArrowRight className="h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
                              </Link>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </>
                )
              }}
            </ProfileStatus>
          </div>

          <aside className="space-y-6">
            {model.role !== null && model.standing !== null && authorization === null && (
              <div className="rounded-card border border-line bg-surface p-5" role="status" aria-live="polite">
                <h2 className="text-subheading text-ink">{model.role === 'mentor' ? 'Mentor' : 'Recruiter / Company'} access</h2>
                <p className="mt-2 text-supporting text-muted">Checking the status of your request…</p>
              </div>
            )}
            {model.role !== null && model.standing !== null && authorization !== null && (
              <RoleStandingCard role={model.role} standing={model.standing} onRefresh={() => void refresh()} />
            )}

            <div className="rounded-card border border-line bg-surface p-5">
              <h2 className="text-subheading text-ink">Mentor directory</h2>
              <p className="mt-2 text-supporting text-muted">
                Browse approved mentors who chose to be visible to members, and open their profiles. Requests and sessions are not
                available yet.
              </p>
              <div className="mt-4">
                <ButtonLink to="/portal/mentors" variant="outline" size="sm">
                  Browse mentors
                </ButtonLink>
              </div>
            </div>

            <div>
              <h2 className="text-subheading text-ink">For {CATEGORY_LABELS[account.category].toLowerCase()} members</h2>
              <ul className="mt-3 space-y-3">
                {model.modules.map((module) => (
                  <li key={module.title} className="rounded-card border border-dashed border-line-strong bg-surface p-4">
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-label text-ink">{module.title}</p>
                      <Badge>Planned</Badge>
                    </div>
                    <p className="mt-1 text-supporting text-muted">{module.description}</p>
                  </li>
                ))}
              </ul>
            </div>

            <EmptyState
              title="No activity yet"
              description="Courses, applications, connections, sessions and other activity will appear here once those modules exist. Nothing is recorded today."
            />
          </aside>
        </div>

        <InfoNotice title="About your role" className="mt-8">
          The role you chose when registering describes how you want to take part. Mentor and recruiter access is confirmed by
          Upliftra Network separately and is not granted by this choice.
        </InfoNotice>

        {error && (
          <Alert variant="danger" className="mt-6">
            {error}
          </Alert>
        )}

        <div className="mt-8 flex flex-wrap gap-3">
          <ButtonLink to="/portal/profile">Edit your profile</ButtonLink>
          <ButtonLink to="/opportunities" variant="outline">
            Explore opportunities
          </ButtonLink>
          <Button type="button" variant="ghost" onClick={() => void handleLogoutAll()} loading={signingOutAll}>
            Sign out everywhere
          </Button>
        </div>
      </div>
    </section>
  )
}

function RoleBadge({ standing }: { standing: RoleStanding }) {
  if (standing.kind === 'granted') return <Badge variant="success">Access approved</Badge>
  if (standing.kind === 'requested') {
    const status = REQUEST_STATUS[standing.request.status]
    return <Badge variant={status.variant}>{status.label}</Badge>
  }
  return null
}

function RoleStandingCard({ role, standing, onRefresh }: { role: 'mentor' | 'recruiter'; standing: RoleStanding; onRefresh: () => void }) {
  const label = role === 'mentor' ? 'Mentor' : 'Recruiter / Company'
  const portalPath = role === 'mentor' ? '/portal/mentor' : '/portal/recruiter'

  if (standing.kind === 'granted') {
    return (
      <div className="rounded-card border border-success-600/20 bg-success-50 p-5">
        <h2 className="text-subheading text-success-700">{label} access approved</h2>
        <p className="mt-1 text-supporting text-muted">Your {label.toLowerCase()} portal is open.</p>
        <ButtonLink to={portalPath} className="mt-4">
          Open the {role} portal
        </ButtonLink>
      </div>
    )
  }

  if (standing.kind === 'requested') {
    const status = REQUEST_STATUS[standing.request.status]
    return (
      <div className="rounded-card border border-line bg-surface p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-subheading text-ink">{label} request</h2>
          <Badge variant={status.variant}>{status.label}</Badge>
        </div>
        <p className="mt-2 text-supporting text-muted">
          {standing.request.status === 'pending'
            ? 'Upliftra Network reviews requests separately. Nothing more is needed from you now; a complete profile helps the review.'
            : standing.request.status === 'approved'
              ? 'Recorded as approved, but this session does not yet carry the access. Check again to refresh.'
              : `Your ${label.toLowerCase()} access is ${standing.request.status}. Contact Upliftra Network if you think this is a mistake.`}
        </p>
        <dl className="mt-3 text-caption text-subtle">
          <div>
            <dt className="inline">Requested </dt>
            <dd className="inline">{formatDate(standing.request.requestedAt)}</dd>
          </div>
          {standing.request.decidedAt && (
            <div>
              <dt className="inline">Decided </dt>
              <dd className="inline">{formatDate(standing.request.decidedAt)}</dd>
            </div>
          )}
        </dl>
        <Button type="button" variant="outline" size="sm" className="mt-4" onClick={onRefresh}>
          Check again
        </Button>
      </div>
    )
  }

  return (
    <div className="rounded-card border border-line bg-surface p-5">
      <h2 className="text-subheading text-ink">{label} access</h2>
      <p className="mt-2 text-supporting text-muted">
        No {label.toLowerCase()} request is recorded for your account. Access is confirmed by Upliftra Network separately.
      </p>
    </div>
  )
}

export default PortalHomePage
