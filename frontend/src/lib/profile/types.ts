import type { AccountPicture as ProfilePicture } from '../auth/types.ts'

/**
 * Types of the profile API contract (`backend/src/modules/profile/router.ts`,
 * `backend/src/profile/contracts.ts`, documented in backend/README.md →
 * "Profiles"). Every value here is exactly what the backend sends or
 * accepts; nothing is invented on the frontend side. The vocabularies and
 * limits mirror `backend/src/db/constants.ts`, where they are approved.
 */

export const PROFILE_VISIBILITIES = ['private', 'members'] as const
export type ProfileVisibility = (typeof PROFILE_VISIBILITIES)[number]

export const SKILL_LEVELS = ['beginner', 'intermediate', 'advanced', 'expert'] as const
export type SkillLevel = (typeof SKILL_LEVELS)[number]

export const ACHIEVEMENT_KINDS = ['qualification', 'certification', 'award', 'publication', 'other'] as const
export type AchievementKind = (typeof ACHIEVEMENT_KINDS)[number]

/** Section keys of the completion summary, in the backend's order. */
export const COMPLETION_SECTION_KEYS = ['headline', 'about', 'location', 'education', 'experience', 'skills', 'achievements'] as const
export type CompletionSectionKey = (typeof COMPLETION_SECTION_KEYS)[number]

/** Per-account record ceilings; the backend answers `409 PROFILE_LIMIT_REACHED` at them. */
export const PROFILE_RECORD_LIMITS = {
  education: 20,
  experience: 30,
  skills: 50,
  achievements: 30,
} as const

/** Character limits, counted in code points after normalisation. */
export const PROFILE_TEXT_LIMITS = {
  displayName: 120,
  headline: 120,
  about: 2000,
  location: 120,
  /** institution, qualification, field of study, organization, title, issuer */
  name: 160,
  skill: 60,
  educationDescription: 1000,
  experienceDescription: 2000,
  achievementDescription: 1000,
} as const

/** Inclusive year range accepted for education, experience and achievement dates. */
export const PROFILE_YEAR_RANGE = { min: 1900, max: 2100 } as const

/** Skills count as a complete section from this many entries (backend `COMPLETION_SKILLS_THRESHOLD`). */
export const COMPLETION_SKILLS_THRESHOLD = 3

/* ------------------------------------------------------------------------ */
/* Profile picture                                                           */
/* ------------------------------------------------------------------------ */

/** Source types the upload route accepts, by declared type and by content (backend `PROFILE_PICTURE_LIMITS.acceptedContentTypes`). */
export const PICTURE_ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const
export type PictureAcceptedType = (typeof PICTURE_ACCEPTED_TYPES)[number]

/** The upload limits the backend enforces (`PROFILE_PICTURE_LIMITS`); the editor checks them first so most refusals never leave the browser. */
export const PROFILE_PICTURE_LIMITS = {
  /** Largest accepted upload (bytes); the backend answers `413 PAYLOAD_TOO_LARGE` above it. */
  maxUploadBytes: 5 * 1024 * 1024,
  /** Shortest accepted side of the source image (pixels). */
  minSide: 64,
  /** Longest accepted side of the source image (pixels). */
  maxSide: 6000,
  /** Largest accepted source area (pixels). */
  maxPixels: 25_000_000,
  /** Side of the stored square (pixels): what every avatar shows. */
  outputSide: 256,
} as const

/** The stored picture as every answer summarises it; the same shape the account carries. */
export type { ProfilePicture }

/* ------------------------------------------------------------------------ */
/* Responses                                                                 */
/* ------------------------------------------------------------------------ */

export type ProfileHead = {
  displayName: string
  headline: string | null
  about: string | null
  location: string | null
  visibility: ProfileVisibility
  /** ISO-8601, or `null` until the first head write created the row. */
  updatedAt: string | null
  /** `null` while the member has no picture. */
  picture: ProfilePicture | null
}

export type EducationRecord = {
  id: string
  position: number
  institution: string
  qualification: string
  fieldOfStudy: string | null
  startYear: number
  endYear: number | null
  isCurrent: boolean
  description: string | null
  createdAt: string
  updatedAt: string
}

export type ExperienceRecord = {
  id: string
  position: number
  organization: string
  title: string
  location: string | null
  startYear: number
  startMonth: number
  endYear: number | null
  endMonth: number | null
  isCurrent: boolean
  description: string | null
  createdAt: string
  updatedAt: string
}

export type SkillRecord = {
  skill: string
  level: SkillLevel | null
  position: number
}

export type AchievementRecord = {
  id: string
  position: number
  kind: AchievementKind
  title: string
  issuer: string | null
  issuedYear: number | null
  issuedMonth: number | null
  description: string | null
  createdAt: string
  updatedAt: string
}

export type CompletionSection = {
  key: CompletionSectionKey
  weight: number
  complete: boolean
}

/** Computed by the backend from what is persisted; the frontend never recomputes it. */
export type ProfileCompletion = {
  /** Integer, 0 to 100. */
  percent: number
  sections: readonly CompletionSection[]
  completed: readonly CompletionSectionKey[]
  missing: readonly CompletionSectionKey[]
}

/** `GET /me` and `PATCH /me`. */
export type ProfileData = {
  profile: ProfileHead
  education: readonly EducationRecord[]
  experience: readonly ExperienceRecord[]
  skills: readonly SkillRecord[]
  achievements: readonly AchievementRecord[]
  completion: ProfileCompletion
}

/* ------------------------------------------------------------------------ */
/* Requests                                                                  */
/* ------------------------------------------------------------------------ */

/** `PATCH /me`: any subset, at least one field; `null` clears a nullable field. */
export type ProfileHeadPatch = {
  displayName?: string
  headline?: string | null
  about?: string | null
  location?: string | null
  visibility?: ProfileVisibility
}

export type EducationInput = {
  institution: string
  qualification: string
  startYear: number
  fieldOfStudy?: string | null
  endYear?: number | null
  isCurrent?: boolean
  description?: string | null
}

export type EducationPatch = Partial<{
  institution: string
  qualification: string
  fieldOfStudy: string | null
  startYear: number
  endYear: number | null
  isCurrent: boolean
  description: string | null
}>

export type ExperienceInput = {
  organization: string
  title: string
  startYear: number
  startMonth: number
  location?: string | null
  endYear?: number | null
  endMonth?: number | null
  isCurrent?: boolean
  description?: string | null
}

export type ExperiencePatch = Partial<{
  organization: string
  title: string
  location: string | null
  startYear: number
  startMonth: number
  endYear: number | null
  endMonth: number | null
  isCurrent: boolean
  description: string | null
}>

/** One entry of `PUT /me/skills`; positions and keys are server-assigned and never sent. */
export type SkillInput = {
  skill: string
  level?: SkillLevel | null
}

export type AchievementInput = {
  kind: AchievementKind
  title: string
  issuer?: string | null
  issuedYear?: number | null
  issuedMonth?: number | null
  description?: string | null
}

export type AchievementPatch = Partial<{
  kind: AchievementKind
  title: string
  issuer: string | null
  issuedYear: number | null
  issuedMonth: number | null
  description: string | null
}>

/** Error codes the profile pages react to by name. */
export const PROFILE_ERROR_CODES = {
  authenticationRequired: 'AUTHENTICATION_REQUIRED',
  accountInactive: 'ACCOUNT_INACTIVE',
  /** Every profile route in the restricted legal state (Phase 8A.2 step B): the member must accept the current legal documents first. */
  legalAcceptanceRequired: 'LEGAL_ACCEPTANCE_REQUIRED',
  originNotTrusted: 'ORIGIN_NOT_TRUSTED',
  validationFailed: 'VALIDATION_FAILED',
  recordNotFound: 'PROFILE_RECORD_NOT_FOUND',
  limitReached: 'PROFILE_LIMIT_REACHED',
  rateLimited: 'RATE_LIMITED',
  serverBusy: 'SERVER_BUSY',
  /** `PUT /me/picture`: the bytes are not an acceptable image; `details[0]` names the fixed rule at path `picture`. */
  pictureInvalid: 'PROFILE_PICTURE_INVALID',
  /** `GET`/`DELETE /me/picture`: no stored picture (or not this version). */
  pictureNotFound: 'PROFILE_PICTURE_NOT_FOUND',
  /** Any picture route while the backend has no object storage or it does not answer; carries `Retry-After`. */
  storageUnavailable: 'STORAGE_UNAVAILABLE',
  /** `PUT /me/picture` above the upload ceiling. */
  payloadTooLarge: 'PAYLOAD_TOO_LARGE',
  /** `PUT /me/picture` with a content type outside the allowlist or a content-encoded body. */
  unsupportedMediaType: 'UNSUPPORTED_MEDIA_TYPE',
} as const
