import { MapPin } from 'lucide-react'

import Avatar from '../ui/Avatar'
import Badge from '../ui/Badge'
import Button from '../ui/Button'
import { useAuth } from '../../lib/auth'
import { CATEGORY_LABELS, VISIBILITY_LABELS, formatDate } from '../../lib/profile/display.ts'
import { profileCounts } from '../../lib/profile/dashboard.ts'
import { profilePictureUrl } from '../../lib/profile/picture.ts'
import type { ProfileData } from '../../lib/profile/types.ts'
import CompletionCard from './CompletionCard'

type ProfileOverviewProps = {
  profile: ProfileData
  stale: boolean
  onSelectTab: (tab: string) => void
}

/** What the profile holds today, with the backend's completion summary and a way into each section. */
function ProfileOverview({ profile, stale, onSelectTab }: ProfileOverviewProps) {
  const { account } = useAuth()
  const counts = profileCounts(profile)
  const updated = profile.profile.updatedAt ? formatDate(profile.profile.updatedAt) : ''

  return (
    <div className="space-y-6">
      <div className="rounded-card border border-line bg-surface p-5 sm:p-6">
        <div className="flex items-start gap-4">
          <Avatar src={profilePictureUrl(profile.profile.picture)} name={profile.profile.displayName} size="xl" />
          <div className="min-w-0 flex-1">
            <h2 className="text-heading text-navy-900">{profile.profile.displayName}</h2>
            <p className="mt-1 text-body text-muted">{profile.profile.headline ?? 'No headline yet.'}</p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {account && <Badge variant="primary">{CATEGORY_LABELS[account.category]}</Badge>}
              <Badge>{VISIBILITY_LABELS[profile.profile.visibility]} profile</Badge>
              {profile.profile.location && (
                <span className="inline-flex items-center gap-1 text-supporting text-muted">
                  <MapPin className="h-4 w-4" aria-hidden="true" />
                  {profile.profile.location}
                </span>
              )}
            </div>
          </div>
        </div>
        {profile.profile.about ? (
          <p className="mt-5 whitespace-pre-line border-t border-line pt-5 text-supporting text-ink">{profile.profile.about}</p>
        ) : (
          <p className="mt-5 border-t border-line pt-5 text-supporting text-muted">You have not written about yourself yet.</p>
        )}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          {updated ? <p className="text-caption text-subtle">Personal information last saved {updated}.</p> : <span />}
          <Button type="button" variant="outline" size="sm" onClick={() => onSelectTab('personal')}>
            Edit personal information
          </Button>
        </div>
      </div>

      <CompletionCard completion={profile.completion} onSelectSection={onSelectTab} stale={stale} />

      <dl className="grid gap-3 sm:grid-cols-4">
        {(
          [
            ['Education', counts.education, 'education'],
            ['Experience', counts.experience, 'experience'],
            ['Skills', counts.skills, 'skills'],
            ['Achievements', counts.achievements, 'achievements'],
          ] as const
        ).map(([label, count, tab]) => (
          <div key={tab} className="rounded-card border border-line bg-surface p-4">
            <dt className="text-label text-muted">{label}</dt>
            <dd className="mt-1 text-heading text-navy-900">{count}</dd>
            <dd className="mt-2">
              <button
                type="button"
                onClick={() => onSelectTab(tab)}
                className="rounded-sm text-supporting font-semibold text-brand-600 transition-colors duration-150 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30"
              >
                {count === 0 ? `Add ${label.toLowerCase()}` : `Edit ${label.toLowerCase()}`}
              </button>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

export default ProfileOverview
