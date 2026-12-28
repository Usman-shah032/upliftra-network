import { courseCategories, courses, getCourseCategory } from '../../data/courses.ts'
import { events, getEventStatus, type EventItem } from '../../data/events.ts'
import { opportunities, opportunityCategories } from '../../data/opportunities.ts'
import type { CourseCategory, OpportunityCategory } from '../../types/content.ts'

/**
 * What the portal can honestly say about the site's content today, as pure
 * functions of the static data modules the public pages render. Every
 * number is a count of records that exist in those modules; nothing is
 * estimated. The pathways are informational (not live vacancies), the
 * courses are outlines (no enrolment), and the events are real sessions
 * (held or scheduled); the pages say so next to every count.
 */

export type CategoryCount<T extends string> = { category: T; count: number }

export type PathwaySummary = {
  total: number
  /** Every category the public page offers, in its order, including those with no pathway yet. */
  byCategory: CategoryCount<OpportunityCategory>[]
}

export function pathwaySummary(): PathwaySummary {
  const byCategory = opportunityCategories.map((category) => ({ category, count: opportunities.filter((entry) => entry.category === category).length }))
  return { total: opportunities.length, byCategory }
}

export type CourseSummary = {
  total: number
  byCategory: CategoryCount<CourseCategory>[]
}

export function courseSummary(): CourseSummary {
  const counts = new Map<CourseCategory, number>(courseCategories.map((category) => [category, 0]))
  for (const course of courses) {
    const category = getCourseCategory(course)
    counts.set(category, (counts.get(category) ?? 0) + 1)
  }
  return { total: courses.length, byCategory: courseCategories.map((category) => ({ category, count: counts.get(category) ?? 0 })) }
}

export type SessionSummary = {
  /** Sessions that have not ended yet, soonest first. */
  upcoming: EventItem[]
  /** How many sessions were held. */
  completed: number
}

export function sessionSummary(now: number): SessionSummary {
  const upcoming = events
    .filter((event) => getEventStatus(event, now) === 'Upcoming')
    .sort((a, b) => new Date(a.dateTime).getTime() - new Date(b.dateTime).getTime())
  return { upcoming, completed: events.length - upcoming.length }
}

/** The public page that browses a category, so the portal never duplicates the browsing UI. */
export function pathwayBrowseUrl(category?: OpportunityCategory): string {
  return category === undefined ? '/opportunities' : `/opportunities?category=${encodeURIComponent(category)}`
}

export function courseBrowseUrl(category?: CourseCategory): string {
  return category === undefined ? '/learning' : `/learning?category=${encodeURIComponent(category)}`
}

/** "1 pathway", "12 pathways", "No pathways". */
export function countLabel(count: number, singular: string, plural = `${singular}s`): string {
  if (count === 0) return `No ${plural}`
  return `${count} ${count === 1 ? singular : plural}`
}
