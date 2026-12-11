import { useState } from 'react'
import { useNavigate } from 'react-router-dom'

import Alert from '../../components/feedback/Alert'
import InfoNotice from '../../components/feedback/InfoNotice'
import Avatar from '../../components/ui/Avatar'
import Badge from '../../components/ui/Badge'
import Button from '../../components/ui/Button'
import ButtonLink from '../../components/ui/ButtonLink'
import { usePageMeta } from '../../hooks/usePageMeta'
import { describeAuthError, useAuth, type AccountCategory } from '../../lib/auth'

const categoryLabels: Record<AccountCategory, string> = {
  student: 'Student',
  professional: 'Professional',
  mentor: 'Mentor (pending confirmation)',
  recruiter: 'Recruiter / Company (pending confirmation)',
}

function formatDate(iso: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })
}

/**
 * The signed-in landing page. Everything shown here comes from the backend's
 * account and session summary; the category is the one the person chose at
 * registration and confers nothing. Role-based dashboards and their
 * authorization are later phases and are not implemented here.
 */
function PortalHomePage() {
  const { account, session, logoutAll } = useAuth()
  const navigate = useNavigate()
  const [signingOutAll, setSigningOutAll] = useState(false)
  const [error, setError] = useState<string>()

  usePageMeta('Portal', 'Your Upliftra Network account.')

  // The guard renders this page only for a confirmed session.
  if (!account || !session) return null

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

  const joined = formatDate(account.createdAt)
  const expires = formatDate(session.expiresAt)

  return (
    <section className="container-page section-y" aria-labelledby="portal-heading">
      <div className="mx-auto max-w-2xl">
        <p className="text-eyebrow text-brand-600">Portal</p>
        <h1 id="portal-heading" className="mt-3 text-title text-navy-900">
          Welcome, {account.displayName}.
        </h1>
        <p className="mt-4 text-body text-muted">
          You are signed in. Role-based dashboards for students, professionals,
          mentors and recruiters are still being built, and everything public on
          Upliftra Network remains available to you meanwhile.
        </p>

        <div className="mt-8 rounded-card border border-line bg-surface p-5 sm:p-6">
          <div className="flex items-start gap-4">
            <Avatar name={account.displayName} size="lg" />
            <div className="min-w-0 flex-1">
              <p className="text-subheading text-navy-900">{account.displayName}</p>
              <p className="mt-0.5 truncate text-supporting text-muted">{account.email}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Badge variant="primary">{categoryLabels[account.category]}</Badge>
                {session.remembered && <Badge>Remembered on this device</Badge>}
              </div>
            </div>
          </div>

          <dl className="mt-6 grid gap-4 border-t border-line pt-5 text-supporting sm:grid-cols-2">
            {joined && (
              <div>
                <dt className="text-label text-ink">Member since</dt>
                <dd className="mt-1 text-muted">{joined}</dd>
              </div>
            )}
            {expires && (
              <div>
                <dt className="text-label text-ink">Session ends by</dt>
                <dd className="mt-1 text-muted">{expires}</dd>
              </div>
            )}
          </dl>
        </div>

        <InfoNotice title="About your role" className="mt-8">
          The role you chose when registering describes how you want to take
          part. Mentor and recruiter access is confirmed by Upliftra Network
          separately and is not granted by this choice.
        </InfoNotice>

        {error && (
          <Alert variant="danger" className="mt-6">
            {error}
          </Alert>
        )}

        <div className="mt-8 flex flex-wrap gap-3">
          <ButtonLink to="/opportunities">Explore opportunities</ButtonLink>
          <ButtonLink to="/mentors" variant="outline">
            Browse mentors
          </ButtonLink>
          <Button type="button" variant="ghost" onClick={() => void handleLogoutAll()} loading={signingOutAll}>
            Sign out everywhere
          </Button>
        </div>
      </div>
    </section>
  )
}

export default PortalHomePage
