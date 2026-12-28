import { findRoleRequest } from '../auth/guards.ts'
import type { AccountCategory, AccountRoleName, AuthAccount, AuthAuthorization, RoleRequest } from '../auth/types.ts'
import { SECTION_LABELS } from './display.ts'
import { COMPLETION_SKILLS_THRESHOLD, type CompletionSectionKey, type ProfileData } from './types.ts'

/**
 * The dashboard model as pure functions of the account, the authorization
 * from `GET /me` and the profile from `GET /profile/me`. Every number comes
 * from one of those; nothing is estimated and no activity is invented.
 */

/** Which editor tab a completion section is edited on. */
export const SECTION_TABS: Readonly<Record<CompletionSectionKey, string>> = {
  headline: 'personal',
  about: 'personal',
  location: 'personal',
  education: 'education',
  experience: 'experience',
  skills: 'skills',
  achievements: 'achievements',
}

export type ImprovementAction = {
  key: CompletionSectionKey
  title: string
  description: string
  /** Percentage points the backend credits for this section. */
  weight: number
  tab: string
}

const ACTION_TEXT: Readonly<Record<CompletionSectionKey, { title: string; description: string }>> = {
  headline: { title: 'Add a headline', description: 'One line that says what you do or what you are working towards.' },
  about: { title: 'Write about yourself', description: 'A short introduction: your background, interests and what you are looking for.' },
  location: { title: 'Add your location', description: 'The city or region you are based in.' },
  education: { title: 'Add your education', description: 'Degrees, diplomas and programmes, current or completed.' },
  experience: { title: 'Add professional experience', description: 'Jobs, internships, volunteering and projects.' },
  skills: { title: `List at least ${COMPLETION_SKILLS_THRESHOLD} skills`, description: 'The tools, methods and strengths you want to be known for.' },
  achievements: { title: 'Add an achievement', description: 'Qualifications, certifications, awards or publications.' },
}

/**
 * What would raise the completion, from the backend's own list of missing
 * sections, highest weight first. The weights are read from the response,
 * never assumed.
 */
export function improvementActions(profile: ProfileData): ImprovementAction[] {
  const weights = new Map(profile.completion.sections.map((section) => [section.key, section.weight]))
  return [...profile.completion.missing]
    .map((key) => ({ key, ...ACTION_TEXT[key], weight: weights.get(key) ?? 0, tab: SECTION_TABS[key] }))
    .sort((a, b) => b.weight - a.weight)
}

export type ProfileCounts = { education: number; experience: number; skills: number; achievements: number }

export function profileCounts(profile: ProfileData): ProfileCounts {
  return {
    education: profile.education.length,
    experience: profile.experience.length,
    skills: profile.skills.length,
    achievements: profile.achievements.length,
  }
}

export function completedSectionLabels(profile: ProfileData): string[] {
  return profile.completion.completed.map((key) => SECTION_LABELS[key])
}

export function missingSectionLabels(profile: ProfileData): string[] {
  return profile.completion.missing.map((key) => SECTION_LABELS[key])
}

/** "Good morning", "Good afternoon" or "Good evening" for the local hour. */
export function greetingFor(hour: number): string {
  if (hour < 5) return 'Good evening'
  if (hour < 12) return 'Good morning'
  if (hour < 17) return 'Good afternoon'
  return 'Good evening'
}

export type RoleStanding =
  | { kind: 'granted' }
  | { kind: 'requested'; request: RoleRequest }
  | { kind: 'none' }

/**
 * Where a member role stands for this account, from the backend's
 * authorization: the capability when granted, otherwise the person's own
 * request with its actual status, otherwise nothing. The registration
 * category plays no part.
 */
export function roleStanding(authorization: AuthAuthorization | null, role: AccountRoleName): RoleStanding {
  if (authorization === null) return { kind: 'none' }
  if (authorization.capabilities.includes(`${role}:access`)) return { kind: 'granted' }
  const request = findRoleRequest(authorization, role)
  return request === null ? { kind: 'none' } : { kind: 'requested', request }
}

/** The member role an account category corresponds to, when it has one. */
export function roleForCategory(category: AccountCategory): AccountRoleName | null {
  return category === 'mentor' || category === 'recruiter' ? category : null
}

/**
 * One module of a member category. `available` modules exist and link to
 * their page; `planned` ones do not exist and say so. Neither carries a
 * count or any activity: the pages themselves read the real data.
 */
export type CategoryModule =
  | { title: string; description: string; status: 'available'; to: string }
  | { title: string; description: string; status: 'planned' }

const CAREER_PATHWAYS: CategoryModule = {
  title: 'Career pathways',
  description: 'Informational pathways for roles, internships, scholarships and more; not live vacancies.',
  status: 'available',
  to: '/portal/opportunities',
}
const COURSE_OUTLINES: CategoryModule = {
  title: 'Course outlines',
  description: 'Free course outlines by field, with the skills and tools each covers. No enrolment yet.',
  status: 'available',
  to: '/portal/learning',
}
const SESSIONS: CategoryModule = {
  title: 'Sessions and events',
  description: 'Live sessions with invited speakers, as they are scheduled.',
  status: 'available',
  to: '/portal/events',
}
const MENTOR_DIRECTORY: CategoryModule = {
  title: 'Find a mentor',
  description: 'Browse approved mentors who chose to be visible and open their profiles. Requests are not available yet.',
  status: 'available',
  to: '/portal/mentors',
}

/** Category-aware modules: what exists links to its page; what does not is shown as planned, with no counts or activity. */
export const CATEGORY_MODULES: Readonly<Record<AccountCategory, readonly CategoryModule[]>> = {
  student: [
    CAREER_PATHWAYS,
    COURSE_OUTLINES,
    SESSIONS,
    MENTOR_DIRECTORY,
    { title: 'Applications and enrolment', description: 'Applying to opportunities and joining courses through the platform.', status: 'planned' },
  ],
  professional: [
    CAREER_PATHWAYS,
    COURSE_OUTLINES,
    SESSIONS,
    MENTOR_DIRECTORY,
    { title: 'Mentorship', description: 'Giving or receiving guidance within the Upliftra community.', status: 'planned' },
  ],
  mentor: [
    { ...MENTOR_DIRECTORY, title: 'Mentor directory', description: 'Where members find you while your profile visibility is set to Members.' },
    { title: 'Mentee requests', description: 'Members asking for your guidance.', status: 'planned' },
    { title: 'Sessions and availability', description: 'Offer time slots and keep track of sessions.', status: 'planned' },
  ],
  recruiter: [
    { title: 'Post opportunities', description: 'Publish jobs and internships to Upliftra members.', status: 'planned' },
    { title: 'Candidate discovery', description: 'Search members who have chosen to be visible to recruiters.', status: 'planned' },
    { title: 'Company profile', description: 'Present your organisation to the community.', status: 'planned' },
  ],
}

export type DashboardModel = {
  displayName: string
  category: AccountCategory
  role: AccountRoleName | null
  standing: RoleStanding | null
  modules: readonly CategoryModule[]
}

export function dashboardModel(account: AuthAccount, authorization: AuthAuthorization | null): DashboardModel {
  const role = roleForCategory(account.category)
  return {
    displayName: account.displayName,
    category: account.category,
    role,
    standing: role === null ? null : roleStanding(authorization, role),
    modules: CATEGORY_MODULES[account.category],
  }
}
