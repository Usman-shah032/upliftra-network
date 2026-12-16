import type { AchievementKind, ProfileVisibility, SkillLevel } from '../db/constants.js'

/**
 * Domain records and canonical inputs of the profile module. Records mirror
 * the rows of migration 0008 (camel-cased); inputs are what the validation
 * layer produces and the store consumes: already trimmed, normalised and
 * bounded, with `null` for an absent optional value (never an empty string).
 *
 * `displayName` is not a profile column. It stays canonical in `accounts`
 * and is read and written there; the aggregate carries it for convenience.
 */

export interface ProfileHeadRecord {
  readonly accountId: string
  readonly headline: string | null
  readonly about: string | null
  readonly location: string | null
  readonly visibility: ProfileVisibility
  readonly createdAt: Date
  readonly updatedAt: Date
}

export interface EducationRecord {
  readonly id: string
  readonly accountId: string
  readonly position: number
  readonly institution: string
  readonly qualification: string
  readonly fieldOfStudy: string | null
  readonly startYear: number
  readonly endYear: number | null
  readonly isCurrent: boolean
  readonly description: string | null
  readonly createdAt: Date
  readonly updatedAt: Date
}

export interface ExperienceRecord {
  readonly id: string
  readonly accountId: string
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
  readonly createdAt: Date
  readonly updatedAt: Date
}

export interface SkillRecord {
  readonly accountId: string
  readonly skillKey: string
  readonly skill: string
  readonly level: SkillLevel | null
  readonly position: number
  readonly createdAt: Date
}

export interface AchievementRecord {
  readonly id: string
  readonly accountId: string
  readonly position: number
  readonly kind: AchievementKind
  readonly title: string
  readonly issuer: string | null
  readonly issuedYear: number | null
  readonly issuedMonth: number | null
  readonly description: string | null
  readonly createdAt: Date
  readonly updatedAt: Date
}

/**
 * The stored profile picture of one account (migration 0009): the private
 * object it names, its immutable random version and the facts of the stored
 * derivative. The bytes live in object storage, never here.
 */
export interface ProfilePictureRecord {
  readonly accountId: string
  readonly version: string
  readonly objectKey: string
  readonly contentType: string
  readonly byteSize: number
  readonly width: number
  readonly height: number
  readonly createdAt: Date
  readonly updatedAt: Date
}

/** What a replacement writes: the new object (already stored) and its facts. */
export interface ProfilePictureInput {
  readonly version: string
  readonly objectKey: string
  readonly contentType: string
  readonly byteSize: number
  readonly width: number
  readonly height: number
}

/** Everything stored for one account. `profile` is absent until the first head write. */
export interface ProfileAggregate {
  readonly profile: ProfileHeadRecord | undefined
  readonly education: readonly EducationRecord[]
  readonly experience: readonly ExperienceRecord[]
  readonly skills: readonly SkillRecord[]
  readonly achievements: readonly AchievementRecord[]
}

/* ------------------------------------------------------------------------ */
/* Canonical inputs                                                          */
/* ------------------------------------------------------------------------ */

/** `undefined` leaves a field unchanged; `null` clears an optional one. */
export interface ProfilePatch {
  readonly displayName?: string
  readonly headline?: string | null
  readonly about?: string | null
  readonly location?: string | null
  readonly visibility?: ProfileVisibility
}

export interface EducationInput {
  readonly institution: string
  readonly qualification: string
  readonly fieldOfStudy: string | null
  readonly startYear: number
  readonly endYear: number | null
  readonly isCurrent: boolean
  readonly description: string | null
}

export type EducationPatch = Partial<EducationInput>

export interface ExperienceInput {
  readonly organization: string
  readonly title: string
  readonly location: string | null
  readonly startYear: number
  readonly startMonth: number
  readonly endYear: number | null
  readonly endMonth: number | null
  readonly isCurrent: boolean
  readonly description: string | null
}

export type ExperiencePatch = Partial<ExperienceInput>

export interface AchievementInput {
  readonly kind: AchievementKind
  readonly title: string
  readonly issuer: string | null
  readonly issuedYear: number | null
  readonly issuedMonth: number | null
  readonly description: string | null
}

export type AchievementPatch = Partial<AchievementInput>

/** One skill after normalisation: the display label, its derived canonical key, an optional level. */
export interface SkillInput {
  readonly skill: string
  readonly skillKey: string
  readonly level: SkillLevel | null
}

/** A year and a month (1-12), the resolution of every profile date. */
export interface CalendarMonth {
  readonly year: number
  readonly month: number
}
