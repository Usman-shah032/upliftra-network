import type { AccountCategory } from '../auth/types.ts'
import type {
  AchievementKind,
  AchievementRecord,
  CompletionSectionKey,
  EducationRecord,
  ExperienceRecord,
  ProfileVisibility,
  SkillLevel,
} from './types.ts'

/** Labels and formatting shared by the editor and the dashboard; no data, only words. */

export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const

export const MONTH_OPTIONS = MONTH_NAMES.map((label, index) => ({ value: String(index + 1), label }))

export const SKILL_LEVEL_LABELS: Readonly<Record<SkillLevel, string>> = {
  beginner: 'Beginner',
  intermediate: 'Intermediate',
  advanced: 'Advanced',
  expert: 'Expert',
}

export const ACHIEVEMENT_KIND_LABELS: Readonly<Record<AchievementKind, string>> = {
  qualification: 'Qualification',
  certification: 'Certification',
  award: 'Award',
  publication: 'Publication',
  other: 'Other',
}

export const VISIBILITY_LABELS: Readonly<Record<ProfileVisibility, string>> = {
  private: 'Private',
  members: 'Members',
}

export const SECTION_LABELS: Readonly<Record<CompletionSectionKey, string>> = {
  headline: 'Headline',
  about: 'About you',
  location: 'Location',
  education: 'Education',
  experience: 'Experience',
  skills: 'Skills',
  achievements: 'Achievements',
}

export const CATEGORY_LABELS: Readonly<Record<AccountCategory, string>> = {
  student: 'Student',
  professional: 'Professional',
  mentor: 'Mentor',
  recruiter: 'Recruiter / Company',
}

export function monthName(month: number): string {
  return MONTH_NAMES[month - 1] ?? ''
}

/** "March 2024" or "2024". */
export function formatYearMonth(year: number, month: number | null): string {
  return month === null ? String(year) : `${monthName(month)} ${year}`
}

/** "2019 – 2023", "2021 – Present" or "2020 – end not given". */
export function formatEducationPeriod(record: Pick<EducationRecord, 'startYear' | 'endYear' | 'isCurrent'>): string {
  const end = record.isCurrent ? 'Present' : record.endYear === null ? 'end not given' : String(record.endYear)
  return `${record.startYear} – ${end}`
}

/** "March 2021 – Present" or "June 2019 – February 2021". */
export function formatExperiencePeriod(
  record: Pick<ExperienceRecord, 'startYear' | 'startMonth' | 'endYear' | 'endMonth' | 'isCurrent'>,
): string {
  const start = formatYearMonth(record.startYear, record.startMonth)
  const end = record.isCurrent ? 'Present' : record.endYear === null ? 'end not given' : formatYearMonth(record.endYear, record.endMonth)
  return `${start} – ${end}`
}

/** "Issued March 2024", "Issued 2024" or "" when no date was given. */
export function formatAchievementDate(record: Pick<AchievementRecord, 'issuedYear' | 'issuedMonth'>): string {
  return record.issuedYear === null ? '' : `Issued ${formatYearMonth(record.issuedYear, record.issuedMonth)}`
}

export function formatDate(iso: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })
}
