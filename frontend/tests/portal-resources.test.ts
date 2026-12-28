import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { courses } from '../src/data/courses.ts'
import { events } from '../src/data/events.ts'
import { opportunities } from '../src/data/opportunities.ts'
import { PORTAL_NAV, portalNavFor } from '../src/lib/portal/navigation.ts'
import { countLabel, courseBrowseUrl, courseSummary, pathwayBrowseUrl, pathwaySummary, sessionSummary } from '../src/lib/portal/resources.ts'

describe('portal resources: every number is a count of records that exist', () => {
  it('counts the informational pathways by category and in total, from the same data as the public page', () => {
    const summary = pathwaySummary()
    assert.equal(summary.total, opportunities.length)
    assert.equal(
      summary.byCategory.reduce((sum, entry) => sum + entry.count, 0),
      opportunities.length,
      'every pathway is in exactly one category',
    )
    assert.deepEqual(
      summary.byCategory.map((entry) => entry.category),
      ['Jobs', 'Internships', 'Scholarships', 'Fellowships', 'Workshops', 'Competitions'],
    )
  })

  it('counts the course outlines by the category the public page assigns them', () => {
    const summary = courseSummary()
    assert.equal(summary.total, courses.length)
    assert.equal(summary.byCategory.reduce((sum, entry) => sum + entry.count, 0), courses.length)
    assert.ok(summary.byCategory.length >= 10)
  })

  it('splits the sessions into upcoming (soonest first) and held, by the clock given', () => {
    const latest = Math.max(...events.map((event) => new Date(event.dateTime).getTime()))
    const afterAll = sessionSummary(latest + 365 * 24 * 60 * 60 * 1000)
    assert.deepEqual(afterAll.upcoming, [])
    assert.equal(afterAll.completed, events.length)

    const beforeAll = sessionSummary(0)
    assert.equal(beforeAll.upcoming.length, events.length)
    assert.equal(beforeAll.completed, 0)
    for (let i = 1; i < beforeAll.upcoming.length; i += 1) {
      assert.ok(new Date(beforeAll.upcoming[i - 1]!.dateTime).getTime() <= new Date(beforeAll.upcoming[i]!.dateTime).getTime(), 'soonest first')
    }
  })

  it('links browsing to the public pages with the category in the query, never to a portal copy', () => {
    assert.equal(pathwayBrowseUrl(), '/opportunities')
    assert.equal(pathwayBrowseUrl('Internships'), '/opportunities?category=Internships')
    assert.equal(courseBrowseUrl(), '/learning')
    assert.equal(courseBrowseUrl('Cloud & DevOps'), '/learning?category=Cloud%20%26%20DevOps')
  })

  it('labels counts honestly, including none', () => {
    assert.equal(countLabel(0, 'pathway'), 'No pathways')
    assert.equal(countLabel(1, 'pathway'), '1 pathway')
    assert.equal(countLabel(2, 'pathway'), '2 pathways')
    assert.equal(countLabel(1, 'session has been held', 'sessions have been held'), '1 session has been held')
  })
})

describe('portal navigation', () => {
  it('shows the same member pages to everyone and a gated area only with its capability', () => {
    assert.deepEqual(
      PORTAL_NAV.map((item) => item.to),
      ['/portal', '/portal/profile', '/portal/opportunities', '/portal/learning', '/portal/events', '/portal/mentors'],
    )
    assert.deepEqual(portalNavFor(null), [...PORTAL_NAV])
    assert.deepEqual(portalNavFor({ capabilities: [], roleRequests: [] }), [...PORTAL_NAV])
    assert.deepEqual(
      portalNavFor({ capabilities: [], roleRequests: [{ role: 'mentor', status: 'pending', requestedAt: '2026-12-01T10:00:00.000Z', decidedAt: null }] }).map((item) => item.to),
      PORTAL_NAV.map((item) => item.to),
      'a pending request grants nothing',
    )
    assert.deepEqual(
      portalNavFor({ capabilities: ['mentor:access'], roleRequests: [] }).map((item) => item.to),
      [...PORTAL_NAV.map((item) => item.to), '/portal/mentor'],
    )
    assert.deepEqual(
      portalNavFor({ capabilities: ['recruiter:access', 'mentor:access'], roleRequests: [] }).map((item) => item.label),
      [...PORTAL_NAV.map((item) => item.label), 'Mentor portal', 'Recruiter portal'],
    )
  })
})
