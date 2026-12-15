import { ApiError, NetworkError, isAbortError } from '../api/client.ts'
import { createSequence } from '../auth/state.ts'
import type { ProfileApi } from './api.ts'
import { isRecordNotFound, isSessionEnded } from './errors.ts'
import { initialProfileState, profileReducer, type ProfileAction, type ProfileFailure, type ProfileState } from './state.ts'
import {
  PROFILE_ERROR_CODES,
  type AchievementInput,
  type AchievementPatch,
  type AchievementRecord,
  type EducationInput,
  type EducationPatch,
  type EducationRecord,
  type ExperienceInput,
  type ExperiencePatch,
  type ExperienceRecord,
  type ProfileData,
  type ProfileHeadPatch,
  type SkillInput,
  type SkillRecord,
} from './types.ts'

/**
 * The profile state machine without React: it owns the state of one
 * account's profile, talks to the API client and tells subscribers when
 * something changed. The provider is a thin bridge, so every transition
 * is tested in plain Node.
 *
 * Rules the controller enforces for every page:
 * - Nothing is shown as saved before the backend answered: a change is
 *   applied from the backend's own answer, never from the request.
 * - A child change (education, experience, skills, achievements) applies
 *   the returned record at once and then re-reads the whole profile, so the
 *   completion summary, which only `GET /me` carries, follows the records.
 * - Every read takes a ticket; a read that started before a later change
 *   or read is discarded when it answers, so an old answer never
 *   overwrites newer data.
 * - A 401 drops the data immediately and reports the ended session.
 * - `reset()` and `dispose()` drop everything; the provider calls them on
 *   logout and on an account change, so no profile outlives its session.
 */
export type ProfileController = {
  getState(): ProfileState
  subscribe(listener: () => void): () => void
  /** `GET /me`; safe to call again, a newer call cancels an older one. */
  load(): Promise<void>
  /** `PATCH /me`; returns and publishes the full profile the backend answered with. */
  updateHead(patch: ProfileHeadPatch): Promise<ProfileData>
  addEducation(input: EducationInput): Promise<EducationRecord>
  updateEducation(id: string, patch: EducationPatch): Promise<EducationRecord>
  removeEducation(id: string): Promise<void>
  addExperience(input: ExperienceInput): Promise<ExperienceRecord>
  updateExperience(id: string, patch: ExperiencePatch): Promise<ExperienceRecord>
  removeExperience(id: string): Promise<void>
  /** `PUT /me/skills`: the whole list, replaced atomically. */
  replaceSkills(skills: readonly SkillInput[]): Promise<SkillRecord[]>
  addAchievement(input: AchievementInput): Promise<AchievementRecord>
  updateAchievement(id: string, patch: AchievementPatch): Promise<AchievementRecord>
  removeAchievement(id: string): Promise<void>
  /** Drops everything and returns to `idle`; later answers are ignored. */
  reset(): void
  /** Cancels any read in flight; later answers are ignored. */
  dispose(): void
}

export type ProfileControllerOptions = {
  /** Called once when a request answers 401: the session is gone and the caller (the auth state) must know. */
  onSessionEnded?: () => void
  /** How long `GET /me` may take before the read counts as failed. */
  loadTimeoutMs?: number
}

export const DEFAULT_LOAD_TIMEOUT_MS = 15_000

function classify(error: unknown): ProfileFailure {
  if (error instanceof NetworkError) return 'network'
  // The controller's own timeout aborts with a TimeoutError: the server did not answer in time.
  if (error instanceof Error && error.name === 'TimeoutError') return 'network'
  if (!(error instanceof ApiError)) return 'unexpected'
  if (error.code === PROFILE_ERROR_CODES.accountInactive) return 'inactive'
  if (error.code === PROFILE_ERROR_CODES.rateLimited || error.code === PROFILE_ERROR_CODES.serverBusy) return 'busy'
  return error.status >= 500 ? 'server' : 'unexpected'
}

export function createProfileController(api: ProfileApi, { onSessionEnded, loadTimeoutMs = DEFAULT_LOAD_TIMEOUT_MS }: ProfileControllerOptions = {}): ProfileController {
  let state: ProfileState = initialProfileState
  const listeners = new Set<() => void>()
  const sequence = createSequence()
  let loadController: AbortController | null = null
  let disposed = false

  function dispatch(action: ProfileAction) {
    const next = profileReducer(state, action)
    if (next === state) return
    state = next
    for (const listener of listeners) listener()
  }

  function cancelLoad() {
    loadController?.abort()
    loadController = null
  }

  function sessionEnded() {
    cancelLoad()
    sequence.next()
    dispatch({ type: 'signed_out' })
    onSessionEnded?.()
  }

  async function load() {
    if (disposed) return
    cancelLoad()
    const controller = new AbortController()
    loadController = controller
    const ticket = sequence.next()
    const timer = setTimeout(() => controller.abort(new DOMException('The profile read timed out.', 'TimeoutError')), loadTimeoutMs)
    dispatch({ type: 'load_started' })
    try {
      const data = await api.get(controller.signal)
      if (!sequence.isCurrent(ticket)) return
      dispatch({ type: 'loaded', data })
    } catch (error) {
      if (isAbortError(error) || !sequence.isCurrent(ticket)) return
      if (isSessionEnded(error)) sessionEnded()
      else dispatch({ type: 'load_failed', failure: classify(error) })
    } finally {
      clearTimeout(timer)
      if (loadController === controller) loadController = null
    }
  }

  /**
   * Runs one write. On success the answer is applied, every read that
   * started earlier is made stale, and the profile is re-read for the
   * completion summary. On a 404 the record is dropped locally (someone
   * already removed it) and the profile re-read before the error is passed
   * on. On a 401 the session is reported as ended.
   */
  async function write<T>(call: () => Promise<T>, apply: (result: T) => ProfileAction | null, removedId?: { id: string; type: ProfileAction['type'] }): Promise<T> {
    if (disposed) throw new Error('The profile controller was disposed.')
    let result: T
    try {
      result = await call()
    } catch (error) {
      if (isSessionEnded(error)) sessionEnded()
      else if (removedId !== undefined && isRecordNotFound(error)) {
        dispatch({ type: removedId.type, id: removedId.id } as ProfileAction)
        void load()
      }
      throw error
    }
    if (disposed) return result
    sequence.next()
    const action = apply(result)
    if (action !== null) dispatch(action)
    return result
  }

  async function writeAndRefresh<T>(call: () => Promise<T>, apply: (result: T) => ProfileAction | null, removedId?: { id: string; type: ProfileAction['type'] }): Promise<T> {
    const result = await write(call, apply, removedId)
    if (!disposed) void load()
    return result
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    load,
    updateHead: (patch) => write(() => api.updateHead(patch), (data) => ({ type: 'loaded', data })),
    addEducation: (input) => writeAndRefresh(() => api.addEducation(input), (record) => ({ type: 'education_upserted', record })),
    updateEducation: (id, patch) =>
      writeAndRefresh(() => api.updateEducation(id, patch), (record) => ({ type: 'education_upserted', record }), { id, type: 'education_removed' }),
    removeEducation: (id) => writeAndRefresh(() => api.removeEducation(id), () => ({ type: 'education_removed', id }), { id, type: 'education_removed' }),
    addExperience: (input) => writeAndRefresh(() => api.addExperience(input), (record) => ({ type: 'experience_upserted', record })),
    updateExperience: (id, patch) =>
      writeAndRefresh(() => api.updateExperience(id, patch), (record) => ({ type: 'experience_upserted', record }), { id, type: 'experience_removed' }),
    removeExperience: (id) =>
      writeAndRefresh(() => api.removeExperience(id), () => ({ type: 'experience_removed', id }), { id, type: 'experience_removed' }),
    replaceSkills: (skills) => writeAndRefresh(() => api.replaceSkills(skills), (list) => ({ type: 'skills_replaced', skills: list })),
    addAchievement: (input) => writeAndRefresh(() => api.addAchievement(input), (record) => ({ type: 'achievement_upserted', record })),
    updateAchievement: (id, patch) =>
      writeAndRefresh(() => api.updateAchievement(id, patch), (record) => ({ type: 'achievement_upserted', record }), { id, type: 'achievement_removed' }),
    removeAchievement: (id) =>
      writeAndRefresh(() => api.removeAchievement(id), () => ({ type: 'achievement_removed', id }), { id, type: 'achievement_removed' }),
    reset() {
      cancelLoad()
      sequence.next()
      dispatch({ type: 'reset' })
    },
    dispose() {
      disposed = true
      cancelLoad()
      sequence.next()
    },
  }
}
