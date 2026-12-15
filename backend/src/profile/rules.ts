import type { Clock } from '../lib/clock.js'
import type { ErrorDetail } from '../lib/errors.js'
import type {
  AchievementInput,
  AchievementPatch,
  AchievementRecord,
  CalendarMonth,
  EducationInput,
  EducationPatch,
  EducationRecord,
  ExperienceInput,
  ExperiencePatch,
  ExperienceRecord,
} from './types.js'

/**
 * Pure date-consistency rules and the merge of a partial edit into an
 * existing record. The storage CHECK constraints enforce ranges and the
 * structural pairings; these functions add the two rules SQL cannot
 * express without `now()` ("not in the future") and give every refusal a
 * fixed, value-free message keyed by field, so a 400 is explicit and never
 * a constraint violation surfacing as a 500.
 *
 * They are used before an insert (on the complete input) and inside the
 * write transaction of a partial update (on the merged record), so the
 * same rules hold whichever path a record takes.
 */

export const DATE_RULES = {
  future: 'must not be in the future',
  endBeforeStart: 'must not be before the start',
  endWhileCurrent: 'must be empty while the record is current',
  endPair: 'must be given together with the end month',
  endMonthPair: 'must be given together with the end year',
  monthNeedsYear: 'must be given together with the issue year',
} as const

/** Today as a calendar month in UTC; the only clock input of the profile rules. */
export function calendarMonthOf(clock: Clock): CalendarMonth {
  const now = clock.now()
  return { year: now.getUTCFullYear(), month: now.getUTCMonth() + 1 }
}

const ordinal = (year: number, month: number) => year * 12 + month

function collect(issues: ErrorDetail[], path: string, message: string): void {
  if (!issues.some((issue) => issue.path === path)) issues.push({ path, message })
}

export function educationIssues(record: Pick<EducationInput, 'startYear' | 'endYear' | 'isCurrent'>, today: CalendarMonth): ErrorDetail[] {
  const issues: ErrorDetail[] = []
  if (record.startYear > today.year) collect(issues, 'startYear', DATE_RULES.future)
  if (record.endYear !== null) {
    if (record.isCurrent) collect(issues, 'endYear', DATE_RULES.endWhileCurrent)
    if (record.endYear < record.startYear) collect(issues, 'endYear', DATE_RULES.endBeforeStart)
    if (record.endYear > today.year) collect(issues, 'endYear', DATE_RULES.future)
  }
  return issues
}

export function experienceIssues(
  record: Pick<ExperienceInput, 'startYear' | 'startMonth' | 'endYear' | 'endMonth' | 'isCurrent'>,
  today: CalendarMonth,
): ErrorDetail[] {
  const issues: ErrorDetail[] = []
  const start = ordinal(record.startYear, record.startMonth)
  if (start > ordinal(today.year, today.month)) collect(issues, 'startYear', DATE_RULES.future)
  if ((record.endYear === null) !== (record.endMonth === null)) {
    if (record.endYear === null) collect(issues, 'endYear', DATE_RULES.endPair)
    else collect(issues, 'endMonth', DATE_RULES.endMonthPair)
    return issues
  }
  if (record.endYear !== null && record.endMonth !== null) {
    const end = ordinal(record.endYear, record.endMonth)
    if (record.isCurrent) collect(issues, 'endYear', DATE_RULES.endWhileCurrent)
    if (end < start) collect(issues, 'endYear', DATE_RULES.endBeforeStart)
    if (end > ordinal(today.year, today.month)) collect(issues, 'endYear', DATE_RULES.future)
  }
  return issues
}

export function achievementIssues(record: Pick<AchievementInput, 'issuedYear' | 'issuedMonth'>, today: CalendarMonth): ErrorDetail[] {
  const issues: ErrorDetail[] = []
  if (record.issuedMonth !== null && record.issuedYear === null) {
    collect(issues, 'issuedMonth', DATE_RULES.monthNeedsYear)
    return issues
  }
  if (record.issuedYear !== null) {
    const issued = ordinal(record.issuedYear, record.issuedMonth ?? 1)
    if (issued > ordinal(today.year, today.month)) collect(issues, 'issuedYear', DATE_RULES.future)
  }
  return issues
}

export type MergeResult<T> = { readonly ok: true; readonly next: T } | { readonly ok: false; readonly details: readonly ErrorDetail[] }

function apply<T extends object>(existing: T, patch: Partial<T>): T {
  const next: Record<string, unknown> = { ...(existing as Record<string, unknown>) }
  for (const [key, value] of Object.entries(patch)) if (value !== undefined) next[key] = value
  return next as T
}

export function mergeEducation(existing: EducationRecord, patch: EducationPatch, today: CalendarMonth): MergeResult<EducationInput> {
  const base: EducationInput = {
    institution: existing.institution,
    qualification: existing.qualification,
    fieldOfStudy: existing.fieldOfStudy,
    startYear: existing.startYear,
    endYear: existing.endYear,
    isCurrent: existing.isCurrent,
    description: existing.description,
  }
  const next = apply(base, patch)
  const details = educationIssues(next, today)
  return details.length === 0 ? { ok: true, next } : { ok: false, details }
}

export function mergeExperience(existing: ExperienceRecord, patch: ExperiencePatch, today: CalendarMonth): MergeResult<ExperienceInput> {
  const base: ExperienceInput = {
    organization: existing.organization,
    title: existing.title,
    location: existing.location,
    startYear: existing.startYear,
    startMonth: existing.startMonth,
    endYear: existing.endYear,
    endMonth: existing.endMonth,
    isCurrent: existing.isCurrent,
    description: existing.description,
  }
  const next = apply(base, patch)
  const details = experienceIssues(next, today)
  return details.length === 0 ? { ok: true, next } : { ok: false, details }
}

export function mergeAchievement(existing: AchievementRecord, patch: AchievementPatch, today: CalendarMonth): MergeResult<AchievementInput> {
  const base: AchievementInput = {
    kind: existing.kind,
    title: existing.title,
    issuer: existing.issuer,
    issuedYear: existing.issuedYear,
    issuedMonth: existing.issuedMonth,
    description: existing.description,
  }
  const next = apply(base, patch)
  const details = achievementIssues(next, today)
  return details.length === 0 ? { ok: true, next } : { ok: false, details }
}
