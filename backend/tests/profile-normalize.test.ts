import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { COMPLETION_SECTION_KEYS, COMPLETION_SKILLS_THRESHOLD, COMPLETION_WEIGHTS, computeCompletion } from '../src/profile/completion.js'
import { codePointLength, deriveSkillKey, findTextProblem, normalizeMultiLine, normalizeSingleLine } from '../src/profile/normalize.js'
import type { EducationRecord, ExperienceRecord, ProfileAggregate, ProfileHeadRecord, SkillRecord, AchievementRecord } from '../src/profile/types.js'

/**
 * Pure functions of the profile module: text normalisation, skill-key
 * derivation and completion. No I/O, no clock.
 */

describe('profile normalisation: single-line text', () => {
  it('applies NFC, collapses internal whitespace runs to one space and trims the ends', () => {
    assert.equal(normalizeSingleLine('  Software \t  Engineer  '), 'Software Engineer')
    // U+0065 U+0301 (e + combining acute) composes to U+00E9 under NFC.
    assert.equal(normalizeSingleLine('José'), 'José')
    assert.equal(normalizeSingleLine('  '), '', 'whitespace-only becomes empty')
  })

  it('refuses control characters, lone surrogates and noncharacters but not ordinary Unicode', () => {
    assert.equal(findTextProblem('José – Karachi \u{1F600}'), undefined)
    assert.equal(findTextProblem('a\u0000b'), 'control')
    assert.equal(findTextProblem('a\u001bb'), 'control')
    assert.equal(findTextProblem('a\u007fb'), 'control')
    assert.equal(findTextProblem('a\u0085b'), 'control', 'C1 controls are refused too')
    assert.equal(findTextProblem('a\nb'), 'control', 'a line break is a control in single-line text')
    assert.equal(findTextProblem('a\nb', true), undefined, 'but allowed in multi-line text')
    assert.equal(findTextProblem('a\rb', true), 'control', 'bare CR is never allowed')
    assert.equal(findTextProblem('a\ud800b'), 'malformed')
    assert.equal(findTextProblem('a\udc00'), 'malformed')
    assert.equal(findTextProblem('a￾b'), 'noncharacter')
    assert.equal(findTextProblem('a﷐b'), 'noncharacter')
    assert.equal(findTextProblem('a\u{10ffff}b'), 'noncharacter')
  })

  it('counts code points, not UTF-16 units, so a limit means characters', () => {
    assert.equal(codePointLength('\u{1F600}\u{1F600}'), 2)
    assert.equal('\u{1F600}\u{1F600}'.length, 4)
    assert.equal(codePointLength(''), 0)
  })
})

describe('profile normalisation: multi-line text', () => {
  it('normalises line endings, collapses horizontal whitespace, trims lines and caps blank runs at one empty line', () => {
    const raw = '  First line \t\r\nsecond line  \r\r\n\n\n\n  third  \n\n'
    assert.equal(normalizeMultiLine(raw), 'First line\nsecond line\n\nthird')
  })

  it('leaves a single paragraph alone apart from the ends', () => {
    assert.equal(normalizeMultiLine('  plain text  '), 'plain text')
    assert.equal(normalizeMultiLine('\n\n'), '')
  })
})

describe('profile normalisation: skill keys', () => {
  it('derives one key for labels that differ only in case, width, compatibility form or spacing', () => {
    const key = deriveSkillKey('JavaScript')
    assert.equal(key, 'javascript')
    assert.equal(deriveSkillKey('  javascript '), key)
    assert.equal(deriveSkillKey('JAVASCRIPT'), key)
    assert.equal(deriveSkillKey('ＪａｖａＳｃｒｉｐｔ'), key, 'fullwidth letters fold to ASCII under NFKC')
    assert.equal(deriveSkillKey('Node  JS'), 'node js')
    assert.equal(deriveSkillKey('Å'), 'å', 'the Angstrom sign folds to a-ring')
    assert.equal(deriveSkillKey('Å'), 'å')
  })

  it('does not rely on the database for case folding: keys differ where JavaScript lower-casing differs', () => {
    // The key is derived once, here, and stored; PostgreSQL never recomputes it.
    assert.equal(deriveSkillKey('İstanbul'), 'İstanbul'.toLowerCase().normalize('NFKC'))
    assert.notEqual(deriveSkillKey('İstanbul'), 'istanbul')
    assert.equal(deriveSkillKey('STRASSE'), 'strasse')
    assert.equal(deriveSkillKey('Straße'), 'straße', 'sharp s is not expanded by lower-casing')
  })
})

/* ------------------------------------------------------------------------ */
/* Completion                                                                */
/* ------------------------------------------------------------------------ */

const NOW = new Date('2026-12-10T10:00:00Z')
const ACCOUNT = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d'

const head = (over: Partial<ProfileHeadRecord> = {}): ProfileHeadRecord => ({
  accountId: ACCOUNT,
  headline: null,
  about: null,
  location: null,
  visibility: 'private',
  createdAt: NOW,
  updatedAt: NOW,
  ...over,
})
const education = (position: number): EducationRecord => ({
  id: `e${position}`,
  accountId: ACCOUNT,
  position,
  institution: 'Uni',
  qualification: 'BSc',
  fieldOfStudy: null,
  startYear: 2020,
  endYear: null,
  isCurrent: true,
  description: null,
  createdAt: NOW,
  updatedAt: NOW,
})
const experience = (position: number): ExperienceRecord => ({
  id: `x${position}`,
  accountId: ACCOUNT,
  position,
  organization: 'Org',
  title: 'Engineer',
  location: null,
  startYear: 2021,
  startMonth: 3,
  endYear: null,
  endMonth: null,
  isCurrent: true,
  description: null,
  createdAt: NOW,
  updatedAt: NOW,
})
const skill = (position: number): SkillRecord => ({ accountId: ACCOUNT, skillKey: `s${position}`, skill: `S${position}`, level: null, position, createdAt: NOW })
const achievement = (position: number): AchievementRecord => ({
  id: `a${position}`,
  accountId: ACCOUNT,
  position,
  kind: 'award',
  title: 'Prize',
  issuer: null,
  issuedYear: null,
  issuedMonth: null,
  description: null,
  createdAt: NOW,
  updatedAt: NOW,
})
const aggregate = (over: Partial<ProfileAggregate> = {}): ProfileAggregate => ({ profile: undefined, education: [], experience: [], skills: [], achievements: [], ...over })

describe('profile completion', () => {
  it('weights sum to 100 and every section is listed once, in a fixed order', () => {
    assert.equal(Object.values(COMPLETION_WEIGHTS).reduce((a, b) => a + b, 0), 100)
    assert.deepEqual(Object.keys(COMPLETION_WEIGHTS), [...COMPLETION_SECTION_KEYS])
    const result = computeCompletion(aggregate())
    assert.deepEqual(
      result.sections.map((s) => s.key),
      [...COMPLETION_SECTION_KEYS],
    )
  })

  it('gives no credit for an absent profile row and none for an empty one', () => {
    const none = computeCompletion(aggregate())
    assert.equal(none.percent, 0)
    assert.deepEqual(none.completed, [])
    assert.deepEqual(none.missing, [...COMPLETION_SECTION_KEYS])
    const empty = computeCompletion(aggregate({ profile: head() }))
    assert.deepEqual(empty, none, 'an empty row scores exactly like no row')
    const members = computeCompletion(aggregate({ profile: head({ visibility: 'members' }) }))
    assert.equal(members.percent, 0, 'visibility is not a section')
  })

  it('credits each section by its weight and reports completed and missing keys', () => {
    const partial = computeCompletion(aggregate({ profile: head({ headline: 'Engineer', location: 'Karachi' }), education: [education(0)] }))
    assert.equal(partial.percent, COMPLETION_WEIGHTS.headline + COMPLETION_WEIGHTS.location + COMPLETION_WEIGHTS.education)
    assert.deepEqual(partial.completed, ['headline', 'location', 'education'])
    assert.deepEqual(partial.missing, ['about', 'experience', 'skills', 'achievements'])
    assert.ok(Number.isInteger(partial.percent))
  })

  it('needs the skills threshold, not just one skill, and reaches exactly 100 when everything is present', () => {
    const few = computeCompletion(aggregate({ skills: Array.from({ length: COMPLETION_SKILLS_THRESHOLD - 1 }, (_, i) => skill(i)) }))
    assert.equal(few.percent, 0)
    const enough = computeCompletion(aggregate({ skills: Array.from({ length: COMPLETION_SKILLS_THRESHOLD }, (_, i) => skill(i)) }))
    assert.equal(enough.percent, COMPLETION_WEIGHTS.skills)
    const full = computeCompletion(
      aggregate({
        profile: head({ headline: 'h', about: 'a', location: 'l' }),
        education: [education(0)],
        experience: [experience(0)],
        skills: [skill(0), skill(1), skill(2)],
        achievements: [achievement(0)],
      }),
    )
    assert.equal(full.percent, 100)
    assert.deepEqual(full.missing, [])
  })

  it('is deterministic: the same aggregate always yields the same structure', () => {
    const input = aggregate({ profile: head({ about: 'x' }), achievements: [achievement(0)] })
    assert.deepEqual(computeCompletion(input), computeCompletion(input))
    assert.equal(computeCompletion(input).percent, COMPLETION_WEIGHTS.about + COMPLETION_WEIGHTS.achievements)
  })
})
