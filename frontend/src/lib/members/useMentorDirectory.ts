import { useCallback, useEffect, useState } from 'react'

import { isAbortError } from '../api/client.ts'
import { membersApi, type MembersApi } from './api.ts'
import { appendPage, failLoading, initialDirectoryState, loadMore as loadMoreState, retry as retryState, type DirectoryState } from './directory.ts'

/**
 * The mentor directory, loaded page by page: the first page when the
 * component mounts, the next on `loadMore()`, the failed attempt again on
 * `retry()`. The request in flight is part of the state, so the effect
 * only fetches what the state asks for; one request is in flight at a
 * time, the answer of an unmounted or superseded request is dropped, and
 * nothing is kept across mounts, so a member who turned private is gone
 * the next time the page opens.
 */
export function useMentorDirectory(api: MembersApi = membersApi): DirectoryState & { loading: boolean; loadMore: () => void; retry: () => void } {
  const [state, setState] = useState<DirectoryState>(initialDirectoryState)
  const request = state.request

  useEffect(() => {
    if (request === null) return undefined
    const current = new AbortController()
    api
      .listMentors(request.cursor === null ? {} : { cursor: request.cursor }, current.signal)
      .then((page) => {
        if (!current.signal.aborted) setState((previous) => appendPage(previous, page))
      })
      .catch((error: unknown) => {
        if (isAbortError(error) || current.signal.aborted) return
        setState((previous) => failLoading(previous, error))
      })
    return () => current.abort()
  }, [api, request])

  const loadMore = useCallback(() => setState(loadMoreState), [])
  const retry = useCallback(() => setState(retryState), [])

  return { ...state, loading: request !== null, loadMore, retry }
}
