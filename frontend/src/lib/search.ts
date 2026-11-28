/**
 * Local content search over the static data modules (opportunities,
 * courses and events). Everything here is synchronous and deterministic:
 * the same query always produces the same ordered results.
 *
 * No React, no network, no external search service. The index is built
 * once when the module loads, so a search is a scan over fewer than a
 * hundred pre-normalized records.
 */

import type { Course, CourseCategory, Opportunity } from '../types/content'
import { opportunities } from '../data/opportunities'
import { courses, getCourseCategory } from '../data/courses'
import {
  events,
  formatEventDate,
  getEventStatus,
  type EventItem,
  type EventStatus,
} from '../data/events'

// ---------------------------------------------------------------------------
// Normalization (shared with the Opportunities page)
// ---------------------------------------------------------------------------

/**
 * Query word aliases. An alias is an additional spelling of the typed
 * word, never a replacement, so literal matches are never lost.
 */
export const searchAliases: Record<string, string> = {
  job: 'jobs',
  internship: 'internships',
  scholarship: 'scholarships',
  fellowship: 'fellowships',
  workshop: 'workshops',
  competition: 'competitions',
  hackathon: 'competitions',
  developer: 'software',
  programming: 'software',
  ai: 'artificial intelligence',
  cloud: 'cloud',
  beginner: 'entry-level',
  fresher: 'entry-level',
  freshers: 'entry-level',
  graduate: 'graduate',
  remote: 'remote',
  online: 'online',
}

/**
 * Lower-cases, replaces punctuation other than + # . with spaces and
 * collapses whitespace. "C#", "C++" and "Node.js" survive; "AI & Data"
 * becomes "ai data".
 */
export function normalizeSearchText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9+#.\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Longest query accepted from a URL or input; longer values are cut. */
export const MAX_QUERY_LENGTH = 200

/**
 * Trims, collapses whitespace and caps a raw query string (from an input or
 * a URL parameter). Case is kept so the visitor sees what they typed.
 */
export function sanitizeQuery(value: string | null | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_QUERY_LENGTH)
}

/** Reads the `q` parameter from a URL query string, trimmed and capped. */
export function readQueryParam(params: URLSearchParams): string {
  return sanitizeQuery(params.get('q'))
}

/**
 * Builds a relative URL with URLSearchParams encoding. Empty and undefined
 * values are left out so URLs stay short.
 */
export function buildSearchUrl(
  path: string,
  params: Record<string, string | number | undefined>,
): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === '') continue
    search.set(key, String(value))
  }
  const query = search.toString()
  return query ? `${path}?${query}` : path
}

// ---------------------------------------------------------------------------
// Result model
// ---------------------------------------------------------------------------

export type SearchScope = 'all' | 'opportunities' | 'courses' | 'events'

export const searchScopes: { id: SearchScope; label: string }[] = [
  { id: 'all', label: 'All content' },
  { id: 'opportunities', label: 'Opportunities' },
  { id: 'courses', label: 'Courses' },
  { id: 'events', label: 'Events' },
]

export function isSearchScope(value: string | null): value is SearchScope {
  return searchScopes.some((scope) => scope.id === value)
}

export type SearchResultType = 'opportunity' | 'course' | 'event'

export const searchResultTypeLabels: Record<SearchResultType, string> = {
  opportunity: 'Opportunity',
  course: 'Course',
  event: 'Event',
}

export type SearchResult = {
  /** Unique across all content types, e.g. "course-5". */
  key: string
  type: SearchResultType
  id: number | string
  title: string
  /** Category shown on the destination page. */
  category: string
  /** One-line summary for the result card. */
  summary: string
  /** Short facts shown beside the category (level, format, date, speaker). */
  details: string[]
  /** Destination on an existing public page. */
  href: string
  /** Ranking score; higher is more relevant. */
  score: number
  /** Only for events: whether the session is still to come. */
  eventStatus?: EventStatus
}

// ---------------------------------------------------------------------------
// Index
// ---------------------------------------------------------------------------

type IndexedRecord = {
  type: SearchResultType
  id: number | string
  title: string
  category: string
  summary: string
  details: string[]
  /** Normalized fields, matched in this priority order. */
  fields: {
    title: string
    category: string
    tags: string
    body: string
  }
  event?: EventItem
}

function indexOpportunity(item: Opportunity): IndexedRecord {
  return {
    type: 'opportunity',
    id: item.id,
    title: item.title,
    category: item.category,
    summary: item.summary,
    details: [item.level, item.format],
    fields: {
      title: normalizeSearchText(item.title),
      category: normalizeSearchText(`${item.category} ${item.field}`),
      tags: normalizeSearchText(
        [...item.skills, ...item.benefits, item.level, item.location, item.format].join(' '),
      ),
      body: normalizeSearchText(
        [item.summary, item.description, item.eligibility, item.deadline].join(' '),
      ),
    },
  }
}

function indexCourse(item: Course): IndexedRecord {
  const category: CourseCategory = getCourseCategory(item)
  return {
    type: 'course',
    id: item.id,
    title: item.title,
    category,
    summary: item.description,
    details: [item.level, item.subjectArea],
    fields: {
      title: normalizeSearchText(item.title),
      category: normalizeSearchText(`${category} ${item.subjectArea}`),
      tags: normalizeSearchText(
        [...item.skills, ...item.tools, ...item.careers, item.level].join(' '),
      ),
      body: normalizeSearchText(item.description),
    },
  }
}

function indexEvent(item: EventItem): IndexedRecord {
  return {
    type: 'event',
    id: item.id,
    title: item.title,
    category: item.category,
    summary: item.description,
    details: [formatEventDate(item.dateTime), item.speaker],
    fields: {
      title: normalizeSearchText(item.title),
      category: normalizeSearchText(item.category),
      tags: normalizeSearchText(
        [...item.topics, item.speaker, item.speakerRole].join(' '),
      ),
      body: normalizeSearchText(item.description),
    },
    event: item,
  }
}

/** Built once per page load from the shared data modules. */
const searchIndex: IndexedRecord[] = [
  ...opportunities.map(indexOpportunity),
  ...courses.map(indexCourse),
  ...events.map(indexEvent),
]

// ---------------------------------------------------------------------------
// Matching and ranking
// ---------------------------------------------------------------------------

const scopeTypes: Record<SearchScope, SearchResultType[]> = {
  all: ['opportunity', 'course', 'event'],
  opportunities: ['opportunity'],
  courses: ['course'],
  events: ['event'],
}

const typeOrder: Record<SearchResultType, number> = {
  opportunity: 0,
  course: 1,
  event: 2,
}

const WEIGHT = {
  exactTitle: 100,
  titlePhrase: 60,
  /** Extra when the title begins with the query ("Python …" over "… Python"). */
  titleStart: 10,
  titleTerm: 20,
  categoryTerm: 12,
  tagTerm: 8,
  bodyTerm: 3,
} as const

/**
 * The typed word plus its alias spelling, when one exists. The alias is
 * normalized the same way as the indexed text so "entry-level" can match
 * "Entry-Level Role".
 */
function termVariants(term: string): string[] {
  const alias = searchAliases[term]
  const normalizedAlias = alias ? normalizeSearchText(alias) : ''
  return normalizedAlias && normalizedAlias !== term ? [term, normalizedAlias] : [term]
}

/**
 * True when `needle` starts a word in the normalized `text`. Word-prefix
 * matching keeps "pyth" matching "Python" while stopping short terms such
 * as "ai" from matching inside "blockchain" or "training".
 */
function containsTerm(text: string, needle: string): boolean {
  return ` ${text} `.includes(` ${needle}`)
}

function includesAny(text: string, variants: string[]): boolean {
  return variants.some((variant) => containsTerm(text, variant))
}

/**
 * Splits a raw query into the words that must match. Single letters
 * ("s" from "Master's") match almost everything, so they are ignored
 * whenever the query has a longer word to match on.
 */
export function tokenizeQuery(rawQuery: string): string[] {
  const words = normalizeSearchText(sanitizeQuery(rawQuery)).split(' ').filter(Boolean)
  const longer = words.filter((word) => word.length > 1)
  return longer.length > 0 ? longer : words
}

/**
 * True when every term (or its alias spelling) starts a word in the
 * normalized `text`. Shared by the global search and the Opportunities
 * page so both agree on what a query matches.
 */
export function matchesTerms(text: string, terms: string[]): boolean {
  return terms.every((term) => includesAny(text, termVariants(term)))
}

/**
 * Scores one record against the normalized query. Returns 0 when any query
 * word is missing from every field (all words must match somewhere).
 */
function scoreRecord(record: IndexedRecord, query: string, terms: string[]): number {
  let score = 0

  if (record.fields.title === query) {
    score += WEIGHT.exactTitle
  } else if (containsTerm(record.fields.title, query)) {
    score += WEIGHT.titlePhrase
    if (record.fields.title.startsWith(query)) score += WEIGHT.titleStart
  }

  for (const term of terms) {
    const variants = termVariants(term)
    if (includesAny(record.fields.title, variants)) {
      score += WEIGHT.titleTerm
    } else if (includesAny(record.fields.category, variants)) {
      score += WEIGHT.categoryTerm
    } else if (includesAny(record.fields.tags, variants)) {
      score += WEIGHT.tagTerm
    } else if (includesAny(record.fields.body, variants)) {
      score += WEIGHT.bodyTerm
    } else {
      return 0
    }
  }

  return score
}

function destinationFor(record: IndexedRecord, rawQuery: string): string {
  switch (record.type) {
    case 'opportunity':
      // The page opens the item's detail view from `item` and keeps the
      // visitor's own query for the list behind it.
      return buildSearchUrl('/opportunities', { q: rawQuery, item: record.id })
    case 'course':
      return buildSearchUrl('/learning', { q: rawQuery, item: record.id })
    case 'event':
      // The Events page has no detail view; its search is a plain substring
      // match, so the exact title always lists the session.
      return buildSearchUrl('/events', { q: record.title })
  }
}

function compareResults(a: SearchResult, b: SearchResult): number {
  if (b.score !== a.score) return b.score - a.score
  const titleA = normalizeSearchText(a.title)
  const titleB = normalizeSearchText(b.title)
  if (titleA !== titleB) return titleA < titleB ? -1 : 1
  if (typeOrder[a.type] !== typeOrder[b.type]) return typeOrder[a.type] - typeOrder[b.type]
  return String(a.id) < String(b.id) ? -1 : 1
}

export type SearchOptions = {
  scope?: SearchScope
  /** Current time in ms, used only to label events as upcoming or completed. */
  now?: number
}

/**
 * Searches the shared content. An empty or whitespace-only query returns no
 * results on purpose: the homepage should not list everything.
 *
 * Every query word must appear in the record (title, category, tags or
 * description). Exact title matches rank first, then title phrase matches,
 * then records scored by where each word was found.
 */
export function searchContent(rawQuery: string, options: SearchOptions = {}): SearchResult[] {
  const cleaned = sanitizeQuery(rawQuery)
  const query = normalizeSearchText(cleaned)
  const terms = tokenizeQuery(cleaned)
  if (terms.length === 0) return []

  const scope = options.scope ?? 'all'
  const now = options.now ?? Date.now()
  const allowed = scopeTypes[scope]
  const seen = new Set<string>()
  const results: SearchResult[] = []

  for (const record of searchIndex) {
    if (!allowed.includes(record.type)) continue
    const score = scoreRecord(record, query, terms)
    if (score === 0) continue

    const key = `${record.type}-${record.id}`
    if (seen.has(key)) continue
    seen.add(key)

    results.push({
      key,
      type: record.type,
      id: record.id,
      title: record.title,
      category: record.category,
      summary: record.summary,
      details: record.details,
      href: destinationFor(record, cleaned),
      score,
      eventStatus: record.event ? getEventStatus(record.event, now) : undefined,
    })
  }

  return results.sort(compareResults)
}

/** Number of results per content type, for scope labels. */
export function countResultsByType(results: SearchResult[]): Record<SearchResultType, number> {
  const counts: Record<SearchResultType, number> = { opportunity: 0, course: 0, event: 0 }
  for (const result of results) counts[result.type] += 1
  return counts
}

// ---------------------------------------------------------------------------
// Destination page parameter helpers
// ---------------------------------------------------------------------------

/**
 * Returns the category when it is one of the supported values, otherwise
 * null. Comparison is exact so URLs use the same spelling as the pages.
 */
export function parseCategoryParam<T extends string>(
  value: string | null,
  supported: readonly T[],
): T | null {
  return supported.includes(value as T) ? (value as T) : null
}

/** Opportunity for `?item=<id>`, or null when missing or unknown. */
export function findOpportunityByParam(value: string | null): Opportunity | null {
  if (!value) return null
  return opportunities.find((item) => String(item.id) === value) ?? null
}

/** Course for `?item=<id>`, or null when missing or unknown. */
export function findCourseByParam(value: string | null): Course | null {
  if (!value) return null
  return courses.find((item) => String(item.id) === value) ?? null
}
