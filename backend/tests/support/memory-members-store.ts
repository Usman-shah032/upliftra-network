import { ACCOUNT_ROLE_NAMES } from '../../src/db/constants.js'
import { compareDirectoryPosition } from '../../src/members/cursor.js'
import type { MemberHeadRecord, MembersStore, MentorListInput, MentorListItem, MentorListPage } from '../../src/members/store.js'
import type { MemoryAuthStore } from './memory-auth-store.js'
import type { MemoryProfileStore } from './memory-profile-store.js'

/**
 * `MembersStore` over the in-memory auth and profile doubles, so a test
 * builds members through the real registration and profile routes (or the
 * stores' test hooks) and the directory sees exactly what the database
 * implementation would: accounts, role rows, profile heads, skills and
 * picture rows. Read-only, like the interface.
 */
export class MemoryMembersStore implements MembersStore {
  /** Every call, in order (for assertions on how many reads a flow needs). */
  readonly reads: string[] = []

  constructor(
    private readonly auth: MemoryAuthStore,
    private readonly profile: MemoryProfileStore,
  ) {}

  private approvedRoles(accountId: string) {
    return ACCOUNT_ROLE_NAMES.filter((role) => this.auth.roles.some((row) => row.accountId === accountId && row.role === role && row.status === 'approved'))
  }

  async findMemberHead(accountId: string): Promise<MemberHeadRecord | undefined> {
    this.reads.push('findMemberHead')
    const account = this.auth.accounts.get(accountId)
    if (!account) return undefined
    return {
      accountId,
      displayName: account.displayName,
      status: account.status,
      visibility: this.profile.profiles.get(accountId)?.visibility,
      approvedRoles: this.approvedRoles(accountId),
    }
  }

  async listMentors({ after, limit, skillsPerMember }: MentorListInput): Promise<MentorListPage> {
    this.reads.push('listMentors')
    const entries = [...this.auth.accounts.values()]
      .filter((account) => account.status === 'active')
      .filter((account) => this.profile.profiles.get(account.id)?.visibility === 'members')
      .filter((account) => this.approvedRoles(account.id).includes('mentor'))
      .map((account) => ({ displayName: account.displayName, accountId: account.id }))
      .sort(compareDirectoryPosition)
      .filter((position) => after === undefined || compareDirectoryPosition(position, after) > 0)
    const page = entries.slice(0, limit)
    const items: MentorListItem[] = page.map(({ accountId, displayName }) => {
      const head = this.profile.profiles.get(accountId)
      const skills = this.profile.skills
        .filter((row) => row.accountId === accountId)
        .sort((a, b) => a.position - b.position)
        .slice(0, skillsPerMember)
      return { accountId, displayName, headline: head?.headline ?? null, location: head?.location ?? null, skills, picture: this.profile.pictures.get(accountId) }
    })
    return { items, hasMore: entries.length > limit }
  }
}
