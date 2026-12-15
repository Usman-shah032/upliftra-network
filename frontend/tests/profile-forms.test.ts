import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  achievementFormFrom,
  achievementPatchFrom,
  checkAchievementForm,
  checkEducationForm,
  checkExperienceForm,
  checkHeadForm,
  checkSkillDraft,
  educationFormFrom,
  educationPatchFrom,
  emptyAchievementForm,
  emptyEducationForm,
  emptyExperienceForm,
  experienceFormFrom,
  experiencePatchFrom,
  headFormDirty,
  headFormFrom,
  headPatchFrom,
  skillDraftFrom,
  skillsDirty,
} from '../src/lib/profile/forms.ts'
import { fullProfile, sampleAchievement, sampleEducation, sampleExperience, sampleSkills } from './support/fakeProfileApi.ts'

const today = { year: 2026, month: 12 }

describe('personal information form', () => {
  it('builds the patch from what changed, with null for a cleared optional field', () => {
    const head = fullProfile.profile
    const values = { ...headFormFrom(head), headline: '', location: ' Lahore, Pakistan ' }
    const check = checkHeadForm(values)
    assert.ok(check.ok)
    assert.deepEqual(headPatchFrom(head, check.value), { headline: null, location: 'Lahore, Pakistan' })
    assert.equal(headFormDirty(head, values), true)
  })

  it('sends nothing when the typed values normalise to the stored ones', () => {
    const head = fullProfile.profile
    const values = { ...headFormFrom(head), headline: `  ${head.headline}  ` }
    const check = checkHeadForm(values)
    assert.ok(check.ok)
    assert.equal(headPatchFrom(head, check.value), null)
    assert.equal(headFormDirty(head, values), false)
  })

  it('applies the display-name rules of the account (1 to 120 characters) and the head limits', () => {
    const base = headFormFrom(fullProfile.profile)
    const empty = checkHeadForm({ ...base, displayName: '   ' })
    assert.ok(!empty.ok && 'displayName' in empty.errors)
    const long = checkHeadForm({ ...base, headline: 'x'.repeat(121), about: 'y'.repeat(2001), location: 'z'.repeat(121) })
    assert.ok(!long.ok)
    assert.deepEqual(Object.keys(long.errors).sort(), ['about', 'headline', 'location'])
    const changedName = checkHeadForm({ ...base, displayName: 'New Name' })
    assert.ok(changedName.ok)
    assert.deepEqual(headPatchFrom(fullProfile.profile, changedName.value), { displayName: 'New Name' })
  })
})

describe('education form', () => {
  it('turns a valid form into the exact create body, with null for empty optional fields', () => {
    const check = checkEducationForm({ ...emptyEducationForm(), institution: ' Example  University ', qualification: 'BSc', startYear: '2021', isCurrent: true }, today)
    assert.ok(check.ok)
    assert.deepEqual(check.value, {
      institution: 'Example University',
      qualification: 'BSc',
      fieldOfStudy: null,
      startYear: 2021,
      endYear: null,
      isCurrent: true,
      description: null,
    })
  })

  it('reports required fields, bad years and date rules beside the field', () => {
    const missing = checkEducationForm(emptyEducationForm(), today)
    assert.ok(!missing.ok)
    assert.deepEqual(Object.keys(missing.errors).sort(), ['institution', 'qualification', 'startYear'])

    const future = checkEducationForm({ ...emptyEducationForm(), institution: 'a', qualification: 'b', startYear: '2027' }, today)
    assert.ok(!future.ok)
    assert.deepEqual(future.errors, { startYear: 'This cannot be in the future.' })

    const ordering = checkEducationForm({ ...emptyEducationForm(), institution: 'a', qualification: 'b', startYear: '2022', endYear: '2020' }, today)
    assert.ok(!ordering.ok)
    assert.deepEqual(ordering.errors, { endYear: 'The end cannot be before the start.' })
  })

  it('a current record ignores a typed end year and the patch carries only the changes', () => {
    const values = { ...educationFormFrom(sampleEducation), endYear: '2030', description: 'Thesis on graphs' }
    const check = checkEducationForm(values, today)
    assert.ok(check.ok)
    assert.equal(check.value.endYear, null)
    assert.deepEqual(educationPatchFrom(sampleEducation, check.value), { description: 'Thesis on graphs' })

    const unchanged = checkEducationForm(educationFormFrom(sampleEducation), today)
    assert.ok(unchanged.ok)
    assert.equal(educationPatchFrom(sampleEducation, unchanged.value), null)

    const finished = checkEducationForm({ ...educationFormFrom(sampleEducation), isCurrent: false, endYear: '2025', fieldOfStudy: '' }, today)
    assert.ok(finished.ok)
    assert.deepEqual(educationPatchFrom(sampleEducation, finished.value), { fieldOfStudy: null, endYear: 2025, isCurrent: false })
  })
})

describe('experience form', () => {
  it('requires the start month and year and pairs the end', () => {
    const missing = checkExperienceForm(emptyExperienceForm(), today)
    assert.ok(!missing.ok)
    assert.deepEqual(Object.keys(missing.errors).sort(), ['organization', 'startMonth', 'startYear', 'title'])

    const half = checkExperienceForm({ ...emptyExperienceForm(), organization: 'a', title: 'b', startYear: '2025', startMonth: '6', endYear: '2025' }, today)
    assert.ok(!half.ok)
    assert.deepEqual(half.errors, { endMonth: 'Enter the end year and month together.' })
  })

  it('creates the exact body and computes minimal patches', () => {
    const check = checkExperienceForm(experienceFormFrom(sampleExperience), today)
    assert.ok(check.ok)
    assert.deepEqual(check.value, {
      organization: 'Example Labs',
      title: 'Software engineering intern',
      location: 'Karachi, Pakistan',
      startYear: 2025,
      startMonth: 6,
      endYear: 2025,
      endMonth: 8,
      isCurrent: false,
      description: 'Built internal tools.',
    })
    assert.equal(experiencePatchFrom(sampleExperience, check.value), null)

    const current = checkExperienceForm({ ...experienceFormFrom(sampleExperience), isCurrent: true, endYear: '', endMonth: '', location: '' }, today)
    assert.ok(current.ok)
    assert.deepEqual(experiencePatchFrom(sampleExperience, current.value), { location: null, endYear: null, endMonth: null, isCurrent: true })
  })
})

describe('achievement form', () => {
  it('accepts every kind, needs a title, and pairs the month with the year', () => {
    for (const kind of ['qualification', 'certification', 'award', 'publication', 'other']) {
      const check = checkAchievementForm({ ...emptyAchievementForm(), kind, title: 'Title' }, today)
      assert.ok(check.ok)
      assert.equal(check.value.kind, kind)
    }
    const badKind = checkAchievementForm({ ...emptyAchievementForm(), kind: 'medal', title: 'Title' }, today)
    assert.ok(!badKind.ok && 'kind' in badKind.errors)
    const monthOnly = checkAchievementForm({ ...emptyAchievementForm(), title: 'Title', issuedMonth: '3' }, today)
    assert.ok(!monthOnly.ok)
    assert.deepEqual(monthOnly.errors, { issuedMonth: 'Choose the year as well as the month.' })
  })

  it('computes minimal patches with null for cleared fields', () => {
    const cleared = checkAchievementForm({ ...achievementFormFrom(sampleAchievement), issuer: '', issuedYear: '', issuedMonth: '' }, today)
    assert.ok(cleared.ok)
    assert.deepEqual(achievementPatchFrom(sampleAchievement, cleared.value), { issuer: null, issuedYear: null, issuedMonth: null })
    const same = checkAchievementForm(achievementFormFrom(sampleAchievement), today)
    assert.ok(same.ok)
    assert.equal(achievementPatchFrom(sampleAchievement, same.value), null)
  })
})

describe('skills draft', () => {
  it('is dirty when labels, levels or order differ from the stored list', () => {
    const draft = skillDraftFrom(sampleSkills)
    assert.equal(skillsDirty(sampleSkills, draft), false)
    assert.equal(skillsDirty(sampleSkills, [...draft].reverse()), true)
    assert.equal(skillsDirty(sampleSkills, draft.map((entry, index) => (index === 1 ? { ...entry, level: 'expert' } : entry))), true)
    assert.equal(skillsDirty(sampleSkills, draft.slice(1)), true)
  })

  it('produces the PUT body without positions and reports duplicates at skills.<i>.skill', () => {
    const ok = checkSkillDraft([{ skill: 'TypeScript', level: 'advanced' }, { skill: 'Rust', level: null }])
    assert.ok(ok.ok)
    assert.deepEqual(ok.value, [{ skill: 'TypeScript', level: 'advanced' }, { skill: 'Rust', level: null }])
    const duplicate = checkSkillDraft([{ skill: 'React', level: null }, { skill: ' react ', level: null }, { skill: '   ', level: null }])
    assert.ok(!duplicate.ok)
    assert.deepEqual(Object.keys(duplicate.errors).sort(), ['skills.1.skill', 'skills.2.skill'])
  })
})
