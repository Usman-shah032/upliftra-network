import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  checkAchievementDates,
  checkEducationDates,
  checkExperienceDates,
  checkMonth,
  checkNewSkill,
  checkOptionalText,
  checkRequiredText,
  checkYear,
  codePointLength,
  deriveSkillKey,
  findDuplicateSkills,
  normalizeMultiLine,
  normalizeSingleLine,
  todayUtc,
} from '../src/lib/profile/validation.ts'

const today = { year: 2026, month: 12 }

describe('profile text normalisation (mirror of the backend)', () => {
  it('single-line: NFC, whitespace runs to one space, trimmed', () => {
    assert.equal(normalizeSingleLine('  Final\u00a0year \t student \n'), 'Final year student')
    assert.equal(normalizeSingleLine('e\u0301'), '\u00e9')
  })

  it('multi-line: CRLF to LF, horizontal runs to one space, at most one blank line, trimmed', () => {
    assert.equal(normalizeMultiLine(' One  line\r\n  Two \r\n\r\n\r\n\r\nThree '), 'One line\nTwo\n\nThree')
  })

  it('counts code points, not UTF-16 units', () => {
    assert.equal(codePointLength('a😀b'), 3)
  })

  it('required text: empty, too long and control characters are refused with fixed messages', () => {
    assert.deepEqual(checkRequiredText('  ', 10, 'Enter it.'), { ok: false, message: 'Enter it.' })
    assert.deepEqual(checkRequiredText('x'.repeat(11), 10, 'Enter it.'), { ok: false, message: 'Use at most 10 characters.' })
    assert.equal(checkRequiredText('a\u0007b', 10, 'Enter it.').ok, false)
    assert.deepEqual(checkRequiredText('  hello   world ', 20, 'Enter it.'), { ok: true, value: 'hello world' })
  })

  it('optional text: empty becomes null (clearing), line breaks survive only in multi-line fields', () => {
    assert.deepEqual(checkOptionalText('   ', 10), { ok: true, value: null })
    assert.deepEqual(checkOptionalText('a\nb', 10), { ok: true, value: 'a b' })
    assert.deepEqual(checkOptionalText('a\nb', 10, true), { ok: true, value: 'a\nb' })
    assert.equal(checkOptionalText('x'.repeat(2001), 2000, true).ok, false)
  })
})

describe('years, months and the UTC clock', () => {
  it('todayUtc uses the UTC calendar, like the backend', () => {
    assert.deepEqual(todayUtc(new Date('2026-12-31T23:30:00Z')), { year: 2026, month: 12 })
    assert.deepEqual(todayUtc(new Date('2027-01-01T00:30:00Z')), { year: 2027, month: 1 })
  })

  it('years must be whole numbers from 1900 to 2100; empty is allowed only when optional', () => {
    assert.deepEqual(checkYear('2021', true), { ok: true, value: 2021 })
    assert.deepEqual(checkYear(' ', false), { ok: true, value: null })
    assert.equal(checkYear('', true).ok, false)
    assert.equal(checkYear('1899', true).ok, false)
    assert.equal(checkYear('2101', false).ok, false)
    assert.equal(checkYear('20.5', true).ok, false)
    assert.equal(checkYear('abcd', true).ok, false)
  })

  it('months must be 1 to 12', () => {
    assert.deepEqual(checkMonth('12', true), { ok: true, value: 12 })
    assert.deepEqual(checkMonth('', false), { ok: true, value: null })
    assert.equal(checkMonth('13', false).ok, false)
    assert.equal(checkMonth('0', true).ok, false)
    assert.equal(checkMonth('', true).ok, false)
  })
})

describe('date rules (mirror of backend/src/profile/rules.ts)', () => {
  it('education: no future start, end not before start, no end while current, no future end', () => {
    assert.deepEqual(checkEducationDates({ startYear: 2027, endYear: null, isCurrent: false }, today), { startYear: 'This cannot be in the future.' })
    assert.deepEqual(checkEducationDates({ startYear: 2022, endYear: 2021, isCurrent: false }, today), { endYear: 'The end cannot be before the start.' })
    assert.deepEqual(checkEducationDates({ startYear: 2022, endYear: 2024, isCurrent: true }, today), { endYear: 'Leave the end empty while this is current.' })
    assert.deepEqual(checkEducationDates({ startYear: 2022, endYear: 2027, isCurrent: false }, today), { endYear: 'This cannot be in the future.' })
    assert.deepEqual(checkEducationDates({ startYear: 2026, endYear: 2026, isCurrent: false }, today), {}, 'the current year is not the future')
    assert.deepEqual(checkEducationDates({ startYear: 2021, endYear: null, isCurrent: true }, today), {})
  })

  it('experience: month granularity, the end needs both parts, ordering against the current month', () => {
    assert.deepEqual(checkExperienceDates({ startYear: 2026, startMonth: 12, endYear: null, endMonth: null, isCurrent: true }, today), {})
    assert.deepEqual(checkExperienceDates({ startYear: 2027, startMonth: 1, endYear: null, endMonth: null, isCurrent: true }, today), { startYear: 'This cannot be in the future.' })
    assert.deepEqual(checkExperienceDates({ startYear: 2025, startMonth: 6, endYear: 2025, endMonth: null, isCurrent: false }, today), { endMonth: 'Enter the end year and month together.' })
    assert.deepEqual(checkExperienceDates({ startYear: 2025, startMonth: 6, endYear: null, endMonth: 8, isCurrent: false }, today), { endYear: 'Enter the end year and month together.' })
    assert.deepEqual(checkExperienceDates({ startYear: 2025, startMonth: 6, endYear: 2025, endMonth: 5, isCurrent: false }, today), { endYear: 'The end cannot be before the start.' })
    assert.deepEqual(checkExperienceDates({ startYear: 2025, startMonth: 6, endYear: 2025, endMonth: 6, isCurrent: false }, today), {}, 'same month start and end is allowed')
    assert.deepEqual(checkExperienceDates({ startYear: 2025, startMonth: 6, endYear: 2027, endMonth: 1, isCurrent: false }, today), { endYear: 'This cannot be in the future.' })
    assert.deepEqual(checkExperienceDates({ startYear: 2025, startMonth: 6, endYear: 2025, endMonth: 8, isCurrent: true }, today), { endYear: 'Leave the end empty while this is current.' })
  })

  it('achievements: a month needs its year; the issue date is not in the future', () => {
    assert.deepEqual(checkAchievementDates({ issuedYear: null, issuedMonth: 3 }, today), { issuedMonth: 'Choose the year as well as the month.' })
    assert.deepEqual(checkAchievementDates({ issuedYear: null, issuedMonth: null }, today), {})
    assert.deepEqual(checkAchievementDates({ issuedYear: 2027, issuedMonth: null }, today), { issuedYear: 'This cannot be in the future.' })
    assert.deepEqual(checkAchievementDates({ issuedYear: 2026, issuedMonth: 12 }, today), {})
    assert.deepEqual(checkAchievementDates({ issuedYear: 2026, issuedMonth: 12 }, { year: 2026, month: 11 }), { issuedYear: 'This cannot be in the future.' })
  })
})

describe('skills', () => {
  it('derives the same key as the backend: NFKC, lower-case, single spaces', () => {
    assert.equal(deriveSkillKey('  React  JS '), 'react js')
    assert.equal(deriveSkillKey('Ｒｅａｃｔ'), 'react')
    assert.equal(deriveSkillKey('ﬁnance'), 'finance')
  })

  it('refuses an empty, too long or duplicate new skill and normalises an accepted one', () => {
    assert.deepEqual(checkNewSkill('  ', []), { ok: false, message: 'Enter a skill.' })
    assert.equal(checkNewSkill('x'.repeat(61), []).ok, false)
    assert.deepEqual(checkNewSkill('react', ['React']), { ok: false, message: 'This skill is already in your list.' })
    assert.deepEqual(checkNewSkill(' Data   analysis ', ['React']), { ok: true, value: 'Data analysis' })
  })

  it('finds later duplicates under the key folding', () => {
    assert.deepEqual(findDuplicateSkills(['React', 'TypeScript', 'react', 'TYPESCRIPT ']), [2, 3])
    assert.deepEqual(findDuplicateSkills(['a', 'b']), [])
  })
})
