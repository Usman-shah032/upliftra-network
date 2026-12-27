import type { MemberProfile, MemberSummary, MentorDirectoryPage } from '../../src/lib/members/types.ts'
import { sampleAchievement, sampleEducation, sampleExperience, sampleSkills } from './fakeProfileApi.ts'

/**
 * Synthetic member discovery data for the offline tests. Nothing here
 * corresponds to a real person; the shapes are exactly the committed
 * backend contract (`backend/src/members/contracts.ts`).
 */

export const MENTOR_ONE_ID = '0193f5a0-0000-7000-8000-0000000000a1'
export const MENTOR_TWO_ID = '0193f5a0-0000-7000-8000-0000000000a2'
export const MENTOR_THREE_ID = '0193f5a0-0000-7000-8000-0000000000a3'

export const mentorOne: MemberSummary = {
  accountId: MENTOR_ONE_ID,
  displayName: 'Mentor Alpha',
  headline: 'Data engineering lead',
  location: 'Karachi',
  skills: sampleSkills.slice(0, 2),
  picture: { version: '0123456789abcdef0123456789abcdef', updatedAt: '2026-12-20T10:00:00.000Z' },
}

export const mentorTwo: MemberSummary = {
  accountId: MENTOR_TWO_ID,
  displayName: 'Mentor Beta',
  headline: null,
  location: null,
  skills: [],
  picture: null,
}

export const mentorThree: MemberSummary = {
  accountId: MENTOR_THREE_ID,
  displayName: 'Mentor Gamma',
  headline: 'Product design',
  location: 'Lahore',
  skills: sampleSkills,
  picture: null,
}

/** The opaque cursor shape the backend issues (base64url of `{ n, id }`); the client never decodes it. */
export const PAGE_TWO_CURSOR = 'eyJuIjoiTWVudG9yIEJldGEiLCJpZCI6IjAxOTNmNWEwLTAwMDAtNzAwMC04MDAwLTAwMDAwMDAwMDBhMiJ9'

export const firstPage: MentorDirectoryPage = { mentors: [mentorOne, mentorTwo], nextCursor: PAGE_TWO_CURSOR }
export const lastPage: MentorDirectoryPage = { mentors: [mentorThree], nextCursor: null }
export const emptyPage: MentorDirectoryPage = { mentors: [], nextCursor: null }

export const fullMemberProfile: MemberProfile = {
  member: {
    accountId: MENTOR_ONE_ID,
    displayName: 'Mentor Alpha',
    headline: 'Data engineering lead',
    about: 'Fifteen years of building data platforms.',
    location: 'Karachi',
    roles: ['mentor'],
    updatedAt: '2026-12-20T10:00:00.000Z',
    picture: { version: '0123456789abcdef0123456789abcdef', updatedAt: '2026-12-20T10:00:00.000Z' },
  },
  education: [sampleEducation],
  experience: [sampleExperience],
  skills: sampleSkills,
  achievements: [sampleAchievement],
}

/** A member who never wrote a head: no row yet, so `updatedAt` is null and every list is empty. */
export const bareMemberProfile: MemberProfile = {
  member: {
    accountId: MENTOR_TWO_ID,
    displayName: 'Mentor Beta',
    headline: null,
    about: null,
    location: null,
    roles: [],
    updatedAt: null,
    picture: null,
  },
  education: [],
  experience: [],
  skills: [],
  achievements: [],
}
