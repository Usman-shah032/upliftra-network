import { isAccountPicture } from '../auth/api.ts'
import {
  ACHIEVEMENT_KINDS,
  COMPLETION_SECTION_KEYS,
  PROFILE_VISIBILITIES,
  SKILL_LEVELS,
  type AchievementRecord,
  type CompletionSection,
  type CompletionSectionKey,
  type EducationRecord,
  type ExperienceRecord,
  type ProfileCompletion,
  type ProfileData,
  type ProfileHead,
  type ProfilePicture,
  type SkillRecord,
} from './types.ts'

/**
 * Runtime checks of the response contract. A body that does not have the
 * documented shape is reported as an unexpected response by the client
 * rather than rendered: the pages can then rely on the types.
 */

type Rec = Record<string, unknown>

function isRecord(value: unknown): value is Rec {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const isString = (value: unknown): value is string => typeof value === 'string'
const isNullableString = (value: unknown): value is string | null => value === null || typeof value === 'string'
const isInt = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value)
const isNullableInt = (value: unknown): value is number | null => value === null || isInt(value)
const isBool = (value: unknown): value is boolean => typeof value === 'boolean'
const oneOf =
  <T extends string>(words: readonly T[]) =>
  (value: unknown): value is T =>
    typeof value === 'string' && (words as readonly string[]).includes(value)

export const isProfileVisibility = oneOf(PROFILE_VISIBILITIES)
export const isSkillLevel = oneOf(SKILL_LEVELS)
export const isAchievementKind = oneOf(ACHIEVEMENT_KINDS)
export const isCompletionSectionKey = oneOf(COMPLETION_SECTION_KEYS)

export function isProfileHead(value: unknown): value is ProfileHead {
  return (
    isRecord(value) &&
    isString(value['displayName']) &&
    isNullableString(value['headline']) &&
    isNullableString(value['about']) &&
    isNullableString(value['location']) &&
    isProfileVisibility(value['visibility']) &&
    isNullableString(value['updatedAt']) &&
    // Absent is read as `null` by the API client (a backend from before the picture field).
    (value['picture'] === undefined || value['picture'] === null || isAccountPicture(value['picture']))
  )
}

/** The `{ picture }` answer of `PUT /me/picture`. */
export function isPictureResponse(value: unknown): value is { picture: ProfilePicture } {
  return isRecord(value) && isAccountPicture(value['picture'])
}

function hasRecordBase(value: Rec): boolean {
  return isString(value['id']) && isInt(value['position']) && isString(value['createdAt']) && isString(value['updatedAt'])
}

export function isEducationRecord(value: unknown): value is EducationRecord {
  return (
    isRecord(value) &&
    hasRecordBase(value) &&
    isString(value['institution']) &&
    isString(value['qualification']) &&
    isNullableString(value['fieldOfStudy']) &&
    isInt(value['startYear']) &&
    isNullableInt(value['endYear']) &&
    isBool(value['isCurrent']) &&
    isNullableString(value['description'])
  )
}

export function isExperienceRecord(value: unknown): value is ExperienceRecord {
  return (
    isRecord(value) &&
    hasRecordBase(value) &&
    isString(value['organization']) &&
    isString(value['title']) &&
    isNullableString(value['location']) &&
    isInt(value['startYear']) &&
    isInt(value['startMonth']) &&
    isNullableInt(value['endYear']) &&
    isNullableInt(value['endMonth']) &&
    isBool(value['isCurrent']) &&
    isNullableString(value['description'])
  )
}

export function isSkillRecord(value: unknown): value is SkillRecord {
  return isRecord(value) && isString(value['skill']) && (value['level'] === null || isSkillLevel(value['level'])) && isInt(value['position'])
}

export function isAchievementRecord(value: unknown): value is AchievementRecord {
  return (
    isRecord(value) &&
    hasRecordBase(value) &&
    isAchievementKind(value['kind']) &&
    isString(value['title']) &&
    isNullableString(value['issuer']) &&
    isNullableInt(value['issuedYear']) &&
    isNullableInt(value['issuedMonth']) &&
    isNullableString(value['description'])
  )
}

function isCompletionSection(value: unknown): value is CompletionSection {
  return isRecord(value) && isCompletionSectionKey(value['key']) && isInt(value['weight']) && isBool(value['complete'])
}

function isKeyList(value: unknown): value is CompletionSectionKey[] {
  return Array.isArray(value) && value.every(isCompletionSectionKey)
}

export function isProfileCompletion(value: unknown): value is ProfileCompletion {
  return (
    isRecord(value) &&
    isInt(value['percent']) &&
    value['percent'] >= 0 &&
    value['percent'] <= 100 &&
    Array.isArray(value['sections']) &&
    value['sections'].every(isCompletionSection) &&
    isKeyList(value['completed']) &&
    isKeyList(value['missing'])
  )
}

function isListOf<T>(guard: (value: unknown) => value is T) {
  return (value: unknown): value is T[] => Array.isArray(value) && value.every(guard)
}

const isEducationList = isListOf(isEducationRecord)
const isExperienceList = isListOf(isExperienceRecord)
const isSkillList = isListOf(isSkillRecord)
const isAchievementList = isListOf(isAchievementRecord)

export function isProfileData(value: unknown): value is ProfileData {
  return (
    isRecord(value) &&
    isProfileHead(value['profile']) &&
    isEducationList(value['education']) &&
    isExperienceList(value['experience']) &&
    isSkillList(value['skills']) &&
    isAchievementList(value['achievements']) &&
    isProfileCompletion(value['completion'])
  )
}

export { isEducationList, isExperienceList, isSkillList, isAchievementList }
