import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { AppError, type ErrorDetail } from '../src/lib/errors.js'
import { VALIDATION_FAILED_CODE } from '../src/auth/validation.js'
import { PROFILE_TEXT_LIMITS } from '../src/db/constants.js'
import {
  achievementCreateSchema,
  achievementPatchSchema,
  educationCreateSchema,
  educationPatchSchema,
  experienceCreateSchema,
  experiencePatchSchema,
  parseProfileBody,
  PROFILE_FIELD_RULES,
  profilePatchSchema,
  skillsReplaceSchema,
} from '../src/profile/validation.js'

/** Runs the parser and returns the details of the validation failure, or fails the test if it passed. */
function failure(run: () => unknown): ErrorDetail[] {
  try {
    run()
  } catch (error) {
    assert.ok(error instanceof AppError, 'AppError expected')
    assert.equal(error.code, VALIDATION_FAILED_CODE)
    assert.equal(error.statusCode, 400)
    return [...(error.details ?? [])]
  }
  assert.fail('validation was expected to fail')
}

describe('profile validation: PATCH /me body', () => {
  it('normalises each field, turns empty optional text into null and keeps absent fields absent', () => {
    const parsed = parseProfileBody(profilePatchSchema, { headline: '  Senior \t Engineer ', about: ' line one \r\n\r\n\r\n line two ', location: '' })
    assert.deepEqual(parsed, { headline: 'Senior Engineer', about: 'line one\n\nline two', location: null })
    assert.equal('displayName' in parsed, false)
    assert.equal('visibility' in parsed, false)
    assert.deepEqual(parseProfileBody(profilePatchSchema, { about: null, visibility: 'members' }), { about: null, visibility: 'members' })
  })

  it('refuses an empty patch with a body-level rule', () => {
    assert.deepEqual(failure(() => parseProfileBody(profilePatchSchema, {})), [{ path: 'body', message: PROFILE_FIELD_RULES['body'] }])
    assert.deepEqual(failure(() => parseProfileBody(profilePatchSchema, [])), [{ path: 'body', message: 'must be a JSON object' }])
  })

  it('refuses unknown and protected account fields the same way', () => {
    for (const body of [{ email: 'x@example.test' }, { category: 'mentor' }, { status: 'suspended' }, { id: 'x' }, { roles: [] }, { termsVersion: '2' }, { headline: 'ok', accountId: 'x' }]) {
      const details = failure(() => parseProfileBody(profilePatchSchema, body))
      assert.ok(details.some((d) => d.path === 'body' && d.message === 'contains unknown fields'), JSON.stringify(body))
    }
  })

  it('applies the text limits in code points and refuses control characters with the fixed rule per field', () => {
    const long = '\u{1F600}'.repeat(PROFILE_TEXT_LIMITS.headline)
    assert.equal(parseProfileBody(profilePatchSchema, { headline: long }).headline, long, 'exactly at the limit passes')
    assert.deepEqual(failure(() => parseProfileBody(profilePatchSchema, { headline: `${long}x` })), [{ path: 'headline', message: PROFILE_FIELD_RULES['headline'] }])
    assert.deepEqual(failure(() => parseProfileBody(profilePatchSchema, { location: 'Kara\u0000chi' })), [{ path: 'location', message: PROFILE_FIELD_RULES['location'] }])
    assert.deepEqual(failure(() => parseProfileBody(profilePatchSchema, { about: 'bad\u0007bell' })), [{ path: 'about', message: PROFILE_FIELD_RULES['about'] }])
    assert.deepEqual(failure(() => parseProfileBody(profilePatchSchema, { headline: 'lone\ud800' })), [{ path: 'headline', message: PROFILE_FIELD_RULES['headline'] }])
    assert.deepEqual(failure(() => parseProfileBody(profilePatchSchema, { visibility: 'public' })), [{ path: 'visibility', message: PROFILE_FIELD_RULES['visibility'] }])
    assert.deepEqual(failure(() => parseProfileBody(profilePatchSchema, { displayName: '' })), [{ path: 'displayName', message: PROFILE_FIELD_RULES['displayName'] }])
    const several = failure(() => parseProfileBody(profilePatchSchema, { headline: 987654, about: true }))
    assert.deepEqual(several.map((d) => d.path).sort(), ['about', 'headline'])
    for (const detail of several) assert.ok(!detail.message.includes('987654') && !detail.message.includes('true'), 'no submitted value in a message')
  })
})

describe('profile validation: education', () => {
  it('fills defaults on create and normalises text', () => {
    const parsed = parseProfileBody(educationCreateSchema, { institution: ' NED  University ', qualification: 'BE', startYear: 2018 })
    assert.deepEqual(parsed, { institution: 'NED University', qualification: 'BE', fieldOfStudy: null, startYear: 2018, endYear: null, isCurrent: false, description: null })
  })

  it('requires the mandatory fields and enforces the year range with the fixed rules', () => {
    const details = failure(() => parseProfileBody(educationCreateSchema, { institution: 'x' }))
    assert.deepEqual(details.map((d) => d.path).sort(), ['qualification', 'startYear'])
    assert.deepEqual(failure(() => parseProfileBody(educationCreateSchema, { institution: 'x', qualification: 'y', startYear: 1899 })), [{ path: 'startYear', message: PROFILE_FIELD_RULES['startYear'] }])
    assert.deepEqual(failure(() => parseProfileBody(educationCreateSchema, { institution: 'x', qualification: 'y', startYear: 2020.5 })), [{ path: 'startYear', message: PROFILE_FIELD_RULES['startYear'] }])
    assert.deepEqual(failure(() => parseProfileBody(educationCreateSchema, { institution: 'x', qualification: 'y', startYear: 2020, endYear: 2101 })), [{ path: 'endYear', message: PROFILE_FIELD_RULES['endYear'] }])
    assert.deepEqual(failure(() => parseProfileBody(educationCreateSchema, { institution: 'x', qualification: 'y', startYear: 2020, isCurrent: 'yes' })), [{ path: 'isCurrent', message: PROFILE_FIELD_RULES['isCurrent'] }])
  })

  it('accepts a partial patch, refuses an empty one and refuses unknown fields', () => {
    assert.deepEqual(parseProfileBody(educationPatchSchema, { endYear: 2022, isCurrent: false }), { endYear: 2022, isCurrent: false })
    assert.deepEqual(parseProfileBody(educationPatchSchema, { description: '' }), { description: null })
    assert.deepEqual(failure(() => parseProfileBody(educationPatchSchema, {})), [{ path: 'body', message: PROFILE_FIELD_RULES['body'] }])
    assert.ok(failure(() => parseProfileBody(educationPatchSchema, { position: 0 })).some((d) => d.message === 'contains unknown fields'), 'position is server-side')
    assert.ok(failure(() => parseProfileBody(educationPatchSchema, { id: 'x', institution: 'y' })).some((d) => d.message === 'contains unknown fields'))
  })
})

describe('profile validation: experience', () => {
  it('fills defaults on create and validates months', () => {
    const parsed = parseProfileBody(experienceCreateSchema, { organization: 'Org', title: 'Engineer', startYear: 2021, startMonth: 3 })
    assert.deepEqual(parsed, { organization: 'Org', title: 'Engineer', location: null, startYear: 2021, startMonth: 3, endYear: null, endMonth: null, isCurrent: false, description: null })
    assert.deepEqual(failure(() => parseProfileBody(experienceCreateSchema, { organization: 'Org', title: 'Engineer', startYear: 2021, startMonth: 13 })), [{ path: 'startMonth', message: PROFILE_FIELD_RULES['startMonth'] }])
    assert.deepEqual(failure(() => parseProfileBody(experienceCreateSchema, { organization: 'Org', title: 'Engineer', startYear: 2021, startMonth: 1, endMonth: 0 })), [{ path: 'endMonth', message: PROFILE_FIELD_RULES['endMonth'] }])
  })

  it('accepts a patch that clears the end and refuses the description over its own limit', () => {
    assert.deepEqual(parseProfileBody(experiencePatchSchema, { endYear: null, endMonth: null, isCurrent: true }), { endYear: null, endMonth: null, isCurrent: true })
    const over = 'x'.repeat(PROFILE_TEXT_LIMITS.experienceDescription + 1)
    assert.deepEqual(failure(() => parseProfileBody(experiencePatchSchema, { description: over })), [{ path: 'description', message: PROFILE_FIELD_RULES['description'] }])
    assert.equal(parseProfileBody(experiencePatchSchema, { description: 'x'.repeat(PROFILE_TEXT_LIMITS.experienceDescription) }).description?.length, PROFILE_TEXT_LIMITS.experienceDescription)
  })
})

describe('profile validation: achievements', () => {
  it('requires a known kind and a title, and defaults the rest', () => {
    const parsed = parseProfileBody(achievementCreateSchema, { kind: 'certification', title: ' AWS  SAA ' })
    assert.deepEqual(parsed, { kind: 'certification', title: 'AWS SAA', issuer: null, issuedYear: null, issuedMonth: null, description: null })
    assert.deepEqual(failure(() => parseProfileBody(achievementCreateSchema, { kind: 'medal', title: 'x' })), [{ path: 'kind', message: PROFILE_FIELD_RULES['kind'] }])
    assert.deepEqual(failure(() => parseProfileBody(achievementCreateSchema, { kind: 'award' })), [{ path: 'title', message: PROFILE_FIELD_RULES['title'] }])
  })

  it('patches validate the same fields and refuse an empty body', () => {
    assert.deepEqual(parseProfileBody(achievementPatchSchema, { issuedYear: 2024, issuedMonth: 6 }), { issuedYear: 2024, issuedMonth: 6 })
    assert.deepEqual(failure(() => parseProfileBody(achievementPatchSchema, { issuedMonth: 12.5 })), [{ path: 'issuedMonth', message: PROFILE_FIELD_RULES['issuedMonth'] }])
    assert.deepEqual(failure(() => parseProfileBody(achievementPatchSchema, {})), [{ path: 'body', message: PROFILE_FIELD_RULES['body'] }])
  })
})

describe('profile validation: skills list', () => {
  it('normalises each label, defaults the level to null and keeps the submitted order', () => {
    const parsed = parseProfileBody(skillsReplaceSchema, { skills: [{ skill: ' TypeScript ' }, { skill: 'SQL', level: 'advanced' }, { skill: 'Go', level: null }] })
    assert.deepEqual(parsed, { skills: [{ skill: 'TypeScript', level: null }, { skill: 'SQL', level: 'advanced' }, { skill: 'Go', level: null }] })
    assert.deepEqual(parseProfileBody(skillsReplaceSchema, { skills: [] }), { skills: [] })
  })

  it('reports item problems at the item path with the field rule', () => {
    assert.deepEqual(failure(() => parseProfileBody(skillsReplaceSchema, { skills: [{ skill: 'ok' }, { skill: '' }] })), [{ path: 'skills.1.skill', message: PROFILE_FIELD_RULES['skill'] }])
    assert.deepEqual(failure(() => parseProfileBody(skillsReplaceSchema, { skills: [{ skill: 'ok', level: 'guru' }] })), [{ path: 'skills.0.level', message: PROFILE_FIELD_RULES['level'] }])
    assert.deepEqual(failure(() => parseProfileBody(skillsReplaceSchema, { skills: [{ skill: 'a\u0001b' }] })), [{ path: 'skills.0.skill', message: PROFILE_FIELD_RULES['skill'] }])
    assert.deepEqual(failure(() => parseProfileBody(skillsReplaceSchema, { skills: 'TypeScript' })), [{ path: 'skills', message: PROFILE_FIELD_RULES['skills'] }])
    assert.deepEqual(failure(() => parseProfileBody(skillsReplaceSchema, {})), [{ path: 'skills', message: PROFILE_FIELD_RULES['skills'] }])
    assert.ok(failure(() => parseProfileBody(skillsReplaceSchema, { skills: [{ skill: 'x', skillKey: 'x' }] })).some((d) => d.path === 'skills.0' && d.message === 'contains unknown fields'), 'the key is derived, never accepted')
    assert.ok(failure(() => parseProfileBody(skillsReplaceSchema, { skills: [{ skill: 'x', position: 3 }] })).some((d) => d.message === 'contains unknown fields'))
  })

  it('never includes a submitted value in a rule', () => {
    for (const message of Object.values(PROFILE_FIELD_RULES)) assert.ok(!/\$|\{|\}/.test(message))
  })
})
