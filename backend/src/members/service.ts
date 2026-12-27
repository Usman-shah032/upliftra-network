import { validationError } from '../auth/validation.js'
import type { ErrorDetail } from '../lib/errors.js'
import type { Logger } from '../lib/logger.js'
import { profilePictureNotFound } from '../profile/errors.js'
import { isPictureVersion, type PictureService } from '../profile/pictureService.js'
import type { ProfileStore } from '../profile/store.js'
import type { ProfileAggregate, ProfilePictureRecord } from '../profile/types.js'
import { decodeMentorCursor, encodeMentorCursor, type MentorCursor } from './cursor.js'
import { memberNotFound } from './errors.js'
import { isMemberVisible, MEMBERS_PAGE } from './policy.js'
import type { MemberHeadRecord, MembersStore, MentorListItem } from './store.js'

/**
 * Use-case layer of member discovery. Every method reads only: the
 * directory lists the members the policy allows, and a member's profile or
 * picture is read only after `isMemberVisible` said so for that account on
 * this request. The viewer's identity is established by the router
 * (session, legal compliance); it plays no part in what is visible, so the
 * same member sees the same directory as everybody else. Log lines carry
 * an operation and counts, never an identifier or a query value.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

export interface MembersServiceDependencies {
  readonly store: MembersStore
  readonly profiles: ProfileStore
  readonly pictures: PictureService
}

export interface MentorDirectoryPage {
  readonly items: readonly MentorListItem[]
  /** The cursor of the next page, or `null` on the last page. */
  readonly nextCursor: string | null
}

export interface MemberProfileView {
  readonly head: MemberHeadRecord
  readonly aggregate: ProfileAggregate
  readonly picture: ProfilePictureRecord | undefined
}

/** The fixed rule texts of the query parameters (`details[].message`); they never echo a value. */
export const MEMBERS_QUERY_RULES = {
  cursor: 'is not a valid cursor',
  limit: `must be an integer between 1 and ${MEMBERS_PAGE.maxLimit}`,
} as const

export interface MembersService {
  /** `cursor` and `limit` are the raw query values (absent means the first page and the default size). */
  listMentors(input: { readonly cursor: unknown; readonly limit: unknown; readonly log: Logger }): Promise<MentorDirectoryPage>
  /** 404 `MEMBER_NOT_FOUND` unless the account exists, is active and chose `members` visibility. */
  getMember(input: { readonly accountId: unknown; readonly log: Logger }): Promise<MemberProfileView>
  /** The same visibility rule, then the member's current picture bytes when `version` names it. */
  getPicture(input: { readonly accountId: unknown; readonly version: unknown; readonly log: Logger }): Promise<{ readonly bytes: Buffer; readonly record: ProfilePictureRecord }>
}

/** `undefined` for an invalid value; the default when absent. */
export function parseLimit(value: unknown): number | undefined {
  if (value === undefined) return MEMBERS_PAGE.defaultLimit
  if (typeof value !== 'string' || !/^[0-9]{1,3}$/.test(value)) return undefined
  const limit = Number(value)
  return limit >= 1 && limit <= MEMBERS_PAGE.maxLimit ? limit : undefined
}

/** `{ cursor: undefined }` when absent (the first page); `undefined` for a value that is not a cursor. */
export function parseCursor(value: unknown): { readonly cursor: MentorCursor | undefined } | undefined {
  if (value === undefined) return { cursor: undefined }
  if (typeof value !== 'string') return undefined
  const cursor = decodeMentorCursor(value)
  return cursor ? { cursor } : undefined
}

export function createMembersService(deps: MembersServiceDependencies): MembersService {
  /** The head of a member other members may read, or the uniform 404. */
  async function visibleHead(accountId: unknown): Promise<MemberHeadRecord> {
    if (typeof accountId !== 'string' || !UUID.test(accountId)) throw memberNotFound()
    const head = await deps.store.findMemberHead(accountId)
    if (!head || !isMemberVisible(head)) throw memberNotFound()
    return head
  }

  return {
    async listMentors({ cursor, limit, log }) {
      const details: ErrorDetail[] = []
      const parsedCursor = parseCursor(cursor)
      if (parsedCursor === undefined) details.push({ path: 'cursor', message: MEMBERS_QUERY_RULES.cursor })
      const parsedLimit = parseLimit(limit)
      if (parsedLimit === undefined) details.push({ path: 'limit', message: MEMBERS_QUERY_RULES.limit })
      if (details.length > 0 || parsedCursor === undefined || parsedLimit === undefined) throw validationError(details)

      const page = await deps.store.listMentors({ after: parsedCursor.cursor, limit: parsedLimit, skillsPerMember: MEMBERS_PAGE.summarySkills })
      const last = page.items.at(-1)
      const nextCursor = page.hasMore && last ? encodeMentorCursor({ displayName: last.displayName, accountId: last.accountId }) : null
      log.info({ operation: 'members.mentors.list', count: page.items.length, hasMore: page.hasMore, firstPage: parsedCursor.cursor === undefined }, 'mentor directory page served')
      return { items: page.items, nextCursor }
    },

    async getMember({ accountId, log }) {
      const head = await visibleHead(accountId)
      const aggregate = await deps.profiles.loadProfile(head.accountId)
      const picture = await deps.profiles.loadPicture(head.accountId)
      log.info({ operation: 'members.profile.get' }, 'member profile served')
      return { head, aggregate, picture }
    },

    async getPicture({ accountId, version, log }) {
      const head = await visibleHead(accountId)
      if (!isPictureVersion(version)) throw profilePictureNotFound()
      return deps.pictures.getOf({ accountId: head.accountId, version, log })
    },
  }
}
