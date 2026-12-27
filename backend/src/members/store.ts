import type { AccountRoleName, AccountStatus, ProfileVisibility } from '../db/constants.js'
import type { ProfilePictureRecord, SkillRecord } from '../profile/types.js'
import type { MentorCursor } from './cursor.js'

/**
 * Read-only persistence boundary of member discovery. Nothing here writes;
 * the profile of a visible member is then read through the existing
 * `ProfileStore.loadProfile` and `loadPicture`, so the profile tables have
 * exactly one reader implementation. The Drizzle implementation lives in
 * `store.drizzle.ts`; an in-memory double over the auth and profile doubles
 * lives in `tests/support/`.
 */

/** What decides whether another member may read this account, plus what the profile header shows. */
export interface MemberHeadRecord {
  readonly accountId: string
  readonly displayName: string
  readonly status: AccountStatus
  /** `undefined` when the account has no `profiles` row (the default preference, `private`). */
  readonly visibility: ProfileVisibility | undefined
  /** Member roles whose status is `approved`, in vocabulary order; never pending, suspended or revoked ones. */
  readonly approvedRoles: readonly AccountRoleName[]
}

/** One directory entry: the public header fields, the first skills by position and the picture row. */
export interface MentorListItem {
  readonly accountId: string
  readonly displayName: string
  readonly headline: string | null
  readonly location: string | null
  readonly skills: readonly SkillRecord[]
  readonly picture: ProfilePictureRecord | undefined
}

export interface MentorListInput {
  /** Keyset position: only entries after it (display name in byte order, then account id) are returned. */
  readonly after: MentorCursor | undefined
  /** Entries wanted; the store reads one more to learn whether a next page exists. */
  readonly limit: number
  /** Skills per entry, by position. */
  readonly skillsPerMember: number
}

export interface MentorListPage {
  readonly items: readonly MentorListItem[]
  readonly hasMore: boolean
}

export interface MembersStore {
  /** Read-only; `undefined` when no account has this id. */
  findMemberHead(accountId: string): Promise<MemberHeadRecord | undefined>
  /**
   * Active accounts with an approved `mentor` role and `members` visibility,
   * in directory order, after the cursor. Read-only.
   */
  listMentors(input: MentorListInput): Promise<MentorListPage>
}
