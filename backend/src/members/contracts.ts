import type { AccountRoleName } from '../db/constants.js'
import {
  publicAchievement,
  publicEducation,
  publicExperience,
  publicPicture,
  publicSkill,
  type PublicAchievement,
  type PublicEducation,
  type PublicExperience,
  type PublicPicture,
  type PublicSkill,
} from '../profile/contracts.js'
import type { MemberProfileView, MentorDirectoryPage } from './service.js'
import type { MentorListItem } from './store.js'

/**
 * Response contracts of `/api/v1/members`. What another member sees of a
 * profile: the same record shapes as the owner's own profile, minus what is
 * the owner's alone (the visibility preference, the completion score) and
 * minus everything that is account data (e-mail, status, category, legal
 * versions, sessions, role requests). `accountId` is the public handle of a
 * member; it is the path parameter of the profile and picture routes.
 */

export interface MemberSummary {
  readonly accountId: string
  readonly displayName: string
  readonly headline: string | null
  readonly location: string | null
  /** The first skills by position (`MEMBERS_PAGE.summarySkills`); the profile carries them all. */
  readonly skills: readonly PublicSkill[]
  readonly picture: PublicPicture | null
}

/** `GET /members/mentors`. */
export interface MentorDirectoryResponse {
  readonly mentors: readonly MemberSummary[]
  /** Pass as `?cursor=` for the next page; `null` on the last page. */
  readonly nextCursor: string | null
}

export interface MemberHeader {
  readonly accountId: string
  readonly displayName: string
  readonly headline: string | null
  readonly about: string | null
  readonly location: string | null
  /** Approved member roles only (`mentor`, `recruiter`), so a reader knows in what capacity the member takes part. */
  readonly roles: readonly AccountRoleName[]
  /** `null` until the member's first head write created the row. */
  readonly updatedAt: string | null
  readonly picture: PublicPicture | null
}

/** `GET /members/:accountId/profile`. */
export interface MemberProfileResponse {
  readonly member: MemberHeader
  readonly education: readonly PublicEducation[]
  readonly experience: readonly PublicExperience[]
  readonly skills: readonly PublicSkill[]
  readonly achievements: readonly PublicAchievement[]
}

export function memberSummary(item: MentorListItem): MemberSummary {
  return {
    accountId: item.accountId,
    displayName: item.displayName,
    headline: item.headline,
    location: item.location,
    skills: item.skills.map(publicSkill),
    picture: publicPicture(item.picture),
  }
}

export function mentorDirectoryResponse(page: MentorDirectoryPage): MentorDirectoryResponse {
  return { mentors: page.items.map(memberSummary), nextCursor: page.nextCursor }
}

export function memberProfileResponse({ head, aggregate, picture }: MemberProfileView): MemberProfileResponse {
  const profile = aggregate.profile
  return {
    member: {
      accountId: head.accountId,
      displayName: head.displayName,
      headline: profile?.headline ?? null,
      about: profile?.about ?? null,
      location: profile?.location ?? null,
      roles: [...head.approvedRoles],
      updatedAt: profile ? profile.updatedAt.toISOString() : null,
      picture: publicPicture(picture),
    },
    education: aggregate.education.map(publicEducation),
    experience: aggregate.experience.map(publicExperience),
    skills: aggregate.skills.map(publicSkill),
    achievements: aggregate.achievements.map(publicAchievement),
  }
}
