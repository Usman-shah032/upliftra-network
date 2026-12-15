import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useBlocker, useSearchParams } from 'react-router-dom'

import InfoNotice from '../../components/feedback/InfoNotice'
import AchievementsSection from '../../components/profile/AchievementsSection'
import EducationSection from '../../components/profile/EducationSection'
import ExperienceSection from '../../components/profile/ExperienceSection'
import PersonalInfoForm from '../../components/profile/PersonalInfoForm'
import PrivacyForm from '../../components/profile/PrivacyForm'
import ProfileOverview from '../../components/profile/ProfileOverview'
import ProfileStatus from '../../components/profile/ProfileStatus'
import SkillsEditor from '../../components/profile/SkillsEditor'
import { UnsavedChangesContext, type UnsavedChangesValue } from '../../components/profile/unsavedChanges.ts'
import ConfirmDialog from '../../components/ui/ConfirmDialog'
import Tabs from '../../components/ui/Tabs'
import { usePageMeta } from '../../hooks/usePageMeta'

const TAB_IDS = ['overview', 'personal', 'education', 'experience', 'skills', 'achievements', 'privacy'] as const
type TabId = (typeof TAB_IDS)[number]

const TAB_LABELS: Record<TabId, string> = {
  overview: 'Overview',
  personal: 'Personal information',
  education: 'Education',
  experience: 'Experience',
  skills: 'Skills',
  achievements: 'Achievements',
  privacy: 'Privacy',
}

function parseTab(value: string | null): TabId {
  return (TAB_IDS as readonly string[]).includes(value ?? '') ? (value as TabId) : 'overview'
}

/**
 * The profile editor at /portal/profile. Each section is its own form
 * over the shared profile state; the page keeps one registry of unsaved
 * changes so that switching tabs, navigating away or closing the tab
 * warns before anything typed is lost. The active tab is mirrored in
 * `?tab=` so the dashboard can link straight to a section.
 */
function ProfilePage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const activeTab = parseTab(searchParams.get('tab'))
  const [dirtyForms, setDirtyForms] = useState<ReadonlySet<string>>(() => new Set())
  const [pendingTab, setPendingTab] = useState<TabId | null>(null)
  const dirty = dirtyForms.size > 0

  usePageMeta('Your profile', 'Edit your Upliftra Network profile: personal information, education, experience, skills and achievements.')

  const registry = useMemo<UnsavedChangesValue>(
    () => ({
      setDirty(id, isDirty) {
        setDirtyForms((current) => {
          if (current.has(id) === isDirty) return current
          const next = new Set(current)
          if (isDirty) next.add(id)
          else next.delete(id)
          return next
        })
      },
    }),
    [],
  )

  // Leaving the page inside the app: ask first while something is unsaved.
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname)

  // Closing or reloading the browser tab: the browser's own prompt.
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const showTab = useCallback(
    (tab: TabId) => {
      setSearchParams(tab === 'overview' ? {} : { tab }, { replace: true })
    },
    [setSearchParams],
  )

  function requestTab(value: string) {
    const tab = parseTab(value)
    if (tab === activeTab) return
    if (dirty) setPendingTab(tab)
    else showTab(tab)
  }

  function confirmDiscard() {
    if (blocker.state === 'blocked') {
      blocker.proceed()
      return
    }
    if (pendingTab !== null) {
      // The forms unmount with the tab and clear their own entries.
      showTab(pendingTab)
      setPendingTab(null)
    }
  }

  function cancelDiscard() {
    if (blocker.state === 'blocked') blocker.reset()
    setPendingTab(null)
  }

  return (
    <UnsavedChangesContext.Provider value={registry}>
      <section className="container-page section-y" aria-labelledby="profile-heading">
        <div className="mx-auto max-w-4xl">
          <nav aria-label="Breadcrumb" className="text-supporting text-muted">
            <Link to="/portal" className="rounded-sm font-semibold text-brand-600 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30">
              Portal
            </Link>
            <span aria-hidden="true"> / </span>
            <span>Your profile</span>
          </nav>
          <p className="mt-4 text-eyebrow text-brand-600">Profile</p>
          <h1 id="profile-heading" className="mt-3 text-title text-navy-900">
            Your profile
          </h1>
          <p className="mt-4 text-body text-muted">
            Everything here is saved to your Upliftra Network account and visible only to you for now.
          </p>

          <div className="mt-8">
            <ProfileStatus>
              {(profile, stale) => (
                <Tabs
                  id="profile-editor"
                  activeTab={activeTab}
                  onChange={requestTab}
                  tabs={TAB_IDS.map((id) => ({
                    id,
                    label: TAB_LABELS[id],
                    content:
                      id === 'overview' ? (
                        <ProfileOverview profile={profile} stale={stale} onSelectTab={requestTab} />
                      ) : id === 'personal' ? (
                        <PersonalInfoForm head={profile.profile} />
                      ) : id === 'education' ? (
                        <EducationSection records={profile.education} />
                      ) : id === 'experience' ? (
                        <ExperienceSection records={profile.experience} />
                      ) : id === 'skills' ? (
                        <SkillsEditor skills={profile.skills} />
                      ) : id === 'achievements' ? (
                        <AchievementsSection records={profile.achievements} />
                      ) : (
                        <PrivacyForm head={profile.profile} />
                      ),
                  }))}
                />
              )}
            </ProfileStatus>
          </div>

          <InfoNotice title="Profile pictures" className="mt-8">
            Profile pictures are not available yet; your initials are shown instead. Picture uploads come in a later phase.
          </InfoNotice>
        </div>
      </section>

      <ConfirmDialog
        open={blocker.state === 'blocked' || pendingTab !== null}
        title="Discard unsaved changes?"
        description="You have changes that have not been saved. If you leave now they will be lost."
        confirmLabel="Discard and leave"
        cancelLabel="Stay here"
        variant="danger"
        onConfirm={confirmDiscard}
        onCancel={cancelDiscard}
      />
    </UnsavedChangesContext.Provider>
  )
}

export default ProfilePage
