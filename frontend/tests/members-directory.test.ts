import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  appendPage,
  canLoadMore,
  failLoading,
  initialDirectoryState,
  isEmpty,
  isLoading,
  loadMore,
  retry,
  startLoading,
} from '../src/lib/members/directory.ts'
import { PAGE_TWO_CURSOR, emptyPage, firstPage, lastPage, mentorOne, mentorThree, mentorTwo } from './support/fakeMembersApi.ts'

describe('mentor directory state', () => {
  it('starts with the first page requested and nothing loaded', () => {
    assert.deepEqual(initialDirectoryState.mentors, [])
    assert.equal(initialDirectoryState.pagesLoaded, 0)
    assert.deepEqual(initialDirectoryState.request, { cursor: null, attempt: 1 })
    assert.equal(initialDirectoryState.attempts, 1)
    assert.ok(isLoading(initialDirectoryState))
    assert.equal(isEmpty(initialDirectoryState), false, 'not empty until loaded')
    assert.equal(canLoadMore(initialDirectoryState), false)
  })

  it('appends pages in order, keeps the cursor of the next page and ends the request', () => {
    const one = appendPage(initialDirectoryState, firstPage)
    assert.deepEqual(one.mentors, [mentorOne, mentorTwo])
    assert.equal(one.nextCursor, PAGE_TWO_CURSOR)
    assert.equal(one.pagesLoaded, 1)
    assert.equal(one.request, null)
    assert.ok(canLoadMore(one))

    const two = appendPage(loadMore(one), lastPage)
    assert.deepEqual(two.mentors, [mentorOne, mentorTwo, mentorThree])
    assert.equal(two.nextCursor, null)
    assert.equal(two.pagesLoaded, 2)
    assert.equal(canLoadMore(two), false, 'no cursor, nothing more to load')
    assert.equal(isEmpty(two), false)
  })

  it('an empty first page is the empty directory', () => {
    const state = appendPage(initialDirectoryState, emptyPage)
    assert.ok(isEmpty(state))
    assert.equal(canLoadMore(state), false)
  })

  it('never lists the same member twice, whatever the backend repeats', () => {
    const one = appendPage(initialDirectoryState, firstPage)
    const two = appendPage(loadMore(one), { mentors: [mentorTwo, mentorThree], nextCursor: null })
    assert.deepEqual(
      two.mentors.map((entry) => entry.accountId),
      [mentorOne.accountId, mentorTwo.accountId, mentorThree.accountId],
    )
  })

  it('loadMore requests exactly the next cursor and does nothing while a request is in flight', () => {
    const one = appendPage(initialDirectoryState, firstPage)
    const more = loadMore(one)
    assert.deepEqual(more.request?.cursor, PAGE_TWO_CURSOR)
    assert.ok(isLoading(more))
    assert.equal(loadMore(more), more, 'unchanged while loading')
    assert.equal(loadMore(initialDirectoryState), initialDirectoryState)
  })

  it('a failed first page leaves the directory empty of entries but not "empty", and retry asks for the first page again', () => {
    const failed = failLoading(initialDirectoryState, new Error('offline'))
    assert.equal(failed.request, null)
    assert.equal(failed.pagesLoaded, 0)
    assert.equal(isEmpty(failed), false, 'a failure is not an empty directory')
    assert.ok(failed.error instanceof Error)

    const again = retry(failed)
    assert.equal(again.request?.cursor, null)
    assert.equal(again.error, undefined, 'the error is cleared by the new attempt')
    assert.notDeepEqual(again.request, initialDirectoryState.request, 'a new attempt is a new request value')
  })

  it('a failed later page keeps what was loaded, and retry asks for that page again', () => {
    const one = appendPage(initialDirectoryState, firstPage)
    const failed = failLoading(loadMore(one), new Error('offline'))
    assert.deepEqual(failed.mentors, [mentorOne, mentorTwo])
    assert.equal(failed.nextCursor, PAGE_TWO_CURSOR)
    assert.ok(canLoadMore(failed), 'the next page is still there to ask for')

    const again = retry(failed)
    assert.equal(again.request?.cursor, PAGE_TWO_CURSOR)
    assert.equal(again.error, undefined)
  })

  it('every attempt is a distinct request value, so an effect keyed on it runs again', () => {
    const a = startLoading(failLoading(initialDirectoryState, new Error('x')), null)
    const b = startLoading(failLoading(a, new Error('y')), null)
    const c = loadMore(appendPage(b, firstPage))
    assert.deepEqual([initialDirectoryState, a, b, c].map((state) => state.request?.attempt), [1, 2, 3, 4])
    assert.equal(c.attempts, 4)
  })

  it('retry and startLoading do nothing while a request is in flight', () => {
    assert.equal(retry(initialDirectoryState), initialDirectoryState)
    assert.equal(startLoading(initialDirectoryState, PAGE_TWO_CURSOR), initialDirectoryState)
  })
})
