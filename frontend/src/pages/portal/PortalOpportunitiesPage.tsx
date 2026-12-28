import { Link } from 'react-router-dom'

import EmptyState from '../../components/feedback/EmptyState'
import InfoNotice from '../../components/feedback/InfoNotice'
import ButtonLink from '../../components/ui/ButtonLink'
import { usePageMeta } from '../../hooks/usePageMeta'
import { useAuth } from '../../lib/auth'
import { countLabel, pathwayBrowseUrl, pathwaySummary } from '../../lib/portal/resources.ts'

const breadcrumbLink = 'rounded-sm font-semibold text-brand-600 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30'

/**
 * Opportunities for a signed-in member: the informational career pathways
 * the site publishes, counted from the same data the public page renders,
 * and an honest statement that live vacancies and applications do not
 * exist yet. Browsing stays on the public page, which has the filters.
 */
function PortalOpportunitiesPage() {
  const { account } = useAuth()
  const summary = pathwaySummary()
  usePageMeta('Opportunities', 'Career pathways on Upliftra Network, and what is not available yet.')
  if (!account) return null

  return (
    <section className="container-page section-y" aria-labelledby="opportunities-heading">
      <div className="mx-auto max-w-4xl">
        <nav aria-label="Breadcrumb" className="text-supporting text-muted">
          <Link to="/portal" className={breadcrumbLink}>
            Portal
          </Link>
          <span aria-hidden="true"> / </span>
          <span>Opportunities</span>
        </nav>
        <p className="mt-4 text-eyebrow text-brand-600">Opportunities</p>
        <h1 id="opportunities-heading" className="mt-3 text-title text-navy-900">
          Career pathways
        </h1>
        <p className="mt-4 text-body text-muted">
          {countLabel(summary.total, 'informational pathway')} describe roles, internships, scholarships, fellowships, workshops and
          competitions: what they involve, what they ask for and the skills that help. They are not live vacancies and carry no
          application.
        </p>

        <ul className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="Pathways by category">
          {summary.byCategory.map(({ category, count }) => (
            <li key={category}>
              <Link
                to={pathwayBrowseUrl(category)}
                className="block rounded-card border border-line bg-surface p-4 transition-[border-color,box-shadow] duration-200 hover:border-brand-200 hover:shadow-float focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30"
              >
                <p className="text-label text-ink">{category}</p>
                <p className="mt-1 text-supporting text-muted">{countLabel(count, 'pathway')}</p>
              </Link>
            </li>
          ))}
        </ul>

        <div className="mt-8">
          <EmptyState
            title="No live vacancies or applications yet"
            description="Employers cannot post vacancies and members cannot apply through Upliftra Network in this phase. Nothing is listed that has not been confirmed."
          />
        </div>

        <InfoNotice title="Make your profile ready" className="mt-8">
          Each pathway lists the skills that help. Add the ones you have to your profile so it reflects what you can do when
          opportunities open.
        </InfoNotice>

        <div className="mt-8 flex flex-wrap gap-3">
          <ButtonLink to={pathwayBrowseUrl()}>Browse all pathways</ButtonLink>
          <ButtonLink to="/portal/profile?tab=skills" variant="outline">
            Edit your skills
          </ButtonLink>
        </div>
      </div>
    </section>
  )
}

export default PortalOpportunitiesPage
