import { isAccountPicture } from '../auth/api.ts'
import { ACCOUNT_ROLE_NAMES, type AccountRoleName } from '../auth/types.ts'
import { isAchievementList, isEducationList, isExperienceList, isSkillList } from '../profile/contracts.ts'
import type { MemberHeader, MemberProfile, MemberSummary, MentorDirectoryPage } from './types.ts'

/**
 * Runtime checks of the member discovery contract, like the profile's: a
 * body without the documented shape is reported as an unexpected response
 * by the client rather than rendered.
 */

type Rec = Record<string, unknown>

function isRecord(value: unknown): value is Rec {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const isString = (value: unknown): value is string => typeof value === 'string'
const isNullableString = (value: unknown): value is string | null => value === null || typeof value === 'string'
const isNullablePicture = (value: unknown) => value === null || isAccountPicture(value)
const isRoleName = (value: unknown): value is AccountRoleName => typeof value === 'string' && (ACCOUNT_ROLE_NAMES as readonly string[]).includes(value)

export function isMemberSummary(value: unknown): value is MemberSummary {
  return (
    isRecord(value) &&
    isString(value['accountId']) &&
    isString(value['displayName']) &&
    isNullableString(value['headline']) &&
    isNullableString(value['location']) &&
    isSkillList(value['skills']) &&
    isNullablePicture(value['picture'])
  )
}

export function isMentorDirectoryPage(value: unknown): value is MentorDirectoryPage {
  return isRecord(value) && Array.isArray(value['mentors']) && value['mentors'].every(isMemberSummary) && isNullableString(value['nextCursor'])
}

export function isMemberHeader(value: unknown): value is MemberHeader {
  return (
    isRecord(value) &&
    isString(value['accountId']) &&
    isString(value['displayName']) &&
    isNullableString(value['headline']) &&
    isNullableString(value['about']) &&
    isNullableString(value['location']) &&
    Array.isArray(value['roles']) &&
    value['roles'].every(isRoleName) &&
    isNullableString(value['updatedAt']) &&
    isNullablePicture(value['picture'])
  )
}

export function isMemberProfile(value: unknown): value is MemberProfile {
  return (
    isRecord(value) &&
    isMemberHeader(value['member']) &&
    isEducationList(value['education']) &&
    isExperienceList(value['experience']) &&
    isSkillList(value['skills']) &&
    isAchievementList(value['achievements'])
  )
}
