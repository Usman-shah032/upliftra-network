import type { AccountStatus, ProfileVisibility } from '../db/constants.js'

const MINUTE_MS = 60_000

/**
 * Per-IP read budget of the member discovery routes. Separate from the
 * profile and authentication limiters so that browsing the directory can
 * never consume the editing or credential-attempt budgets. Same limiter
 * implementation, same key (`req.ip`), same in-process limitation.
 */
export const MEMBERS_RATE_LIMITS = {
  readsPerIp: { limit: 120, windowMs: MINUTE_MS },
} as const

/** Page sizes of the directory and how many skills a directory entry carries. */
export const MEMBERS_PAGE = {
  defaultLimit: 20,
  maxLimit: 50,
  /** Skills shown on a directory entry, by position; the full list is on the member's profile. */
  summarySkills: 8,
} as const

export interface MemberVisibilityInput {
  readonly status: AccountStatus
  /** `undefined` when the account has no `profiles` row yet, which means the default preference, `private`. */
  readonly visibility: ProfileVisibility | undefined
}

/**
 * Whether other signed-in members may read this member's profile: the
 * account must be `active` and the member must have chosen the `members`
 * visibility. No profile row means the default, `private`. The rule is the
 * same for the directory, the profile and the picture, so a member who
 * turns private, or whose account is suspended or deactivated, disappears
 * from all three on the next request.
 */
export function isMemberVisible({ status, visibility }: MemberVisibilityInput): boolean {
  return status === 'active' && visibility === 'members'
}
