import type { ReactNode } from 'react'

import ErrorState from '../feedback/ErrorState'
import Skeleton from '../feedback/Skeleton'
import Button from '../ui/Button'
import { useProfile } from '../../lib/profile'
import type { ProfileData, ProfileFailure } from '../../lib/profile'

type ProfileStatusProps = {
  /** Rendered once the profile is known. */
  children: (profile: ProfileData, stale: boolean) => ReactNode
}

const FAILURE_TEXT: Record<ProfileFailure, { title: string; description: string }> = {
  network: { title: 'Your profile could not be loaded', description: 'The server could not be reached. Check your connection and try again.' },
  inactive: { title: 'This account is not active', description: 'Your profile cannot be shown. If you think this is a mistake, contact Upliftra Network.' },
  busy: { title: 'The server is busy', description: 'Your profile could not be loaded right now. Please try again in a moment.' },
  server: { title: 'Your profile could not be loaded', description: 'The server had a problem. Please try again in a moment.' },
  unexpected: { title: 'Your profile could not be loaded', description: 'Something went wrong. Please try again.' },
}

/**
 * Renders the loading, unavailable and signed-out states of the profile
 * so that every portal page shows the same honest feedback, and renders
 * the page's content only from a profile the backend actually returned.
 */
function ProfileStatus({ children }: ProfileStatusProps) {
  const profile = useProfile()

  switch (profile.status) {
    case 'idle':
    case 'loading':
      return (
        <div role="status" aria-live="polite" aria-label="Loading your profile" className="space-y-4">
          <Skeleton height="2.75rem" width="60%" rounded="md" />
          <Skeleton height="1rem" width="40%" />
          <Skeleton height="9rem" rounded="lg" />
          <Skeleton height="9rem" rounded="lg" />
          <span className="sr-only">Loading your profile…</span>
        </div>
      )
    case 'signed-out':
      // The route guard redirects to sign-in as soon as the auth state follows.
      return null
    case 'unavailable': {
      const text = FAILURE_TEXT[profile.failure]
      return (
        <ErrorState
          title={text.title}
          description={text.description}
          action={
            profile.failure === 'inactive' ? undefined : (
              <Button type="button" onClick={() => void profile.load()}>
                Try again
              </Button>
            )
          }
        />
      )
    }
    case 'ready':
      return <>{children(profile.data, profile.stale)}</>
  }
}

export default ProfileStatus
