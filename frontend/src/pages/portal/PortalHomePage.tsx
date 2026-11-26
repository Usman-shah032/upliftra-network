import { usePageMeta } from '../../hooks/usePageMeta'

/**
 * Placeholder for the role-based dashboards (Student, Professional, Mentor,
 * Recruiter/Company). Replaced once authentication and RBAC exist.
 */
function PortalHomePage() {
  usePageMeta('Portal')

  return (
    <div className="flex min-h-screen items-center justify-center px-6">
      <div className="rounded-2xl border border-line bg-white p-10 shadow-card">
        <h1 className="text-2xl font-bold text-ink">Portal</h1>
        <p className="mt-2 text-muted">
          Role-based dashboards will appear here after sign-in.
        </p>
      </div>
    </div>
  )
}

export default PortalHomePage
