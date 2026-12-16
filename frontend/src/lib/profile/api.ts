import { createJsonClient, unexpectedResponse, type FetchLike } from '../api/client.ts'
import { isAchievementRecord, isEducationRecord, isExperienceRecord, isPictureResponse, isProfileData, isSkillList } from './contracts.ts'
import type {
  AchievementInput,
  AchievementPatch,
  AchievementRecord,
  EducationInput,
  EducationPatch,
  EducationRecord,
  ExperienceInput,
  ExperiencePatch,
  ExperienceRecord,
  ProfileData,
  ProfileHeadPatch,
  ProfilePicture,
  SkillInput,
  SkillRecord,
} from './types.ts'

/**
 * Typed client for `/api/v1/profile`: the twelve committed JSON routes
 * and the two picture mutations (`PUT` and `DELETE /me/picture`), no
 * others; the picture bytes themselves are loaded by `<img>` from
 * `GET /me/picture?v=` (see picture.ts), never through this client. Same-origin relative URLs and the cookie session, through the
 * shared JSON client; every answer is checked against the response
 * contract before it is returned. Record identifiers travel in the path
 * exactly as the backend issued them (URL-encoded defensively). No profile
 * data is cached anywhere outside the controller's memory.
 */

export const PROFILE_API_BASE = '/api/v1/profile'

export type ProfileApiOptions = {
  fetch?: FetchLike
  baseUrl?: string
}

export type ProfileApi = {
  /** `GET /me` */
  get(signal?: AbortSignal): Promise<ProfileData>
  /** `PATCH /me`; answers like `GET`. */
  updateHead(patch: ProfileHeadPatch, signal?: AbortSignal): Promise<ProfileData>
  /** `POST /me/education` → 201 `{ education }` */
  addEducation(input: EducationInput, signal?: AbortSignal): Promise<EducationRecord>
  /** `PATCH /me/education/:id` → 200 `{ education }` */
  updateEducation(id: string, patch: EducationPatch, signal?: AbortSignal): Promise<EducationRecord>
  /** `DELETE /me/education/:id` → 204 */
  removeEducation(id: string, signal?: AbortSignal): Promise<void>
  /** `POST /me/experience` → 201 `{ experience }` */
  addExperience(input: ExperienceInput, signal?: AbortSignal): Promise<ExperienceRecord>
  /** `PATCH /me/experience/:id` → 200 `{ experience }` */
  updateExperience(id: string, patch: ExperiencePatch, signal?: AbortSignal): Promise<ExperienceRecord>
  /** `DELETE /me/experience/:id` → 204 */
  removeExperience(id: string, signal?: AbortSignal): Promise<void>
  /** `PUT /me/skills` → 200 `{ skills }`; the whole list, atomically replaced. */
  replaceSkills(skills: readonly SkillInput[], signal?: AbortSignal): Promise<SkillRecord[]>
  /** `POST /me/achievements` → 201 `{ achievement }` */
  addAchievement(input: AchievementInput, signal?: AbortSignal): Promise<AchievementRecord>
  /** `PATCH /me/achievements/:id` → 200 `{ achievement }` */
  updateAchievement(id: string, patch: AchievementPatch, signal?: AbortSignal): Promise<AchievementRecord>
  /** `DELETE /me/achievements/:id` → 204 */
  removeAchievement(id: string, signal?: AbortSignal): Promise<void>
  /**
   * `PUT /me/picture` with the file's bytes as the whole body and its type
   * as `Content-Type` → 200 `{ picture }`: the stored version the backend
   * assigned, which is the only thing ever shown as saved.
   */
  uploadPicture(file: Blob, signal?: AbortSignal): Promise<ProfilePicture>
  /** `DELETE /me/picture` → 204 */
  removePicture(signal?: AbortSignal): Promise<void>
}

export function createProfileApi({ fetch: fetchImpl, baseUrl = PROFILE_API_BASE }: ProfileApiOptions = {}): ProfileApi {
  const { request, upload } = createJsonClient(baseUrl, fetchImpl)

  const idPath = (section: string, id: string) => `/me/${section}/${encodeURIComponent(id)}`

  function asProfile(value: unknown): ProfileData {
    if (!isProfileData(value)) throw unexpectedResponse(200)
    // A head without the picture field (a backend from before it) is read as "no picture".
    return value.profile.picture === undefined ? { ...value, profile: { ...value.profile, picture: null } } : value
  }

  function wrapped<T>(value: unknown, key: string, guard: (candidate: unknown) => candidate is T, status: number): T {
    const record = value as Record<string, unknown> | undefined
    const inner = record && typeof record === 'object' ? record[key] : undefined
    if (!guard(inner)) throw unexpectedResponse(status)
    return inner
  }

  function asSkillList(value: unknown): SkillRecord[] {
    return wrapped(value, 'skills', isSkillList, 200)
  }

  /** `level` is sent explicitly (`null` for none) and nothing else: no position, no key. */
  function skillBody(skills: readonly SkillInput[]) {
    return { skills: skills.map((entry) => ({ skill: entry.skill, level: entry.level ?? null })) }
  }

  return {
    async get(signal) {
      return asProfile(await request('/me', { method: 'GET', signal }))
    },
    async updateHead(patch, signal) {
      return asProfile(await request('/me', { method: 'PATCH', body: patch, signal }))
    },
    async addEducation(input, signal) {
      return wrapped(await request('/me/education', { method: 'POST', body: input, signal }), 'education', isEducationRecord, 201)
    },
    async updateEducation(id, patch, signal) {
      return wrapped(await request(idPath('education', id), { method: 'PATCH', body: patch, signal }), 'education', isEducationRecord, 200)
    },
    async removeEducation(id, signal) {
      await request(idPath('education', id), { method: 'DELETE', signal })
    },
    async addExperience(input, signal) {
      return wrapped(await request('/me/experience', { method: 'POST', body: input, signal }), 'experience', isExperienceRecord, 201)
    },
    async updateExperience(id, patch, signal) {
      return wrapped(await request(idPath('experience', id), { method: 'PATCH', body: patch, signal }), 'experience', isExperienceRecord, 200)
    },
    async removeExperience(id, signal) {
      await request(idPath('experience', id), { method: 'DELETE', signal })
    },
    async replaceSkills(skills, signal) {
      return asSkillList(await request('/me/skills', { method: 'PUT', body: skillBody(skills), signal }))
    },
    async addAchievement(input, signal) {
      return wrapped(await request('/me/achievements', { method: 'POST', body: input, signal }), 'achievement', isAchievementRecord, 201)
    },
    async updateAchievement(id, patch, signal) {
      return wrapped(
        await request(idPath('achievements', id), { method: 'PATCH', body: patch, signal }),
        'achievement',
        isAchievementRecord,
        200,
      )
    },
    async removeAchievement(id, signal) {
      await request(idPath('achievements', id), { method: 'DELETE', signal })
    },
    async uploadPicture(file, signal) {
      const answer = await upload('/me/picture', { method: 'PUT', body: file, contentType: file.type, signal })
      if (!isPictureResponse(answer)) throw unexpectedResponse(200)
      return answer.picture
    },
    async removePicture(signal) {
      await request('/me/picture', { method: 'DELETE', signal })
    },
  }
}

/** The application's client, bound to the browser's `fetch` at call time so tests can replace it. */
export const profileApi: ProfileApi = createProfileApi()
