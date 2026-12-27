import { Link, useParams } from 'react-router-dom'

import EmptyState from '../../components/feedback/EmptyState'
import ErrorState from '../../components/feedback/ErrorState'
import Skeleton from '../../components/feedback/Skeleton'
import MemberProfileView from '../../components/members/MemberProfileView'
import Button from '../../components/ui/Button'
import ButtonLink from '../../components/ui/ButtonLink'
import { usePageMeta } from '../../hooks/usePageMeta'
import { useAuth } from '../../lib/auth'
import { describeMembersError, isMemberNotFound, MEMBER_NOT_AVAILABLE_MESSAGE } from '../../lib/members/errors.ts'
import { useMemberProfile } from '../../lib/members/useMemberProfile.ts'

const breadcrumbLink = 'rounded-sm font-semibold text-brand-600 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30'

/**
 * Another member's profile (Phase 9A), read from the backend for this
 * request: shown only when the backend says the member may be read. The
 * uniform 404 is presented without guessing why, as the backend intends.
 */
function MemberProfilePage() {
  const { accountId = '' } = useParams()
  const { account } = useAuth()
  const member = useMemberProfile(accountId)
  const title = member.status === 'ready' ? member.profile.member.displayName : 'Member profile'
  usePageMeta(title, 'A member profile on Upliftra Network.')
  if (!account) return null

  return (
    <section className="container-page section-y" aria-labelledby="member-heading">
      <div className="mx-auto max-w-3xl">
        <nav aria-label="Breadcrumb" className="text-supporting text-muted">
          <Link to="/portal" className={breadcrumbLink}>
            Portal
          </Link>
          <span aria-hidden="true"> / </span>
          <Link to="/portal/mentors" className={breadcrumbLink}>
            Mentor directory
          </Link>
          <span aria-hidden="true"> / </span>
          <span>{member.status === 'ready' ? member.profile.member.displayName : 'Member'}</span>
        </nav>

        <div className="mt-6" aria-live="polite" aria-busy={member.status === 'loading'}>
          {member.status === 'loading' && (
            <div className="rounded-card border border-line bg-surface p-5 sm:p-6" aria-label="Loading profile">
              <div className="flex items-start gap-4">
                <Skeleton width="5rem" height="5rem" rounded="full" />
                <div className="flex-1 space-y-2">
                  <Skeleton width="40%" height="1.5rem" />
                  <Skeleton width="70%" height="1rem" />
                  <Skeleton width="30%" height="0.875rem" />
                </div>
              </div>
            </div>
          )}

          {member.status === 'failed' &&
            (isMemberNotFound(member.error) ? (
              <>
                <h1 id="member-heading" className="text-title text-navy-900">
                  Member profile
                </h1>
                <div className="mt-6">
                  <EmptyState
                    title="This member profile is not available"
                    description={MEMBER_NOT_AVAILABLE_MESSAGE}
                    action={
                      <div className="flex flex-wrap justify-center gap-3">
                        <ButtonLink to="/portal/mentors">Back to the mentor directory</ButtonLink>
                        <ButtonLink to="/portal" variant="ghost">
                          Your portal
                        </ButtonLink>
                      </div>
                    }
                  />
                </div>
              </>
            ) : (
              <>
                <h1 id="member-heading" className="text-title text-navy-900">
                  Member profile
                </h1>
                <div className="mt-6">
                  <ErrorState
                    title="The profile could not be loaded"
                    description={describeMembersError(member.error)}
                    action={
                      <Button type="button" onClick={member.reload}>
                        Try again
                      </Button>
                    }
                  />
                </div>
              </>
            ))}

          {member.status === 'ready' && <MemberProfileView profile={member.profile} isSelf={member.profile.member.accountId === account.id} />}
        </div>

        {/* The not-available state carries its own way back; no second copy of the same link under it. */}
        {!(member.status === 'failed' && isMemberNotFound(member.error)) && (
          <div className="mt-8 flex flex-wrap gap-3">
            <ButtonLink to="/portal/mentors" variant="outline">
              Back to the mentor directory
            </ButtonLink>
            <ButtonLink to="/portal" variant="ghost">
              Your portal
            </ButtonLink>
          </div>
        )}
      </div>
    </section>
  )
}

export default MemberProfilePage
