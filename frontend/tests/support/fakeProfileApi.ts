import type { ProfileApi } from '../../src/lib/profile/api.ts'
import { ApiError } from '../../src/lib/api/client.ts'
import type { AchievementRecord, EducationRecord, ExperienceRecord, ProfileCompletion, ProfileData, ProfilePicture, SkillRecord } from '../../src/lib/profile/types.ts'

/**
 * Synthetic profile data for the offline tests. Nothing here corresponds
 * to a real person; the shapes are exactly the committed backend contract.
 */

export const emptyCompletion: ProfileCompletion = {
  percent: 0,
  sections: [
    { key: 'headline', weight: 15, complete: false },
    { key: 'about', weight: 20, complete: false },
    { key: 'location', weight: 10, complete: false },
    { key: 'education', weight: 15, complete: false },
    { key: 'experience', weight: 15, complete: false },
    { key: 'skills', weight: 15, complete: false },
    { key: 'achievements', weight: 10, complete: false },
  ],
  completed: [],
  missing: ['headline', 'about', 'location', 'education', 'experience', 'skills', 'achievements'],
}

/** A brand-new account: no `profiles` row yet, so `updatedAt` is null and everything is empty. */
export const emptyProfile: ProfileData = {
  profile: { displayName: 'Test User', headline: null, about: null, location: null, visibility: 'private', updatedAt: null, picture: null },
  education: [],
  experience: [],
  skills: [],
  achievements: [],
  completion: emptyCompletion,
}

export const sampleEducation: EducationRecord = {
  id: '0193f5a0-0000-7000-8000-00000000e001',
  position: 0,
  institution: 'Example University',
  qualification: 'BSc Computer Science',
  fieldOfStudy: 'Computer Science',
  startYear: 2021,
  endYear: null,
  isCurrent: true,
  description: null,
  createdAt: '2026-12-12T10:00:00.000Z',
  updatedAt: '2026-12-12T10:00:00.000Z',
}

export const sampleExperience: ExperienceRecord = {
  id: '0193f5a0-0000-7000-8000-00000000x001',
  position: 0,
  organization: 'Example Labs',
  title: 'Software engineering intern',
  location: 'Karachi, Pakistan',
  startYear: 2025,
  startMonth: 6,
  endYear: 2025,
  endMonth: 8,
  isCurrent: false,
  description: 'Built internal tools.',
  createdAt: '2026-12-12T10:00:00.000Z',
  updatedAt: '2026-12-12T10:00:00.000Z',
}

export const sampleSkills: SkillRecord[] = [
  { skill: 'TypeScript', level: 'advanced', position: 0 },
  { skill: 'Data analysis', level: null, position: 1 },
  { skill: 'Public speaking', level: 'beginner', position: 2 },
]

export const sampleAchievement: AchievementRecord = {
  id: '0193f5a0-0000-7000-8000-00000000a001',
  position: 0,
  kind: 'certification',
  title: 'Cloud Practitioner',
  issuer: 'Example Cloud',
  issuedYear: 2025,
  issuedMonth: 3,
  description: null,
  createdAt: '2026-12-12T10:00:00.000Z',
  updatedAt: '2026-12-12T10:00:00.000Z',
}

export const fullCompletion: ProfileCompletion = {
  percent: 100,
  sections: emptyCompletion.sections.map((section) => ({ ...section, complete: true })),
  completed: ['headline', 'about', 'location', 'education', 'experience', 'skills', 'achievements'],
  missing: [],
}

/** A stored picture as the backend summarises it: a version and a timestamp, nothing about storage. */
export const samplePicture: ProfilePicture = { version: '0123456789abcdef0123456789abcdef', updatedAt: '2026-12-13T09:00:00.000Z' }
export const replacedPicture: ProfilePicture = { version: 'fedcba9876543210fedcba9876543210', updatedAt: '2026-12-15T10:00:00.000Z' }

/** A profile with every section filled, as the backend would answer it. */
export const fullProfile: ProfileData = {
  profile: {
    displayName: 'Test User',
    headline: 'Final-year computer science student',
    about: 'Interested in data and\nsystems.',
    location: 'Karachi, Pakistan',
    visibility: 'private',
    updatedAt: '2026-12-13T08:00:00.000Z',
    picture: samplePicture,
  },
  education: [sampleEducation],
  experience: [sampleExperience],
  skills: sampleSkills,
  achievements: [sampleAchievement],
  completion: fullCompletion,
}

/** The partial case the dashboard reasons about: headline and skills only. */
export const partialProfile: ProfileData = {
  ...emptyProfile,
  profile: { ...emptyProfile.profile, headline: 'Student', updatedAt: '2026-12-13T08:00:00.000Z' },
  skills: sampleSkills,
  completion: {
    percent: 30,
    sections: emptyCompletion.sections.map((section) => ({ ...section, complete: section.key === 'headline' || section.key === 'skills' })),
    completed: ['headline', 'skills'],
    missing: ['about', 'location', 'education', 'experience', 'achievements'],
  },
}

export const profileUnauthenticated = () => new ApiError(401, 'AUTHENTICATION_REQUIRED', 'Sign in to continue.')
export const recordNotFound = () => new ApiError(404, 'PROFILE_RECORD_NOT_FOUND', 'This record does not exist.')
export const validationFailed = (details: Array<{ path: string; message: string }>) =>
  new ApiError(400, 'VALIDATION_FAILED', 'The request is not valid.', { details })
export const limitReached = (section: string, limit: number) =>
  new ApiError(409, 'PROFILE_LIMIT_REACHED', 'The limit has been reached.', { details: [{ path: section, message: `allows at most ${limit} records` }] })
export const pictureNotFound = () => new ApiError(404, 'PROFILE_PICTURE_NOT_FOUND', 'There is no such profile picture.')
export const pictureInvalid = (message: string) =>
  new ApiError(400, 'PROFILE_PICTURE_INVALID', 'The picture could not be accepted.', { details: [{ path: 'picture', message }] })
export const storageUnavailable = (retryAfterSeconds = 30) =>
  new ApiError(503, 'STORAGE_UNAVAILABLE', 'Profile pictures are temporarily unavailable. Try again later.', { retryAfterSeconds })

type Call = { method: keyof ProfileApi; args: unknown[] }

const METHODS: (keyof ProfileApi)[] = [
  'get',
  'updateHead',
  'addEducation',
  'updateEducation',
  'removeEducation',
  'addExperience',
  'updateExperience',
  'removeExperience',
  'replaceSkills',
  'addAchievement',
  'updateAchievement',
  'removeAchievement',
  'uploadPicture',
  'removePicture',
]

/**
 * A profile API client whose every method is a stub the test configures.
 * By default every call rejects, so a test must say what it expects.
 */
export function createFakeProfileApi(overrides: Partial<ProfileApi> = {}) {
  const calls: Call[] = []
  const refuse = (method: keyof ProfileApi) => () => Promise.reject(new Error(`unexpected call: ${method}`))
  const api = {} as ProfileApi
  for (const method of METHODS) {
    const impl = (overrides[method] ?? refuse(method)) as (...args: unknown[]) => Promise<unknown>
    ;(api as unknown as Record<string, unknown>)[method] = (...args: unknown[]) => {
      calls.push({ method, args })
      return impl(...args)
    }
  }
  return { api, calls }
}

export function callsTo(calls: Call[], method: keyof ProfileApi): Call[] {
  return calls.filter((call) => call.method === method)
}

/**
 * A profile API over an in-memory copy of one account's profile, so a
 * re-read after a write answers what the write changed, as the backend
 * does. Positions are assigned like the backend's: next free on insert,
 * gaps closed on delete, `0..n-1` on a skills replacement.
 */
export function createStatefulProfileApi(initial: ProfileData) {
  let data = initial
  const now = '2026-12-15T10:00:00.000Z'
  let counter = 0
  const nextId = (prefix: string) => `${prefix}-${(counter += 1)}`
  const reposition = <T extends { position: number }>(list: readonly T[]): T[] => list.map((entry, index) => ({ ...entry, position: index }))

  const fake = createFakeProfileApi({
    get: async () => data,
    updateHead: async (patch) => {
      const { displayName, ...head } = patch
      data = { ...data, profile: { ...data.profile, ...head, ...(displayName === undefined ? {} : { displayName }), updatedAt: now } }
      return data
    },
    addEducation: async (input) => {
      const record: EducationRecord = {
        id: nextId('edu'),
        position: data.education.length,
        institution: input.institution,
        qualification: input.qualification,
        fieldOfStudy: input.fieldOfStudy ?? null,
        startYear: input.startYear,
        endYear: input.endYear ?? null,
        isCurrent: input.isCurrent ?? false,
        description: input.description ?? null,
        createdAt: now,
        updatedAt: now,
      }
      data = { ...data, education: [...data.education, record] }
      return record
    },
    updateEducation: async (id, patch) => {
      const existing = data.education.find((entry) => entry.id === id)
      if (!existing) throw recordNotFound()
      const record = { ...existing, ...patch, updatedAt: now }
      data = { ...data, education: data.education.map((entry) => (entry.id === id ? record : entry)) }
      return record
    },
    removeEducation: async (id) => {
      if (!data.education.some((entry) => entry.id === id)) throw recordNotFound()
      data = { ...data, education: reposition(data.education.filter((entry) => entry.id !== id)) }
    },
    addExperience: async (input) => {
      const record: ExperienceRecord = {
        id: nextId('exp'),
        position: data.experience.length,
        organization: input.organization,
        title: input.title,
        location: input.location ?? null,
        startYear: input.startYear,
        startMonth: input.startMonth,
        endYear: input.endYear ?? null,
        endMonth: input.endMonth ?? null,
        isCurrent: input.isCurrent ?? false,
        description: input.description ?? null,
        createdAt: now,
        updatedAt: now,
      }
      data = { ...data, experience: [...data.experience, record] }
      return record
    },
    updateExperience: async (id, patch) => {
      const existing = data.experience.find((entry) => entry.id === id)
      if (!existing) throw recordNotFound()
      const record = { ...existing, ...patch, updatedAt: now }
      data = { ...data, experience: data.experience.map((entry) => (entry.id === id ? record : entry)) }
      return record
    },
    removeExperience: async (id) => {
      if (!data.experience.some((entry) => entry.id === id)) throw recordNotFound()
      data = { ...data, experience: reposition(data.experience.filter((entry) => entry.id !== id)) }
    },
    replaceSkills: async (skills) => {
      const list: SkillRecord[] = skills.map((entry, index) => ({ skill: entry.skill, level: entry.level ?? null, position: index }))
      data = { ...data, skills: list }
      return list
    },
    addAchievement: async (input) => {
      const record: AchievementRecord = {
        id: nextId('ach'),
        position: data.achievements.length,
        kind: input.kind,
        title: input.title,
        issuer: input.issuer ?? null,
        issuedYear: input.issuedYear ?? null,
        issuedMonth: input.issuedMonth ?? null,
        description: input.description ?? null,
        createdAt: now,
        updatedAt: now,
      }
      data = { ...data, achievements: [...data.achievements, record] }
      return record
    },
    updateAchievement: async (id, patch) => {
      const existing = data.achievements.find((entry) => entry.id === id)
      if (!existing) throw recordNotFound()
      const record = { ...existing, ...patch, updatedAt: now }
      data = { ...data, achievements: data.achievements.map((entry) => (entry.id === id ? record : entry)) }
      return record
    },
    removeAchievement: async (id) => {
      if (!data.achievements.some((entry) => entry.id === id)) throw recordNotFound()
      data = { ...data, achievements: reposition(data.achievements.filter((entry) => entry.id !== id)) }
    },
    uploadPicture: async () => {
      // A fresh version per upload, as the backend assigns one; the bytes are never kept.
      const picture: ProfilePicture = { version: (counter += 1).toString(16).padStart(32, '0'), updatedAt: now }
      data = { ...data, profile: { ...data.profile, picture } }
      return picture
    },
    removePicture: async () => {
      if (data.profile.picture === null) throw pictureNotFound()
      data = { ...data, profile: { ...data.profile, picture: null } }
    },
  })
  return { ...fake, current: () => data }
}
