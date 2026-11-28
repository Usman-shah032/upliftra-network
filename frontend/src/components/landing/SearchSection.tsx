import { useCallback, useId, useMemo, useState, type FormEvent } from 'react'
import { ArrowRight, SearchX } from 'lucide-react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'

import Badge from '../ui/Badge'
import Button from '../ui/Button'
import SearchInput from '../ui/SearchInput'
import Tabs from '../ui/Tabs'
import EmptyState from '../feedback/EmptyState'
import { useNow } from '../../hooks/useNow'
import { opportunities } from '../../data/opportunities'
import { courses } from '../../data/courses'
import { events } from '../../data/events'
import {
  buildSearchUrl,
  countResultsByType,
  isSearchScope,
  readQueryParam,
  sanitizeQuery,
  searchContent,
  searchResultTypeLabels,
  searchScopes,
  type SearchResult,
  type SearchScope,
} from '../../lib/search'

/** Results shown before the visitor asks for the rest. */
const PREVIEW_LIMIT = 6

/* Content type pill: three distinct treatments, each readable on white. */
const typeBadgeClasses: Record<SearchResult['type'], string> = {
  opportunity: 'bg-brand-50 text-brand-700',
  course: 'bg-navy-900 text-white',
  event: 'border border-line bg-surface text-ink',
}

/** Where each content type can be explored further with the same query. */
const browseLinks: { type: SearchResult['type']; label: string; path: string }[] = [
  { type: 'opportunity', label: 'Opportunities', path: '/opportunities' },
  { type: 'course', label: 'Learning Hub', path: '/learning' },
  { type: 'event', label: 'Events', path: '/events' },
]

const inlineLinkClass =
  'inline-flex min-h-9 items-center gap-1 rounded-sm text-sm font-semibold text-brand-600 transition-colors duration-150 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30'

function ResultCard({ result }: { result: SearchResult }) {
  return (
    <li>
      <Link
        to={result.href}
        className="flex h-full flex-col rounded-card border border-line bg-surface p-5 transition-[border-color,box-shadow] duration-200 hover:border-brand-200 hover:shadow-float focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider ${typeBadgeClasses[result.type]}`}
          >
            {searchResultTypeLabels[result.type]}
          </span>
          <Badge>{result.category}</Badge>
          {result.eventStatus && (
            <Badge variant={result.eventStatus === 'Upcoming' ? 'success' : 'default'}>
              {result.eventStatus}
            </Badge>
          )}
        </div>
        <h3 className="mt-3 text-subheading text-navy-900">{result.title}</h3>
        <p className="mt-2 line-clamp-2 flex-1 text-supporting text-muted">{result.summary}</p>
        <p className="mt-3 text-meta text-subtle">{result.details.join(' · ')}</p>
      </Link>
    </li>
  )
}

/** Scope as stored in the URL; 'all' is the default and is never written. */
function readScopeParam(params: URLSearchParams): SearchScope {
  const value = params.get('scope')
  return isSearchScope(value) ? value : 'all'
}

/**
 * Homepage search over the shared opportunities, courses and events data.
 * Matching runs locally in the browser (see lib/search.ts); there is no
 * network request, so no loading state is shown.
 *
 * The applied query and scope live in the URL (/?q=python&scope=courses)
 * so Back, Forward, refresh and direct links restore the same results.
 * The text being typed stays local until it is applied.
 */
function SearchSection() {
  const now = useNow()
  const inputId = useId()
  const statusId = useId()
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams] = useSearchParams()

  const applied = readQueryParam(searchParams)
  const scope = readScopeParam(searchParams)

  const [draft, setDraft] = useState(applied)
  const [showAll, setShowAll] = useState(false)

  // Follow the URL when it changes (Back, Forward, a link) without
  // disturbing text that is still being typed for the same query.
  const [syncedApplied, setSyncedApplied] = useState(applied)
  if (applied !== syncedApplied) {
    setSyncedApplied(applied)
    if (sanitizeQuery(draft) !== applied) setDraft(applied)
  }

  // A new query or scope starts from the short preview again.
  const resultsKey = `${scope}:${applied}`
  const [shownKey, setShownKey] = useState(resultsKey)
  if (shownKey !== resultsKey) {
    setShownKey(resultsKey)
    setShowAll(false)
  }

  /**
   * Writes the query and scope to the URL, keeping unrelated parameters
   * and the hash. Debounced typing and scope changes replace the current
   * entry so the history does not fill with partial queries; an explicit
   * submit (Enter or the button) pushes one. Nothing happens when the URL
   * would not change.
   */
  const updateUrl = useCallback(
    (next: { q?: string; scope?: SearchScope }, replace: boolean) => {
      const params = new URLSearchParams(location.search)
      const q = next.q === undefined ? readQueryParam(params) : sanitizeQuery(next.q)
      const nextScope = next.scope ?? readScopeParam(params)
      if (q) params.set('q', q)
      else params.delete('q')
      if (nextScope !== 'all') params.set('scope', nextScope)
      else params.delete('scope')

      const search = params.toString()
      const target = search ? `?${search}` : ''
      if (target === location.search) return
      navigate(
        { pathname: location.pathname, search: target, hash: location.hash },
        { replace },
      )
    },
    [location.hash, location.pathname, location.search, navigate],
  )

  // Debounced typing (SearchInput) and clearing: replace, never push.
  const apply = useCallback(
    (value: string) => updateUrl({ q: value }, true),
    [updateUrl],
  )

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    updateUrl({ q: draft }, false)
  }

  function handleChange(value: string) {
    setDraft(value)
    // Clearing the box (typing or the × button) clears results at once
    // instead of waiting for the debounce.
    if (value.trim() === '') apply('')
  }

  function handleScopeChange(next: string) {
    if (isSearchScope(next)) updateUrl({ scope: next }, true)
  }

  const allResults = useMemo(
    () => searchContent(applied, { scope: 'all', now }),
    [applied, now],
  )
  const results = useMemo(
    () => (scope === 'all' ? allResults : searchContent(applied, { scope, now })),
    [allResults, applied, scope, now],
  )
  const counts = countResultsByType(allResults)
  const scopeCounts: Record<SearchScope, number> = {
    all: allResults.length,
    opportunities: counts.opportunity,
    courses: counts.course,
    events: counts.event,
  }

  const visible = showAll ? results : results.slice(0, PREVIEW_LIMIT)
  const hiddenCount = results.length - visible.length
  const scopeLabel = searchScopes.find((item) => item.id === scope)?.label ?? 'All content'

  let statusText: string
  if (!applied) {
    statusText = `Search ${opportunities.length} career pathways, ${courses.length} courses and ${events.length} sessions by title, category, skills or tools.`
  } else if (results.length === 0) {
    statusText = `No results for “${applied}” in ${scopeLabel.toLowerCase()}.`
  } else {
    const noun = results.length === 1 ? 'result' : 'results'
    statusText =
      hiddenCount > 0
        ? `${results.length} ${noun} for “${applied}” in ${scopeLabel.toLowerCase()}. Showing the first ${visible.length}.`
        : `${results.length} ${noun} for “${applied}” in ${scopeLabel.toLowerCase()}.`
  }

  const resultsPanel = !applied ? (
    <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-supporting text-muted">
      <span>Or browse everything:</span>
      {browseLinks.map((link) => (
        <Link key={link.type} to={link.path} className={inlineLinkClass}>
          {link.label}
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      ))}
    </p>
  ) : results.length === 0 ? (
    <EmptyState
      icon={<SearchX className="h-6 w-6" aria-hidden="true" />}
      title={`No results for “${applied}”`}
      description="Try another keyword, a broader term or a different scope. Content is matched by title, category, skills, tools and description."
      action={
        <div className="flex flex-wrap justify-center gap-x-5 gap-y-1">
          {browseLinks.map((link) => (
            <Link key={link.type} to={link.path} className={inlineLinkClass}>
              Browse {link.label}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          ))}
        </div>
      }
    />
  ) : (
    <>
      <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {visible.map((result) => (
          <ResultCard key={result.key} result={result} />
        ))}
      </ul>

      <div className="mt-6 flex flex-col gap-4 border-t border-line pt-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-supporting text-muted">
          <span className="font-semibold text-ink">Continue on a page:</span>
          {browseLinks
            .filter((link) => counts[link.type] > 0)
            .map((link) => (
              <Link
                key={link.type}
                to={buildSearchUrl(link.path, { q: applied })}
                className={inlineLinkClass}
              >
                {link.label} ({counts[link.type]})
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            ))}
        </div>

        {results.length > PREVIEW_LIMIT && (
          <Button
            type="button"
            variant="outline"
            onClick={() => setShowAll((value) => !value)}
            className="shrink-0"
          >
            {showAll ? 'Show fewer results' : `Show all ${results.length} results`}
          </Button>
        )}
      </div>
    </>
  )

  const tabs = searchScopes.map((item) => ({
    id: item.id,
    label: applied ? `${item.label} (${scopeCounts[item.id]})` : item.label,
    content: resultsPanel,
  }))

  return (
    <section className="border-b border-line bg-surface" aria-labelledby="site-search-heading">
      <div className="container-page py-10 sm:py-12 lg:py-14">
        <div className="max-w-2xl">
          <p className="text-eyebrow text-brand-600">Search</p>
          <h2 id="site-search-heading" className="mt-2 text-heading text-navy-900">
            Find opportunities, courses and events.
          </h2>
        </div>

        <form
          role="search"
          onSubmit={handleSubmit}
          className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-end"
        >
          <div className="min-w-0 flex-1">
            <label htmlFor={inputId} className="mb-2 block text-label text-ink">
              Search by keyword
            </label>
            <SearchInput
              id={inputId}
              value={draft}
              onChange={handleChange}
              onSearch={apply}
              placeholder="Try Python, finance, cloud, AI agents…"
              aria-describedby={statusId}
              autoComplete="off"
              maxLength={200}
            />
          </div>
          <div className="flex gap-2">
            <Button type="submit" className="flex-1 sm:flex-none sm:px-6">
              Search
            </Button>
            {(draft || applied) && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setDraft('')
                  apply('')
                }}
              >
                Clear
              </Button>
            )}
          </div>
        </form>

        <p
          id={statusId}
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className="mt-3 text-supporting text-muted"
        >
          {statusText}
        </p>

        <Tabs tabs={tabs} activeTab={scope} onChange={handleScopeChange} className="mt-4" />
      </div>
    </section>
  )
}

export default SearchSection
