import { Link } from 'react-router-dom'

import EmptyState from '../../components/feedback/EmptyState'
import InfoNotice from '../../components/feedback/InfoNotice'
import ButtonLink from '../../components/ui/ButtonLink'
import { usePageMeta } from '../../hooks/usePageMeta'
import { useAuth } from '../../lib/auth'
import { countLabel, courseBrowseUrl, courseSummary } from '../../lib/portal/resources.ts'

const breadcrumbLink = 'rounded-sm font-semibold text-brand-600 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30'

/**
 * Learning for a signed-in member: the course outlines the site publishes,
 * counted from the same data the public page renders, and an honest
 * statement that enrolment, progress and certificates do not exist yet.
 */
function PortalLearningPage() {
  const { account } = useAuth()
  const summary = courseSummary()
  usePageMeta('Learning', 'Course outlines on Upliftra Network, and what is not available yet.')
  if (!account) return null

  return (
    <section className="container-page section-y" aria-labelledby="learning-heading">
      <div className="mx-auto max-w-4xl">
        <nav aria-label="Breadcrumb" className="text-supporting text-muted">
          <Link to="/portal" className={breadcrumbLink}>
            Portal
          </Link>
          <span aria-hidden="true"> / </span>
          <span>Learning</span>
        </nav>
        <p className="mt-4 text-eyebrow text-brand-600">Learning</p>
        <h1 id="learning-heading" className="mt-3 text-title text-navy-900">
          Course outlines
        </h1>
        <p className="mt-4 text-body text-muted">
          {countLabel(summary.total, 'course outline')} are free to browse: each lists its level, modules, the skills and tools it
          covers and the careers it leads to. Enrolment, progress tracking and certificates are not available yet.
        </p>

        <ul className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="Course outlines by category">
          {summary.byCategory.map(({ category, count }) => (
            <li key={category}>
              <Link
                to={courseBrowseUrl(category)}
                className="block rounded-card border border-line bg-surface p-4 transition-[border-color,box-shadow] duration-200 hover:border-brand-200 hover:shadow-float focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30"
              >
                <p className="text-label text-ink">{category}</p>
                <p className="mt-1 text-supporting text-muted">{countLabel(count, 'outline')}</p>
              </Link>
            </li>
          ))}
        </ul>

        <div className="mt-8">
          <EmptyState
            title="No enrolments or progress yet"
            description="Courses cannot be joined through Upliftra Network in this phase, so there is no progress or certificate to show. Nothing is recorded for your account."
          />
        </div>

        <InfoNotice title="Record what you learn" className="mt-8">
          Skills and achievements you gain elsewhere belong in your profile today, whatever course outline led you there.
        </InfoNotice>

        <div className="mt-8 flex flex-wrap gap-3">
          <ButtonLink to={courseBrowseUrl()}>Browse all course outlines</ButtonLink>
          <ButtonLink to="/portal/profile?tab=achievements" variant="outline">
            Add an achievement
          </ButtonLink>
        </div>
      </div>
    </section>
  )
}

export default PortalLearningPage
