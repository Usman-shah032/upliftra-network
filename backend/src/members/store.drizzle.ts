import { and, asc, eq, gt, inArray, or, sql } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import {
  ACCOUNT_ROLE_NAMES,
  ACCOUNT_STATUSES,
  PROFILE_VISIBILITIES,
  SKILL_LEVELS,
  type AccountRoleName,
  type AccountStatus,
  type ProfileVisibility,
  type SkillLevel,
} from '../db/constants.js'
import { accountRoles, accounts, profilePictures, profileSkills, profiles, type Schema } from '../db/schema/index.js'
import type { ProfilePictureRecord, SkillRecord } from '../profile/types.js'
import type { MemberHeadRecord, MembersStore, MentorListInput, MentorListItem, MentorListPage } from './store.js'

/**
 * `MembersStore` over Drizzle and the managed pool. Every method is one or
 * two plain SELECTs outside any transaction; nothing is locked and nothing
 * is written. The statements name only tables the runtime role may read
 * (`accounts`, `profiles`, `account_roles`, `profile_skills`,
 * `profile_pictures`; see the privilege matrix) and the directory query
 * encodes the whole visibility policy in its predicates, so a member who
 * does not qualify is never read, not read and then dropped.
 *
 * Offline verification covers the generated SQL sent to a fake driver
 * (`tests/members-store-drizzle.test.ts`); it does not prove what
 * PostgreSQL does with the statements.
 */

type Db = NodePgDatabase<Schema>

function asStatus(value: string): AccountStatus {
  if ((ACCOUNT_STATUSES as readonly string[]).includes(value)) return value as AccountStatus
  throw new RangeError('unexpected account status in database row')
}

function asVisibility(value: string): ProfileVisibility {
  if ((PROFILE_VISIBILITIES as readonly string[]).includes(value)) return value as ProfileVisibility
  throw new RangeError('unexpected profile visibility in database row')
}

function asLevel(value: string | null): SkillLevel | null {
  if (value === null) return null
  if ((SKILL_LEVELS as readonly string[]).includes(value)) return value as SkillLevel
  throw new RangeError('unexpected skill level in database row')
}

/**
 * The display name in byte order (the `"C"` collation), whatever the
 * database's default collation, so that paging agrees with
 * `compareCodePoints` and a cursor means the same position on every host.
 */
const nameInByteOrder = sql`${accounts.displayName} collate "C"`

interface DirectoryRow {
  readonly accountId: string
  readonly displayName: string
  readonly headline: string | null
  readonly location: string | null
  readonly pictureVersion: string | null
  readonly pictureObjectKey: string | null
  readonly pictureContentType: string | null
  readonly pictureByteSize: number | null
  readonly pictureWidth: number | null
  readonly pictureHeight: number | null
  readonly pictureCreatedAt: Date | null
  readonly pictureUpdatedAt: Date | null
}

/** The left-joined picture columns as one record, or `undefined` when the member has no picture row. */
function pictureOf(row: DirectoryRow): ProfilePictureRecord | undefined {
  if (row.pictureVersion === null) return undefined
  if (
    row.pictureObjectKey === null ||
    row.pictureContentType === null ||
    row.pictureByteSize === null ||
    row.pictureWidth === null ||
    row.pictureHeight === null ||
    row.pictureCreatedAt === null ||
    row.pictureUpdatedAt === null
  ) {
    throw new RangeError('inconsistent profile picture row')
  }
  return {
    accountId: row.accountId,
    version: row.pictureVersion,
    objectKey: row.pictureObjectKey,
    contentType: row.pictureContentType,
    byteSize: row.pictureByteSize,
    width: row.pictureWidth,
    height: row.pictureHeight,
    createdAt: row.pictureCreatedAt,
    updatedAt: row.pictureUpdatedAt,
  }
}

export class DrizzleMembersStore implements MembersStore {
  constructor(private readonly db: Db) {}

  async findMemberHead(accountId: string): Promise<MemberHeadRecord | undefined> {
    const [row] = await this.db
      .select({ accountId: accounts.id, displayName: accounts.displayName, status: accounts.status, visibility: profiles.visibility })
      .from(accounts)
      .leftJoin(profiles, eq(profiles.accountId, accounts.id))
      .where(eq(accounts.id, accountId))
      .limit(1)
    if (!row) return undefined
    const roleRows = await this.db
      .select({ role: accountRoles.role })
      .from(accountRoles)
      .where(and(eq(accountRoles.accountId, accountId), eq(accountRoles.status, 'approved')))
    // Vocabulary order; a role outside the vocabulary is a schema drift and is dropped, never guessed.
    const approved = new Set(roleRows.map((role) => role.role))
    const approvedRoles: AccountRoleName[] = ACCOUNT_ROLE_NAMES.filter((role) => approved.has(role))
    return {
      accountId: row.accountId,
      displayName: row.displayName,
      status: asStatus(row.status),
      visibility: row.visibility === null ? undefined : asVisibility(row.visibility),
      approvedRoles,
    }
  }

  async listMentors({ after, limit, skillsPerMember }: MentorListInput): Promise<MentorListPage> {
    const afterPosition =
      after === undefined
        ? undefined
        : or(sql`${nameInByteOrder} > ${after.displayName}`, and(sql`${nameInByteOrder} = ${after.displayName}`, gt(accounts.id, after.accountId)))
    const rows: DirectoryRow[] = await this.db
      .select({
        accountId: accounts.id,
        displayName: accounts.displayName,
        headline: profiles.headline,
        location: profiles.location,
        pictureVersion: profilePictures.version,
        pictureObjectKey: profilePictures.objectKey,
        pictureContentType: profilePictures.contentType,
        pictureByteSize: profilePictures.byteSize,
        pictureWidth: profilePictures.width,
        pictureHeight: profilePictures.height,
        pictureCreatedAt: profilePictures.createdAt,
        pictureUpdatedAt: profilePictures.updatedAt,
      })
      .from(accounts)
      .innerJoin(profiles, eq(profiles.accountId, accounts.id))
      .innerJoin(accountRoles, and(eq(accountRoles.accountId, accounts.id), eq(accountRoles.role, 'mentor'), eq(accountRoles.status, 'approved')))
      .leftJoin(profilePictures, eq(profilePictures.accountId, accounts.id))
      .where(and(eq(accounts.status, 'active'), eq(profiles.visibility, 'members'), afterPosition))
      .orderBy(nameInByteOrder, asc(accounts.id))
      .limit(limit + 1)
    const page = rows.slice(0, limit)

    const skillsByAccount = new Map<string, SkillRecord[]>()
    if (page.length > 0) {
      const skillRows = await this.db
        .select({
          accountId: profileSkills.accountId,
          skillKey: profileSkills.skillKey,
          skill: profileSkills.skill,
          level: profileSkills.level,
          position: profileSkills.position,
          createdAt: profileSkills.createdAt,
        })
        .from(profileSkills)
        .where(
          inArray(
            profileSkills.accountId,
            page.map((row) => row.accountId),
          ),
        )
        .orderBy(asc(profileSkills.accountId), asc(profileSkills.position))
      for (const row of skillRows) {
        const list = skillsByAccount.get(row.accountId) ?? []
        if (list.length < skillsPerMember) list.push({ ...row, level: asLevel(row.level) })
        skillsByAccount.set(row.accountId, list)
      }
    }

    const items: MentorListItem[] = page.map((row) => ({
      accountId: row.accountId,
      displayName: row.displayName,
      headline: row.headline,
      location: row.location,
      skills: skillsByAccount.get(row.accountId) ?? [],
      picture: pictureOf(row),
    }))
    return { items, hasMore: rows.length > limit }
  }
}
