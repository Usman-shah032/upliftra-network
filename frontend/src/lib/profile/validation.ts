import type { FieldCheck } from '../auth/validation.ts'
import { PROFILE_TEXT_LIMITS, PROFILE_YEAR_RANGE } from './types.ts'

/**
 * Client-side mirror of the backend's profile rules
 * (`backend/src/profile/normalize.ts`, `validation.ts`, `rules.ts`). The
 * backend is authoritative; these checks exist so a person gets the rule
 * before a round trip, with the same limits, the same normalisation and
 * the same date logic. Nothing here is a security boundary.
 */

export type { FieldCheck }

/* ------------------------------------------------------------------------ */
/* Text                                                                      */
/* ------------------------------------------------------------------------ */

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/

function isNoncharacter(codePoint: number): boolean {
  return (codePoint >= 0xfdd0 && codePoint <= 0xfdef) || (codePoint & 0xfffe) === 0xfffe
}

/** C0 controls, DEL and C1 controls; the line feed is allowed in multi-line text. */
function isControl(codePoint: number, multiLine: boolean): boolean {
  if (multiLine && codePoint === 0x0a) return false
  return codePoint <= 0x1f || (codePoint >= 0x7f && codePoint <= 0x9f)
}

/** True when the (normalised) value holds something the backend refuses outright. */
export function hasTextProblem(value: string, multiLine = false): boolean {
  if (LONE_SURROGATE.test(value)) return true
  for (const character of value) {
    const codePoint = character.codePointAt(0) as number
    if (isControl(codePoint, multiLine) || isNoncharacter(codePoint)) return true
  }
  return false
}

/** Number of Unicode code points, the measure the backend and the database use. */
export function codePointLength(value: string): number {
  return Array.from(value).length
}

/** Single-line text exactly as the backend stores it: NFC, whitespace runs to one space, trimmed. */
export function normalizeSingleLine(raw: string): string {
  return raw.normalize('NFC').replace(/\s+/gu, ' ').trim()
}

/** Multi-line text exactly as the backend stores it: NFC, `\n` endings, one blank line at most, trimmed. */
export function normalizeMultiLine(raw: string): string {
  return raw
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(/[^\S\n]+/gu, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** The canonical skill key the backend derives; two labels with the same key are one skill. */
export function deriveSkillKey(label: string): string {
  return normalizeSingleLine(label).normalize('NFKC').toLowerCase().normalize('NFKC').replace(/\s+/gu, ' ').trim()
}

export const CONTROL_CHARACTER_MESSAGE = 'This contains characters that cannot be used.'

/** A required single-line field: the normalised value, 1 to `limit` characters. */
export function checkRequiredText(raw: string, limit: number, emptyMessage: string): FieldCheck<string> {
  const value = normalizeSingleLine(raw)
  if (value.length === 0) return { ok: false, message: emptyMessage }
  if (codePointLength(value) > limit) return { ok: false, message: `Use at most ${limit} characters.` }
  if (hasTextProblem(value)) return { ok: false, message: CONTROL_CHARACTER_MESSAGE }
  return { ok: true, value }
}

/** An optional field: `null` when empty after normalisation, else 1 to `limit` characters. */
export function checkOptionalText(raw: string, limit: number, multiLine = false): FieldCheck<string | null> {
  const value = multiLine ? normalizeMultiLine(raw) : normalizeSingleLine(raw)
  if (value.length === 0) return { ok: true, value: null }
  if (codePointLength(value) > limit) return { ok: false, message: `Use at most ${limit} characters.` }
  if (hasTextProblem(value, multiLine)) return { ok: false, message: CONTROL_CHARACTER_MESSAGE }
  return { ok: true, value }
}

/* ------------------------------------------------------------------------ */
/* Numbers and dates                                                         */
/* ------------------------------------------------------------------------ */

export type Today = { year: number; month: number }

/** The current year and month in UTC, the clock the backend's date rules use. */
export function todayUtc(now: Date = new Date()): Today {
  return { year: now.getUTCFullYear(), month: now.getUTCMonth() + 1 }
}

const INTEGER = /^\d+$/

export const YEAR_MESSAGE = `Enter a whole year from ${PROFILE_YEAR_RANGE.min} to ${PROFILE_YEAR_RANGE.max}.`
export const MONTH_MESSAGE = 'Choose a month.'

/** A year typed into a text field; empty is allowed only when not required. */
export function checkYear(raw: string, required: boolean): FieldCheck<number | null> {
  const text = raw.trim()
  if (text.length === 0) return required ? { ok: false, message: 'Enter a year.' } : { ok: true, value: null }
  if (!INTEGER.test(text)) return { ok: false, message: YEAR_MESSAGE }
  const value = Number(text)
  if (value < PROFILE_YEAR_RANGE.min || value > PROFILE_YEAR_RANGE.max) return { ok: false, message: YEAR_MESSAGE }
  return { ok: true, value }
}

/** A month chosen from a select (`'1'`..`'12'`); empty is allowed only when not required. */
export function checkMonth(raw: string, required: boolean): FieldCheck<number | null> {
  const text = raw.trim()
  if (text.length === 0) return required ? { ok: false, message: MONTH_MESSAGE } : { ok: true, value: null }
  if (!INTEGER.test(text)) return { ok: false, message: MONTH_MESSAGE }
  const value = Number(text)
  if (value < 1 || value > 12) return { ok: false, message: MONTH_MESSAGE }
  return { ok: true, value }
}

export type DateErrors = Readonly<Record<string, string>>

export const DATE_MESSAGES = {
  future: 'This cannot be in the future.',
  endBeforeStart: 'The end cannot be before the start.',
  endWhileCurrent: 'Leave the end empty while this is current.',
  endPair: 'Enter the end year and month together.',
  monthNeedsYear: 'Choose the year as well as the month.',
} as const

const ordinal = (year: number, month: number) => year * 12 + month

/** Education: whole years; mirrors `checkEducationDates` on the backend. */
export function checkEducationDates(
  record: { startYear: number; endYear: number | null; isCurrent: boolean },
  today: Today,
): DateErrors {
  const errors: Record<string, string> = {}
  if (record.startYear > today.year) errors['startYear'] = DATE_MESSAGES.future
  if (record.endYear !== null) {
    if (record.isCurrent) errors['endYear'] = DATE_MESSAGES.endWhileCurrent
    else if (record.endYear < record.startYear) errors['endYear'] = DATE_MESSAGES.endBeforeStart
    else if (record.endYear > today.year) errors['endYear'] = DATE_MESSAGES.future
  }
  return errors
}

/** Experience: year and month; the end needs both or neither. */
export function checkExperienceDates(
  record: { startYear: number; startMonth: number; endYear: number | null; endMonth: number | null; isCurrent: boolean },
  today: Today,
): DateErrors {
  const errors: Record<string, string> = {}
  const start = ordinal(record.startYear, record.startMonth)
  const now = ordinal(today.year, today.month)
  if (start > now) errors['startYear'] = DATE_MESSAGES.future
  if ((record.endYear === null) !== (record.endMonth === null)) {
    errors[record.endYear === null ? 'endYear' : 'endMonth'] = DATE_MESSAGES.endPair
    return errors
  }
  if (record.endYear !== null && record.endMonth !== null) {
    const end = ordinal(record.endYear, record.endMonth)
    if (record.isCurrent) errors['endYear'] = DATE_MESSAGES.endWhileCurrent
    else if (end < start) errors['endYear'] = DATE_MESSAGES.endBeforeStart
    else if (end > now) errors['endYear'] = DATE_MESSAGES.future
  }
  return errors
}

/** Achievements: an optional year, an optional month that needs the year, nothing in the future. */
export function checkAchievementDates(record: { issuedYear: number | null; issuedMonth: number | null }, today: Today): DateErrors {
  const errors: Record<string, string> = {}
  if (record.issuedYear === null) {
    if (record.issuedMonth !== null) errors['issuedMonth'] = DATE_MESSAGES.monthNeedsYear
    return errors
  }
  const issued = ordinal(record.issuedYear, record.issuedMonth ?? 1)
  if (issued > ordinal(today.year, today.month)) errors['issuedYear'] = DATE_MESSAGES.future
  return errors
}

/* ------------------------------------------------------------------------ */
/* Skills                                                                    */
/* ------------------------------------------------------------------------ */

export const SKILL_EMPTY_MESSAGE = 'Enter a skill.'
export const SKILL_DUPLICATE_MESSAGE = 'This skill is already in your list.'

/**
 * One skill label about to be added: normalised, bounded, and not a
 * duplicate of an existing label under the backend's key folding
 * ("React" and "react" are one skill).
 */
export function checkNewSkill(raw: string, existing: readonly string[]): FieldCheck<string> {
  const check = checkRequiredText(raw, PROFILE_TEXT_LIMITS.skill, SKILL_EMPTY_MESSAGE)
  if (!check.ok) return check
  const key = deriveSkillKey(check.value)
  if (key.length === 0) return { ok: false, message: SKILL_EMPTY_MESSAGE }
  if (codePointLength(key) > PROFILE_TEXT_LIMITS.skill) return { ok: false, message: `Use at most ${PROFILE_TEXT_LIMITS.skill} characters.` }
  if (existing.some((label) => deriveSkillKey(label) === key)) return { ok: false, message: SKILL_DUPLICATE_MESSAGE }
  return { ok: true, value: check.value }
}

/** Indices of entries that duplicate an earlier one under the key folding. */
export function findDuplicateSkills(labels: readonly string[]): number[] {
  const seen = new Set<string>()
  const duplicates: number[] = []
  labels.forEach((label, index) => {
    const key = deriveSkillKey(label)
    if (seen.has(key)) duplicates.push(index)
    else seen.add(key)
  })
  return duplicates
}
