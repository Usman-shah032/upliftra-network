import InfoNotice from '../../components/feedback/InfoNotice'
import ButtonLink from '../../components/ui/ButtonLink'
import { usePageMeta } from '../../hooks/usePageMeta'

/**
 * Placeholder for the role-based dashboards (Student, Professional, Mentor,
 * Recruiter/Company). Replaced once authentication and RBAC exist.
 */
function PortalHomePage() {
  usePageMeta('Portal', 'Role-based dashboards for Upliftra Network open once accounts launch.')

  return (
    <section className="container-page section-y" aria-labelledby="portal-heading">
      <div className="mx-auto max-w-2xl">
        <p className="text-eyebrow text-brand-600">Portal</p>
        <h1 id="portal-heading" className="mt-3 text-title text-navy-900">
          Role-based dashboards are not available yet.
        </h1>
        <p className="mt-4 text-body text-muted">
          Student, Professional, Mentor and Recruiter dashboards open once
          accounts and sign-in launch. Until then, everything public on
          Upliftra Network is available without an account.
        </p>

        <InfoNotice title="Nothing on this page is operational." className="mt-8">
          No account, session or personal data exists here. This is a
          placeholder for the portal that arrives with authentication.
        </InfoNotice>

        <div className="mt-8 flex flex-wrap gap-3">
          <ButtonLink to="/">Back to home</ButtonLink>
          <ButtonLink to="/opportunities" variant="outline">
            Explore opportunities
          </ButtonLink>
          <ButtonLink to="/register" variant="ghost">
            Preview registration
          </ButtonLink>
        </div>
      </div>
    </section>
  )
}

export default PortalHomePage
