import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  CATEGORY_MODULES,
  completedSectionLabels,
  dashboardModel,
  greetingFor,
  improvementActions,
  missingSectionLabels,
  profileCounts,
  roleForCategory,
  roleStanding,
} from '../src/lib/profile/dashboard.ts'
import { formatAchievementDate, formatEducationPeriod, formatExperiencePeriod } from '../src/lib/profile/display.ts'
import { sampleUser } from './support/fakeApi.ts'
import { emptyProfile, fullProfile, partialProfile, sampleAchievement, sampleEducation, sampleExperience } from './support/fakeProfileApi.ts'

describe('dashboard model: completion and counts come from the backend answer', () => {
  it('lists improvement actions for the missing sections, highest weight first, with the backend weights', () => {
    const actions = improvementActions(partialProfile)
    assert.deepEqual(
      actions.map((action) => [action.key, action.weight, action.tab]),
      [
        ['about', 20, 'personal'],
        ['education', 15, 'education'],
        ['experience', 15, 'experience'],
        ['location', 10, 'personal'],
        ['achievements', 10, 'achievements'],
      ],
    )
    assert.deepEqual(improvementActions(fullProfile), [])
    assert.equal(improvementActions(emptyProfile).length, 7)
  })

  it('uses the weights the response carries rather than fixed numbers', () => {
    const reweighted = {
      ...partialProfile,
      completion: { ...partialProfile.completion, sections: partialProfile.completion.sections.map((section) => ({ ...section, weight: section.key === 'location' ? 60 : section.weight })) },
    }
    assert.equal(improvementActions(reweighted)[0]?.key, 'location')
  })

  it('counts records and labels completed and missing sections', () => {
    assert.deepEqual(profileCounts(fullProfile), { education: 1, experience: 1, skills: 3, achievements: 1 })
    assert.deepEqual(profileCounts(emptyProfile), { education: 0, experience: 0, skills: 0, achievements: 0 })
    assert.deepEqual(completedSectionLabels(partialProfile), ['Headline', 'Skills'])
    assert.deepEqual(missingSectionLabels(partialProfile), ['About you', 'Location', 'Education', 'Experience', 'Achievements'])
  })

  it('greets by the hour', () => {
    assert.equal(greetingFor(8), 'Good morning')
    assert.equal(greetingFor(13), 'Good afternoon')
    assert.equal(greetingFor(20), 'Good evening')
    assert.equal(greetingFor(2), 'Good evening')
  })
})

describe('dashboard model: category and role standing', () => {
  it('maps mentor and recruiter categories to a role and the others to none', () => {
    assert.equal(roleForCategory('mentor'), 'mentor')
    assert.equal(roleForCategory('recruiter'), 'recruiter')
    assert.equal(roleForCategory('student'), null)
    assert.equal(roleForCategory('professional'), null)
  })

  it('role standing comes from capabilities and role requests, never from the category', () => {
    assert.deepEqual(roleStanding({ capabilities: ['mentor:access'], roleRequests: [] }, 'mentor'), { kind: 'granted' })
    const pending = { role: 'mentor' as const, status: 'pending' as const, requestedAt: '2026-12-01T10:00:00.000Z', decidedAt: null }
    assert.deepEqual(roleStanding({ capabilities: [], roleRequests: [pending] }, 'mentor'), { kind: 'requested', request: pending })
    assert.deepEqual(roleStanding({ capabilities: [], roleRequests: [pending] }, 'recruiter'), { kind: 'none' })
    assert.deepEqual(roleStanding(null, 'mentor'), { kind: 'none' })
    const mentorCategoryNoRows = dashboardModel({ ...sampleUser.account, category: 'mentor' }, { capabilities: [], roleRequests: [] })
    assert.deepEqual(mentorCategoryNoRows.standing, { kind: 'none' }, 'a mentor category with no approved row has nothing')
    const studentWithMentorAccess = dashboardModel(sampleUser.account, { capabilities: ['mentor:access'], roleRequests: [] })
    assert.equal(studentWithMentorAccess.role, null, 'the dashboard card follows the category; the guard follows the capability')
  })

  it('every category lists its modules with an honest status: available ones link to a portal page, planned ones link nowhere', () => {
    for (const category of ['student', 'professional', 'mentor', 'recruiter'] as const) {
      const model = dashboardModel({ ...sampleUser.account, category }, sampleUser.authorization)
      assert.equal(model.category, category)
      assert.equal(model.displayName, 'Test User')
      assert.ok(model.modules.length >= 3)
      assert.equal(model.modules, CATEGORY_MODULES[category])
      for (const module of model.modules) {
        assert.ok(module.status === 'available' || module.status === 'planned')
        if (module.status === 'available') assert.match(module.to, /^\/portal\//, 'an available module opens a portal page')
        else assert.equal('to' in module, false, 'a planned module has no page')
        assert.ok(!/\d/.test(module.description), 'no counts in the module copy')
      }
    }
  })

  it('a student gets the pathways, course outlines, sessions and the mentor directory, and applications stay planned', () => {
    const titles = CATEGORY_MODULES.student.map((module) => `${module.title}:${module.status}`)
    assert.deepEqual(titles, [
      'Career pathways:available',
      'Course outlines:available',
      'Sessions and events:available',
      'Find a mentor:available',
      'Applications and enrolment:planned',
    ])
    const recruiter = CATEGORY_MODULES.recruiter
    assert.ok(recruiter.every((module) => module.status === 'planned'), 'recruiter tools do not exist yet')
  })
})

describe('display formatting', () => {
  it('formats periods and dates honestly', () => {
    assert.equal(formatEducationPeriod(sampleEducation), '2021 – Present')
    assert.equal(formatEducationPeriod({ startYear: 2019, endYear: 2023, isCurrent: false }), '2019 – 2023')
    assert.equal(formatEducationPeriod({ startYear: 2019, endYear: null, isCurrent: false }), '2019 – end not given')
    assert.equal(formatExperiencePeriod(sampleExperience), 'June 2025 – August 2025')
    assert.equal(formatExperiencePeriod({ ...sampleExperience, endYear: null, endMonth: null, isCurrent: true }), 'June 2025 – Present')
    assert.equal(formatAchievementDate(sampleAchievement), 'Issued March 2025')
    assert.equal(formatAchievementDate({ issuedYear: 2024, issuedMonth: null }), 'Issued 2024')
    assert.equal(formatAchievementDate({ issuedYear: null, issuedMonth: null }), '')
  })
})
