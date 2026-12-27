import { createJsonClient, unexpectedResponse, type FetchLike } from '../api/client.ts'
import type { AccountPicture } from '../auth/types.ts'
import { isMemberProfile, isMentorDirectoryPage } from './contracts.ts'
import { MEMBERS_PAGE, type MemberProfile, type MentorDirectoryPage } from './types.ts'

/**
 * Typed client for `/api/v1/members`: the directory and a member's
 * profile, both reads. The picture bytes are loaded by `<img>` from
 * `GET /:accountId/picture?v=` (see `memberPictureUrl`), never through
 * this client. Same-origin relative URLs and the cookie session through
 * the shared JSON client; every answer is checked against the contract.
 * The member id travels in the path exactly as the backend issued it
 * (URL-encoded defensively); the cursor travels in the query string as
 * the opaque value the backend handed out. Nothing is cached.
 */

export const MEMBERS_API_BASE = '/api/v1/members'

export type MembersApiOptions = {
  fetch?: FetchLike
  baseUrl?: string
}

export type MentorsQuery = {
  /** The previous page's `nextCursor`; absent means the first page. */
  cursor?: string
  /** 1 to `MEMBERS_PAGE.maxLimit`; absent means the backend's default. */
  limit?: number
}

export type MembersApi = {
  /** `GET /mentors?cursor=&limit=` */
  listMentors(query?: MentorsQuery, signal?: AbortSignal): Promise<MentorDirectoryPage>
  /** `GET /:accountId/profile` */
  getProfile(accountId: string, signal?: AbortSignal): Promise<MemberProfile>
}

/** The query string of a directory request: only the parameters given, in a fixed order. */
export function mentorsQueryString({ cursor, limit }: MentorsQuery = {}): string {
  const params = new URLSearchParams()
  if (cursor !== undefined) params.set('cursor', cursor)
  if (limit !== undefined) {
    if (!Number.isInteger(limit) || limit < 1 || limit > MEMBERS_PAGE.maxLimit) throw new RangeError(`limit must be an integer between 1 and ${MEMBERS_PAGE.maxLimit}`)
    params.set('limit', String(limit))
  }
  const text = params.toString()
  return text.length === 0 ? '' : `?${text}`
}

export function createMembersApi({ fetch: fetchImpl, baseUrl = MEMBERS_API_BASE }: MembersApiOptions = {}): MembersApi {
  const { request } = createJsonClient(baseUrl, fetchImpl)
  return {
    async listMentors(query, signal) {
      const answer = await request(`/mentors${mentorsQueryString(query)}`, { method: 'GET', signal })
      if (!isMentorDirectoryPage(answer)) throw unexpectedResponse(200)
      return answer
    },
    async getProfile(accountId, signal) {
      const answer = await request(`/${encodeURIComponent(accountId)}/profile`, { method: 'GET', signal })
      if (!isMemberProfile(answer)) throw unexpectedResponse(200)
      return answer
    },
  }
}

/**
 * The same-origin URL an `<img>` loads another member's picture from. The
 * version is part of the address, so a replaced picture never shows an old
 * one; the backend answers `Cache-Control: private, no-store`. `undefined`
 * without a picture, so the avatar shows initials.
 */
export function memberPictureUrl(accountId: string, picture: AccountPicture | null | undefined): string | undefined {
  return picture ? `${MEMBERS_API_BASE}/${encodeURIComponent(accountId)}/picture?v=${encodeURIComponent(picture.version)}` : undefined
}

/** The application's client, bound to the browser's `fetch` at call time so tests can replace it. */
export const membersApi: MembersApi = createMembersApi()
