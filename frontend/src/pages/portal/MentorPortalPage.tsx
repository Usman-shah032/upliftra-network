import { Link } from 'react-router-dom'

import EmptyState from '../../components/feedback/EmptyState'
import InfoNotice from '../../components/feedback/InfoNotice'
import Badge from '../../components/ui/Badge'
import ButtonLink from '../../components/ui/ButtonLink'
import { usePageMeta } from '../../hooks/usePageMeta'
import { useAuth } from '../../lib/auth'
import { CATEGORY_MODULES } from '../../lib/profile/dashboard.ts'

/**
 * The mentor portal shell. Reached only with `mentor:access` in the
 * backend's authorization; nothing mentoring-related exists yet, so the
 * page says so rather than showing invented mentees or sessions.
 */
function MentorPortalPage() {
  const { account } = useAuth()
  usePageMeta('Mentor portal', 'Your Upliftra Network mentor portal.')
  if (!account) return null

  return (
    <section className="container-page section-y" aria-labelledby="mentor-heading">
      <div className="mx-auto max-w-3xl">
        <nav aria-label="Breadcrumb" className="text-supporting text-muted">
          <Link to="/portal" className="rounded-sm font-semibold text-brand-600 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30">
            Portal
          </Link>
          <span aria-hidden="true"> / </span>
          <span>Mentor portal</span>
        </nav>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <p className="text-eyebrow text-brand-600">Mentor portal</p>
          <Badge variant="success">Access approved</Badge>
        </div>
        <h1 id="mentor-heading" className="mt-3 text-title text-navy-900">
          Welcome, {account.displayName}.
        </h1>
        <p className="mt-4 text-body text-muted">
          Your mentor access has been approved by Upliftra Network. The mentoring tools are still being built; this page will
          hold them when they are ready.
        </p>

        <ul className="mt-8 space-y-3">
          {CATEGORY_MODULES.mentor.map((module) => (
            <li key={module.title} className="rounded-card border border-dashed border-line-strong bg-surface p-4">
              <div className="flex items-start justify-between gap-3">
                <p className="text-label text-ink">{module.title}</p>
                <Badge>Planned</Badge>
              </div>
              <p className="mt-1 text-supporting text-muted">{module.description}</p>
            </li>
          ))}
        </ul>

        <div className="mt-8">
          <EmptyState
            title="No mentee requests or sessions yet"
            description="Mentorship requests and sessions are not available in this phase. Nothing has been recorded for your account."
          />
        </div>

        <InfoNotice title="How members find you" className="mt-8">
          You are listed in the mentor directory, and other members can open your profile, only while your profile visibility is
          set to Members. Keep your headline, experience and skills current; mentorship requests will follow later.
        </InfoNotice>

        <div className="mt-8 flex flex-wrap gap-3">
          <ButtonLink to="/portal/mentors">Open the mentor directory</ButtonLink>
          <ButtonLink to="/portal/profile" variant="outline">
            Edit your profile
          </ButtonLink>
          <ButtonLink to="/portal" variant="outline">
            Back to your portal
          </ButtonLink>
        </div>
      </div>
    </section>
  )
}

export default MentorPortalPage
