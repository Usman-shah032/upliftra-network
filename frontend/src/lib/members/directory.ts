import type { MemberSummary, MentorDirectoryPage } from './types.ts'

/**
 * The directory's page-by-page state as pure functions, so the loading
 * hook is a thin wrapper and the rules are testable without React. Pages
 * are appended in the order the backend returned them; an entry already
 * listed is not repeated (keyset paging makes that impossible in one
 * backend, but the client does not rely on it). A failed "show more"
 * keeps what was loaded and reports the failure beside it; a failed first
 * page is the only failure that leaves the directory empty.
 */

/** A page request in flight: which cursor (`null` for the first page) and its number, which makes every attempt a distinct value. */
export type DirectoryRequest = {
  readonly cursor: string | null
  readonly attempt: number
}

export type DirectoryState = {
  /** Every entry loaded so far, in directory order. */
  readonly mentors: readonly MemberSummary[]
  /** The next page's cursor, or `null` once the last loaded page was the last one. */
  readonly nextCursor: string | null
  /** How many pages were applied; `0` means nothing has been loaded yet. */
  readonly pagesLoaded: number
  /** The failure of the most recent attempt, cleared by the next attempt. */
  readonly error: unknown
  /** The request in flight, or `null` while nothing is being fetched. */
  readonly request: DirectoryRequest | null
  /** How many requests were started over the state's life, the first page included; numbers the attempts. */
  readonly attempts: number
}

/** Nothing loaded, the first page requested. */
export const initialDirectoryState: DirectoryState = {
  mentors: [],
  nextCursor: null,
  pagesLoaded: 0,
  error: undefined,
  request: { cursor: null, attempt: 1 },
  attempts: 1,
}

export function isLoading(state: DirectoryState): boolean {
  return state.request !== null
}

/** A page arrived: appended, with the backend's cursor for the next one; nothing is in flight any more. */
export function appendPage(state: DirectoryState, page: MentorDirectoryPage): DirectoryState {
  const seen = new Set(state.mentors.map((entry) => entry.accountId))
  const added = page.mentors.filter((entry) => {
    if (seen.has(entry.accountId)) return false
    seen.add(entry.accountId)
    return true
  })
  return { ...state, mentors: [...state.mentors, ...added], nextCursor: page.nextCursor, pagesLoaded: state.pagesLoaded + 1, error: undefined, request: null }
}

/** An attempt (first page, next page or retry) for the given cursor started; a request already in flight is left alone. */
export function startLoading(state: DirectoryState, cursor: string | null): DirectoryState {
  if (state.request !== null) return state
  const attempts = state.attempts + 1
  return { ...state, error: undefined, request: { cursor, attempt: attempts }, attempts }
}

/** The attempt failed; what was loaded stays, and nothing is in flight. */
export function failLoading(state: DirectoryState, error: unknown): DirectoryState {
  return { ...state, error, request: null }
}

/** Whether a "show more" control makes sense: a next page exists and nothing is in flight. */
export function canLoadMore(state: DirectoryState): boolean {
  return state.nextCursor !== null && state.request === null
}

/** The next page, when `canLoadMore`; otherwise the state unchanged. */
export function loadMore(state: DirectoryState): DirectoryState {
  return canLoadMore(state) ? startLoading(state, state.nextCursor) : state
}

/** The first page again when nothing was loaded, otherwise the page that failed; unchanged while a request is in flight. */
export function retry(state: DirectoryState): DirectoryState {
  if (state.request !== null) return state
  return startLoading(state, state.pagesLoaded === 0 ? null : state.nextCursor)
}

/** Whether the directory has been loaded and holds nothing. */
export function isEmpty(state: DirectoryState): boolean {
  return state.pagesLoaded > 0 && state.mentors.length === 0 && state.request === null
}
