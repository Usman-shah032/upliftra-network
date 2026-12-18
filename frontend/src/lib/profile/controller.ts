import { ApiError, NetworkError, isAbortError } from '../api/client.ts'
import { createSequence } from '../auth/state.ts'
import type { ProfileApi } from './api.ts'
import { isLegalAcceptanceRequired, isPictureNotFound, isRecordNotFound, isSessionEnded } from './errors.ts'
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
  type ProfilePicture,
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
 * - A picture change is applied from the backend's answer alone and then
 *   reported through `onPictureChanged`, so the account summary the
 *   navigation shows follows the same answer; a read that was already in
 *   flight when the change was made is discarded when it answers, so an
 *   older picture can never overwrite a newer one.
 * - A 401 drops the data immediately and reports the ended session.
 * - `detach()` cancels the read in flight and blocks every late answer;
 *   the next `load()` attaches the controller again. The provider's effect
 *   calls `detach()` in its cleanup and `load()` in its setup, so React's
 *   development replay of that effect (setup, cleanup, setup) ends with a
 *   live read, and a provider that is gone for good (logout, another
 *   account) leaves a controller that applies nothing and reports nothing.
 * - `reset()` drops everything and returns to `idle`.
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
  /** `PUT /me/picture`; publishes and returns the stored version the backend answered with. */
  uploadPicture(file: Blob): Promise<ProfilePicture>
  /** `DELETE /me/picture`; a picture that is already gone (404) is cleared locally and the profile re-read before the error is passed on. */
  removePicture(): Promise<void>
  /** Drops everything and returns to `idle`; later answers are ignored. */
  reset(): void
  /**
   * Cancels any read in flight and ignores every answer that is still on
   * its way, reads and writes alike; a read that was cancelled before it
   * answered leaves `idle`, never `loading`. Reversible: the next `load()`
   * attaches the controller again.
   */
  detach(): void
}

export type ProfileControllerOptions = {
  /** Called once when a request answers 401: the session is gone and the caller (the auth state) must know. */
  onSessionEnded?: () => void
  /**
   * Called when a request answers `403 LEGAL_ACCEPTANCE_REQUIRED`: the
   * member must accept the current legal documents before any profile
   * route answers. The caller (the auth state) drops its standing so the
   * legal guard sends the person to accept; the session is kept.
   */
  onLegalAcceptanceRequired?: () => void
  /**
   * Called with the picture summary a backend answer carried whenever it
   * differs from what this controller last reported: after an upload or a
   * removal, and after a read that found a different picture (changed from
   * another session). The caller publishes it to the account summary.
   */
  onPictureChanged?: (picture: ProfilePicture | null) => void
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

const samePicture = (a: ProfilePicture | null, b: ProfilePicture | null) => a === b || (a !== null && b !== null && a.version === b.version && a.updatedAt === b.updatedAt)

export function createProfileController(
  api: ProfileApi,
  { onSessionEnded, onLegalAcceptanceRequired, onPictureChanged, loadTimeoutMs = DEFAULT_LOAD_TIMEOUT_MS }: ProfileControllerOptions = {},
): ProfileController {
  let state: ProfileState = initialProfileState
  const listeners = new Set<() => void>()
  const sequence = createSequence()
  let loadController: AbortController | null = null
  // Set by detach(), cleared by load(). While set, nothing that answers is
  // applied or reported: the provider that owned this controller is gone,
  // or is between a cleanup and the setup that follows it.
  let detached = false
  // The last picture summary reported through onPictureChanged, so the
  // account summary is told once per change and never of a value it has.
  let reportedPicture: ProfilePicture | null | undefined

  function reportPicture(picture: ProfilePicture | null) {
    if (reportedPicture !== undefined && samePicture(reportedPicture, picture)) return
    reportedPicture = picture
    onPictureChanged?.(picture)
  }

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
    detached = false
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
      reportPicture(data.profile.picture)
    } catch (error) {
      if (isAbortError(error) || !sequence.isCurrent(ticket)) return
      if (isSessionEnded(error)) sessionEnded()
      else {
        dispatch({ type: 'load_failed', failure: classify(error) })
        if (isLegalAcceptanceRequired(error)) onLegalAcceptanceRequired?.()
      }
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
  async function write<T>(call: () => Promise<T>, apply: (result: T) => ProfileAction | null, gone?: { matches: (error: unknown) => boolean; action: ProfileAction }): Promise<T> {
    if (detached) throw new Error('The profile controller is detached.')
    let result: T
    try {
      result = await call()
    } catch (error) {
      // A detached controller reports nothing: a 401 that answers after a
      // logout must not end the session that may have started since.
      if (detached) throw error
      if (isSessionEnded(error)) sessionEnded()
      else if (isLegalAcceptanceRequired(error)) onLegalAcceptanceRequired?.()
      else if (gone !== undefined && gone.matches(error)) {
        dispatch(gone.action)
        void load()
      }
      throw error
    }
    if (detached) return result
    sequence.next()
    const action = apply(result)
    if (action !== null) dispatch(action)
    return result
  }

  async function writeAndRefresh<T>(call: () => Promise<T>, apply: (result: T) => ProfileAction | null, removedId?: { id: string; type: ProfileAction['type'] }): Promise<T> {
    const gone = removedId === undefined ? undefined : { matches: isRecordNotFound, action: { type: removedId.type, id: removedId.id } as ProfileAction }
    const result = await write(call, apply, gone)
    if (!detached) void load()
    return result
  }

  /** A picture write: applied from the answer, then reported to the account summary. */
  async function writePicture<T>(call: () => Promise<T>, pictureOf: (result: T) => ProfilePicture | null, gone?: boolean): Promise<T> {
    const result = await write(call, (value) => ({ type: 'picture_changed', picture: pictureOf(value) }), gone ? { matches: isPictureNotFound, action: { type: 'picture_changed', picture: null } } : undefined)
    if (!detached) reportPicture(pictureOf(result))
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
    uploadPicture: (file) => writePicture(() => api.uploadPicture(file), (picture) => picture),
    removePicture: () => writePicture(() => api.removePicture(), () => null, true),
    reset() {
      cancelLoad()
      sequence.next()
      dispatch({ type: 'reset' })
    },
    detach() {
      detached = true
      cancelLoad()
      sequence.next()
      // The cancelled read will never answer, so `loading` would be a lie.
      if (state.status === 'loading') dispatch({ type: 'reset' })
    },
  }
}
