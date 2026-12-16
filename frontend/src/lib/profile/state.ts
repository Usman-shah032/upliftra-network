import type { AchievementRecord, EducationRecord, ExperienceRecord, ProfileData, ProfilePicture, SkillRecord } from './types.ts'

/**
 * Profile state as a pure reducer, mirroring the authentication state.
 *
 * - `idle`: nothing loaded (no signed-in account, or after a reset).
 * - `loading`: the first `GET /me` of this account has not answered.
 * - `ready`: the profile is on screen. `refreshing` marks a background
 *   re-read after a change; `stale` marks a refresh that failed, so the
 *   completion summary may lag behind the records until the next read.
 * - `unavailable`: the first read got no usable answer; the page offers
 *   a retry and shows nothing it does not know.
 * - `signed-out`: a 401 arrived; the data is dropped at once and the
 *   authentication state is told, so nothing private outlives a session.
 */
export type ProfileFailure = 'network' | 'inactive' | 'busy' | 'server' | 'unexpected'

export type ProfileState =
  | { status: 'idle'; data: null }
  | { status: 'loading'; data: null }
  | { status: 'ready'; data: ProfileData; refreshing: boolean; stale: boolean }
  | { status: 'unavailable'; data: null; failure: ProfileFailure }
  | { status: 'signed-out'; data: null }

export type ProfileStatus = ProfileState['status']

export type ProfileAction =
  | { type: 'load_started' }
  | { type: 'loaded'; data: ProfileData }
  | { type: 'load_failed'; failure: ProfileFailure }
  | { type: 'education_upserted'; record: EducationRecord }
  | { type: 'education_removed'; id: string }
  | { type: 'experience_upserted'; record: ExperienceRecord }
  | { type: 'experience_removed'; id: string }
  | { type: 'skills_replaced'; skills: readonly SkillRecord[] }
  | { type: 'achievement_upserted'; record: AchievementRecord }
  | { type: 'achievement_removed'; id: string }
  /** The picture summary the backend answered with after an upload or a removal (`null`). */
  | { type: 'picture_changed'; picture: ProfilePicture | null }
  | { type: 'signed_out' }
  | { type: 'reset' }

export const initialProfileState: ProfileState = { status: 'idle', data: null }

/** Replaces the record with the same id, or appends; the list stays ordered by position. */
function upsert<T extends { id: string; position: number }>(list: readonly T[], record: T): T[] {
  const without = list.filter((entry) => entry.id !== record.id)
  return [...without, record].sort((a, b) => a.position - b.position)
}

function remove<T extends { id: string }>(list: readonly T[], id: string): readonly T[] {
  return list.some((entry) => entry.id === id) ? list.filter((entry) => entry.id !== id) : list
}

function withData(state: ProfileState, change: (data: ProfileData) => ProfileData): ProfileState {
  if (state.status !== 'ready') return state
  const data = change(state.data)
  return data === state.data ? state : { ...state, data }
}

export function profileReducer(state: ProfileState, action: ProfileAction): ProfileState {
  switch (action.type) {
    case 'load_started':
      // A profile already on screen stays while it is re-read; anything else shows the loading state.
      return state.status === 'ready' ? (state.refreshing ? state : { ...state, refreshing: true }) : { status: 'loading', data: null }
    case 'loaded':
      return { status: 'ready', data: action.data, refreshing: false, stale: false }
    case 'load_failed':
      // A failed refresh keeps the profile and marks it stale; a failed first read is unavailable.
      return state.status === 'ready' ? { ...state, refreshing: false, stale: true } : { status: 'unavailable', data: null, failure: action.failure }
    case 'education_upserted':
      return withData(state, (data) => ({ ...data, education: upsert(data.education, action.record) }))
    case 'education_removed':
      return withData(state, (data) => {
        const education = remove(data.education, action.id)
        return education === data.education ? data : { ...data, education }
      })
    case 'experience_upserted':
      return withData(state, (data) => ({ ...data, experience: upsert(data.experience, action.record) }))
    case 'experience_removed':
      return withData(state, (data) => {
        const experience = remove(data.experience, action.id)
        return experience === data.experience ? data : { ...data, experience }
      })
    case 'skills_replaced':
      return withData(state, (data) => ({ ...data, skills: [...action.skills].sort((a, b) => a.position - b.position) }))
    case 'achievement_upserted':
      return withData(state, (data) => ({ ...data, achievements: upsert(data.achievements, action.record) }))
    case 'achievement_removed':
      return withData(state, (data) => {
        const achievements = remove(data.achievements, action.id)
        return achievements === data.achievements ? data : { ...data, achievements }
      })
    case 'picture_changed':
      return withData(state, (data) => {
        const current = data.profile.picture
        const same = current === action.picture || (current !== null && action.picture !== null && current.version === action.picture.version && current.updatedAt === action.picture.updatedAt)
        return same ? data : { ...data, profile: { ...data.profile, picture: action.picture } }
      })
    case 'signed_out':
      return { status: 'signed-out', data: null }
    case 'reset':
      return initialProfileState
  }
}
