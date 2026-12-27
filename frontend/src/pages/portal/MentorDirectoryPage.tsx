import { Users } from 'lucide-react'
import { Link } from 'react-router-dom'

import EmptyState from '../../components/feedback/EmptyState'
import ErrorState from '../../components/feedback/ErrorState'
import InfoNotice from '../../components/feedback/InfoNotice'
import Alert from '../../components/feedback/Alert'
import Skeleton from '../../components/feedback/Skeleton'
import MemberCard from '../../components/members/MemberCard'
import Button from '../../components/ui/Button'
import ButtonLink from '../../components/ui/ButtonLink'
import { usePageMeta } from '../../hooks/usePageMeta'
import { useAuth } from '../../lib/auth'
import { describeMembersError } from '../../lib/members/errors.ts'
import { canLoadMore, isEmpty } from '../../lib/members/directory.ts'
import { useMentorDirectory } from '../../lib/members/useMentorDirectory.ts'

const breadcrumbLink = 'rounded-sm font-semibold text-brand-600 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30'

/**
 * The mentor directory (Phase 9A): every entry is an active member whose
 * mentor access Upliftra Network approved and who chose the "Members"
 * visibility, exactly as the backend lists them. No count is shown that
 * the backend did not send, and an empty directory says so.
 */
function MentorDirectoryPage() {
  const { account } = useAuth()
  const directory = useMentorDirectory()
  usePageMeta('Mentor directory', 'Approved mentors on Upliftra Network who chose to be visible to members.')
  if (!account) return null

  const firstPageFailed = directory.error !== undefined && directory.pagesLoaded === 0
  const laterPageFailed = directory.error !== undefined && directory.pagesLoaded > 0
  const message = directory.error === undefined ? undefined : describeMembersError(directory.error)

  return (
    <section className="container-page section-y" aria-labelledby="directory-heading">
      <div className="mx-auto max-w-4xl">
        <nav aria-label="Breadcrumb" className="text-supporting text-muted">
          <Link to="/portal" className={breadcrumbLink}>
            Portal
          </Link>
          <span aria-hidden="true"> / </span>
          <span>Mentor directory</span>
        </nav>
        <p className="mt-4 text-eyebrow text-brand-600">Mentor directory</p>
        <h1 id="directory-heading" className="mt-3 text-title text-navy-900">
          Approved mentors
        </h1>
        <p className="mt-4 text-body text-muted">
          Members whose mentor access Upliftra Network has approved and who chose to be visible to other members. Open a profile to
          see their experience, education, skills and achievements. Mentorship requests and sessions are not available yet; this
          is the directory only.
        </p>

        <div className="mt-8" aria-live="polite" aria-busy={directory.loading}>
          {directory.pagesLoaded === 0 && directory.loading && (
            <ul className="space-y-4" aria-label="Loading mentors">
              {[0, 1, 2].map((index) => (
                <li key={index} className="rounded-card border border-line bg-surface p-5">
                  <div className="flex items-start gap-4">
                    <Skeleton width="3.5rem" height="3.5rem" rounded="full" />
                    <div className="flex-1 space-y-2">
                      <Skeleton width="40%" height="1.25rem" />
                      <Skeleton width="70%" height="1rem" />
                      <Skeleton width="30%" height="0.875rem" />
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {firstPageFailed && (
            <ErrorState
              title="The directory could not be loaded"
              description={message}
              action={
                <Button type="button" onClick={directory.retry}>
                  Try again
                </Button>
              }
            />
          )}

          {isEmpty(directory) && (
            <EmptyState
              icon={<Users className="h-6 w-6" aria-hidden="true" />}
              title="No mentors are listed yet"
              description="Approved mentors appear here once they set their profile visibility to Members. Nothing is shown that has not been confirmed."
            />
          )}

          {directory.mentors.length > 0 && (
            <>
              <p className="text-supporting text-muted">
                {directory.nextCursor === null
                  ? `${directory.mentors.length} ${directory.mentors.length === 1 ? 'mentor' : 'mentors'} listed.`
                  : `${directory.mentors.length} mentors shown so far.`}
              </p>
              <ul className="mt-4 space-y-4">
                {directory.mentors.map((member) => (
                  <MemberCard key={member.accountId} member={member} isSelf={member.accountId === account.id} />
                ))}
              </ul>
              {laterPageFailed && message && (
                <Alert variant="danger" className="mt-4">
                  {message}
                </Alert>
              )}
              {(canLoadMore(directory) || laterPageFailed || (directory.loading && directory.pagesLoaded > 0)) && (
                <div className="mt-6">
                  <Button type="button" variant="outline" onClick={laterPageFailed ? directory.retry : directory.loadMore} loading={directory.loading} disabled={directory.loading}>
                    {laterPageFailed ? 'Try again' : 'Show more mentors'}
                  </Button>
                </div>
              )}
            </>
          )}
        </div>

        <InfoNotice title="Your own visibility" className="mt-8">
          Other members can open your profile only if its visibility is set to Members, and you are listed here only once your
          mentor access is approved. You can change the preference at any time in your profile editor.
        </InfoNotice>

        <div className="mt-8 flex flex-wrap gap-3">
          <ButtonLink to="/portal/profile?tab=privacy" variant="outline">
            Profile visibility
          </ButtonLink>
          <ButtonLink to="/portal" variant="ghost">
            Back to your portal
          </ButtonLink>
        </div>
      </div>
    </section>
  )
}

export default MentorDirectoryPage
