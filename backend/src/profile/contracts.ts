import type { AchievementKind, ProfileVisibility, SkillLevel } from '../db/constants.js'
import type { ProfileCompletion } from './completion.js'
import type { AchievementRecord, EducationRecord, ExperienceRecord, ProfileAggregate, ProfilePictureRecord, SkillRecord } from './types.js'

/**
 * Response contracts of `/api/v1/profile`. Every timestamp is ISO-8601.
 * Nothing here carries authentication or administrative data: no e-mail,
 * status, category, roles, legal versions, session or account identifier.
 */

/**
 * The browser's view of a stored picture: the version to request from
 * `GET /profile/me/picture?v=<version>` and when it was stored. Never the
 * object key, the bucket, a URL or any storage detail.
 */
export interface PublicPicture {
  readonly version: string
  readonly updatedAt: string
}

export interface PublicProfile {
  readonly displayName: string
  readonly headline: string | null
  readonly about: string | null
  readonly location: string | null
  readonly visibility: ProfileVisibility
  /** `null` until the first head write created the row. */
  readonly updatedAt: string | null
  /** `null` when the member has no picture. */
  readonly picture: PublicPicture | null
}

export interface PublicEducation {
  readonly id: string
  readonly position: number
  readonly institution: string
  readonly qualification: string
  readonly fieldOfStudy: string | null
  readonly startYear: number
  readonly endYear: number | null
  readonly isCurrent: boolean
  readonly description: string | null
  readonly createdAt: string
  readonly updatedAt: string
}

export interface PublicExperience {
  readonly id: string
  readonly position: number
  readonly organization: string
  readonly title: string
  readonly location: string | null
  readonly startYear: number
  readonly startMonth: number
  readonly endYear: number | null
  readonly endMonth: number | null
  readonly isCurrent: boolean
  readonly description: string | null
  readonly createdAt: string
  readonly updatedAt: string
}

export interface PublicSkill {
  readonly skill: string
  readonly level: SkillLevel | null
  readonly position: number
}

export interface PublicAchievement {
  readonly id: string
  readonly position: number
  readonly kind: AchievementKind
  readonly title: string
  readonly issuer: string | null
  readonly issuedYear: number | null
  readonly issuedMonth: number | null
  readonly description: string | null
  readonly createdAt: string
  readonly updatedAt: string
}

/** `GET /profile/me` and `PATCH /profile/me`. */
export interface ProfileResponse {
  readonly profile: PublicProfile
  readonly education: readonly PublicEducation[]
  readonly experience: readonly PublicExperience[]
  readonly skills: readonly PublicSkill[]
  readonly achievements: readonly PublicAchievement[]
  readonly completion: ProfileCompletion
}

export function publicEducation(record: EducationRecord): PublicEducation {
  return {
    id: record.id,
    position: record.position,
    institution: record.institution,
    qualification: record.qualification,
    fieldOfStudy: record.fieldOfStudy,
    startYear: record.startYear,
    endYear: record.endYear,
    isCurrent: record.isCurrent,
    description: record.description,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  }
}

export function publicExperience(record: ExperienceRecord): PublicExperience {
  return {
    id: record.id,
    position: record.position,
    organization: record.organization,
    title: record.title,
    location: record.location,
    startYear: record.startYear,
    startMonth: record.startMonth,
    endYear: record.endYear,
    endMonth: record.endMonth,
    isCurrent: record.isCurrent,
    description: record.description,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  }
}

/** The canonical key is an internal value; only the label, level and order are shown. */
export function publicSkill(record: SkillRecord): PublicSkill {
  return { skill: record.skill, level: record.level, position: record.position }
}

export function publicAchievement(record: AchievementRecord): PublicAchievement {
  return {
    id: record.id,
    position: record.position,
    kind: record.kind,
    title: record.title,
    issuer: record.issuer,
    issuedYear: record.issuedYear,
    issuedMonth: record.issuedMonth,
    description: record.description,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  }
}

export function publicPicture(record: ProfilePictureRecord | undefined): PublicPicture | null {
  return record ? { version: record.version, updatedAt: record.updatedAt.toISOString() } : null
}

export function publicProfileResponse(displayName: string, aggregate: ProfileAggregate, completion: ProfileCompletion, picture?: ProfilePictureRecord): ProfileResponse {
  const head = aggregate.profile
  return {
    profile: {
      displayName,
      headline: head?.headline ?? null,
      about: head?.about ?? null,
      location: head?.location ?? null,
      visibility: head?.visibility ?? 'private',
      updatedAt: head ? head.updatedAt.toISOString() : null,
      picture: publicPicture(picture),
    },
    education: aggregate.education.map(publicEducation),
    experience: aggregate.experience.map(publicExperience),
    skills: aggregate.skills.map(publicSkill),
    achievements: aggregate.achievements.map(publicAchievement),
    completion,
  }
}
