import type { AccountPicture, AccountRoleName } from '../auth/types.ts'
import type { AchievementRecord, EducationRecord, ExperienceRecord, SkillRecord } from '../profile/types.ts'

/**
 * Types of the member discovery contract (`backend/src/modules/members/router.ts`,
 * `backend/src/members/contracts.ts`, documented in backend/README.md →
 * "Member discovery (Phase 9A)"). Every value is exactly what the backend
 * sends; nothing is invented here. What another member sees of a profile
 * is the same record shapes as the owner's own profile, minus what is the
 * owner's alone (visibility, completion) and minus every account field.
 */

/** Page sizes of the directory, mirroring the backend's `MEMBERS_PAGE`. */
export const MEMBERS_PAGE = {
  defaultLimit: 20,
  maxLimit: 50,
  /** Skills a directory entry carries; the profile carries them all. */
  summarySkills: 8,
} as const

/** One entry of the mentor directory. */
export type MemberSummary = {
  accountId: string
  displayName: string
  headline: string | null
  location: string | null
  /** The first skills by position, at most `MEMBERS_PAGE.summarySkills`. */
  skills: SkillRecord[]
  /** `null` while the member has no picture; the bytes load from `memberPictureUrl`. */
  picture: AccountPicture | null
}

/** `GET /members/mentors`. */
export type MentorDirectoryPage = {
  mentors: MemberSummary[]
  /** The next page's cursor, or `null` on the last page. */
  nextCursor: string | null
}

export type MemberHeader = {
  accountId: string
  displayName: string
  headline: string | null
  about: string | null
  location: string | null
  /** Approved member roles only; a pending or revoked request is never shown to others. */
  roles: AccountRoleName[]
  /** ISO-8601, or `null` until the member's first head write. */
  updatedAt: string | null
  picture: AccountPicture | null
}

/** `GET /members/:accountId/profile`. */
export type MemberProfile = {
  member: MemberHeader
  education: EducationRecord[]
  experience: ExperienceRecord[]
  skills: SkillRecord[]
  achievements: AchievementRecord[]
}

/** Error codes the members routes answer with; the shared codes are the same strings the other modules use. */
export const MEMBERS_ERROR_CODES = {
  authenticationRequired: 'AUTHENTICATION_REQUIRED',
  legalAcceptanceRequired: 'LEGAL_ACCEPTANCE_REQUIRED',
  validationFailed: 'VALIDATION_FAILED',
  rateLimited: 'RATE_LIMITED',
  serverBusy: 'SERVER_BUSY',
  /** The one answer for a missing, private, inactive or malformed member: nothing distinguishes them. */
  memberNotFound: 'MEMBER_NOT_FOUND',
  pictureNotFound: 'PROFILE_PICTURE_NOT_FOUND',
} as const
