import { Link } from 'react-router-dom'

import EmptyState from '../../components/feedback/EmptyState'
import InfoNotice from '../../components/feedback/InfoNotice'
import Badge from '../../components/ui/Badge'
import ButtonLink from '../../components/ui/ButtonLink'
import { usePageMeta } from '../../hooks/usePageMeta'
import { useAuth } from '../../lib/auth'
import { CATEGORY_MODULES } from '../../lib/profile/dashboard.ts'

/**
 * The recruiter portal shell. Reached only with `recruiter:access` in the
 * backend's authorization; no recruitment feature exists yet, so the page
 * says so rather than showing invented postings or candidates.
 */
function RecruiterPortalPage() {
  const { account } = useAuth()
  usePageMeta('Recruiter portal', 'Your Upliftra Network recruiter portal.')
  if (!account) return null

  return (
    <section className="container-page section-y" aria-labelledby="recruiter-heading">
      <div className="mx-auto max-w-3xl">
        <nav aria-label="Breadcrumb" className="text-supporting text-muted">
          <Link to="/portal" className="rounded-sm font-semibold text-brand-600 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30">
            Portal
          </Link>
          <span aria-hidden="true"> / </span>
          <span>Recruiter portal</span>
        </nav>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <p className="text-eyebrow text-brand-600">Recruiter portal</p>
          <Badge variant="success">Access approved</Badge>
        </div>
        <h1 id="recruiter-heading" className="mt-3 text-title text-navy-900">
          Welcome, {account.displayName}.
        </h1>
        <p className="mt-4 text-body text-muted">
          Your recruiter access has been approved by Upliftra Network. The recruitment tools are still being built; this page
          will hold them when they are ready.
        </p>

        <ul className="mt-8 space-y-3">
          {CATEGORY_MODULES.recruiter.map((module) => (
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
            title="No postings or candidates yet"
            description="Posting opportunities and candidate discovery are not available in this phase. Nothing has been recorded for your account."
          />
        </div>

        <InfoNotice title="Member profiles stay private" className="mt-8">
          Profiles are not visible to recruiters until member discovery exists and members have chosen to be visible.
        </InfoNotice>

        <div className="mt-8 flex flex-wrap gap-3">
          <ButtonLink to="/portal/profile">Edit your profile</ButtonLink>
          <ButtonLink to="/portal" variant="outline">
            Back to your portal
          </ButtonLink>
        </div>
      </div>
    </section>
  )
}

export default RecruiterPortalPage
