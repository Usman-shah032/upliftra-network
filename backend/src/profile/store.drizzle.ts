import { and, asc, eq, gt, sql } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { ACHIEVEMENT_KINDS, PROFILE_VISIBILITIES, SKILL_LEVELS, type AchievementKind, type ProfileVisibility, type SkillLevel } from '../db/constants.js'
import { classifyThrown, withRetry } from '../db/retry.js'
import { accounts, profileAchievements, profileEducation, profileExperience, profilePictures, profileSkills, profiles, type Schema } from '../db/schema/index.js'
import { mergeAchievement, mergeEducation, mergeExperience } from './rules.js'
import {
  StoreCommitUncertainError,
  type PictureDeleteOutcome,
  type PictureReplaceOutcome,
  type ProfileStore,
  type ProfileUpdateOutcome,
  type RecordCreateOutcome,
  type RecordDeleteOutcome,
  type RecordUpdateOutcome,
  type SkillsReplaceOutcome,
} from './store.js'
import type {
  AchievementInput,
  AchievementPatch,
  AchievementRecord,
  CalendarMonth,
  EducationInput,
  EducationPatch,
  EducationRecord,
  ExperienceInput,
  ExperiencePatch,
  ExperienceRecord,
  ProfileAggregate,
  ProfileHeadRecord,
  ProfilePatch,
  ProfilePictureInput,
  ProfilePictureRecord,
  SkillInput,
  SkillRecord,
} from './types.js'

/**
 * `ProfileStore` over Drizzle and the managed pool.
 *
 * Every write is one transaction that begins by locking the `accounts` row
 * with `FOR NO KEY UPDATE` and re-reading its status; profile statements
 * follow inside the same transaction and nothing else is locked. Time is
 * the database's `now()`. Serialization failures and deadlocks are retried
 * once (`db/retry.ts`); a position CHECK or unique violation on an insert,
 * which the lock makes unreachable but a direct SQL edit could provoke, is
 * reported as `limit_reached` rather than a 500. Every statement is scoped
 * by `account_id`, and only the columns the runtime role may write are
 * ever named in an UPDATE.
 *
 * Offline verification covers the generated SQL and the transaction
 * control sent to a fake driver (`tests/profile-store-drizzle.test.ts`); it
 * does not prove what PostgreSQL does with those statements.
 */

type Db = NodePgDatabase<Schema>
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
type Executor = Db | Tx

const nowSql = sql`now()`

function asVisibility(value: string): ProfileVisibility {
  if ((PROFILE_VISIBILITIES as readonly string[]).includes(value)) return value as ProfileVisibility
  throw new RangeError('unexpected profile visibility in database row')
}

function asLevel(value: string | null): SkillLevel | null {
  if (value === null) return null
  if ((SKILL_LEVELS as readonly string[]).includes(value)) return value as SkillLevel
  throw new RangeError('unexpected skill level in database row')
}

function asKind(value: string): AchievementKind {
  if ((ACHIEVEMENT_KINDS as readonly string[]).includes(value)) return value as AchievementKind
  throw new RangeError('unexpected achievement kind in database row')
}

const PROFILE_COLUMNS = {
  accountId: profiles.accountId,
  headline: profiles.headline,
  about: profiles.about,
  location: profiles.location,
  visibility: profiles.visibility,
  createdAt: profiles.createdAt,
  updatedAt: profiles.updatedAt,
}

const EDUCATION_COLUMNS = {
  id: profileEducation.id,
  accountId: profileEducation.accountId,
  position: profileEducation.position,
  institution: profileEducation.institution,
  qualification: profileEducation.qualification,
  fieldOfStudy: profileEducation.fieldOfStudy,
  startYear: profileEducation.startYear,
  endYear: profileEducation.endYear,
  isCurrent: profileEducation.isCurrent,
  description: profileEducation.description,
  createdAt: profileEducation.createdAt,
  updatedAt: profileEducation.updatedAt,
}

const EXPERIENCE_COLUMNS = {
  id: profileExperience.id,
  accountId: profileExperience.accountId,
  position: profileExperience.position,
  organization: profileExperience.organization,
  title: profileExperience.title,
  location: profileExperience.location,
  startYear: profileExperience.startYear,
  startMonth: profileExperience.startMonth,
  endYear: profileExperience.endYear,
  endMonth: profileExperience.endMonth,
  isCurrent: profileExperience.isCurrent,
  description: profileExperience.description,
  createdAt: profileExperience.createdAt,
  updatedAt: profileExperience.updatedAt,
}

const SKILL_COLUMNS = {
  accountId: profileSkills.accountId,
  skillKey: profileSkills.skillKey,
  skill: profileSkills.skill,
  level: profileSkills.level,
  position: profileSkills.position,
  createdAt: profileSkills.createdAt,
}

const ACHIEVEMENT_COLUMNS = {
  id: profileAchievements.id,
  accountId: profileAchievements.accountId,
  position: profileAchievements.position,
  kind: profileAchievements.kind,
  title: profileAchievements.title,
  issuer: profileAchievements.issuer,
  issuedYear: profileAchievements.issuedYear,
  issuedMonth: profileAchievements.issuedMonth,
  description: profileAchievements.description,
  createdAt: profileAchievements.createdAt,
  updatedAt: profileAchievements.updatedAt,
}

const PICTURE_COLUMNS = {
  accountId: profilePictures.accountId,
  version: profilePictures.version,
  objectKey: profilePictures.objectKey,
  contentType: profilePictures.contentType,
  byteSize: profilePictures.byteSize,
  width: profilePictures.width,
  height: profilePictures.height,
  createdAt: profilePictures.createdAt,
  updatedAt: profilePictures.updatedAt,
}

/** Row shapes as Drizzle returns them: vocabularies are plain strings until checked. */
type ProfileRow = Omit<ProfileHeadRecord, 'visibility'> & { visibility: string }
type EducationRow = EducationRecord
type ExperienceRow = ExperienceRecord
type SkillRow = Omit<SkillRecord, 'level'> & { level: string | null }
type AchievementRow = Omit<AchievementRecord, 'kind'> & { kind: string }

const toProfile = (row: ProfileRow): ProfileHeadRecord => ({ ...row, visibility: asVisibility(row.visibility) })
const toEducation = (row: EducationRow): EducationRecord => ({ ...row })
const toExperience = (row: ExperienceRow): ExperienceRecord => ({ ...row })
const toSkill = (row: SkillRow): SkillRecord => ({ ...row, level: asLevel(row.level) })
const toAchievement = (row: AchievementRow): AchievementRecord => ({ ...row, kind: asKind(row.kind) })
const toPicture = (row: ProfilePictureRecord): ProfilePictureRecord => ({ ...row })

type ChildTable = typeof profileEducation | typeof profileExperience | typeof profileAchievements

/** The `accounts` row under `FOR NO KEY UPDATE`; `undefined` when the account no longer exists. */
async function lockAccount(tx: Tx, accountId: string): Promise<{ id: string; status: string; displayName: string } | undefined> {
  const [row] = await tx
    .select({ id: accounts.id, status: accounts.status, displayName: accounts.displayName })
    .from(accounts)
    .where(eq(accounts.id, accountId))
    .limit(1)
    .for('no key update')
  return row
}

/**
 * The next free position for one child table, or `undefined` at the
 * ceiling. Positions are contiguous (`0..n-1`) because every deletion
 * renumbers, so `count` and `max + 1` agree; both are checked so that a
 * table edited outside the application can only refuse, never overflow.
 */
async function nextPosition(tx: Tx, table: ChildTable, accountId: string, limit: number): Promise<number | undefined> {
  const [row] = await tx
    .select({ count: sql<number>`count(*)::int`, next: sql<number>`(coalesce(max(${table.position}), -1) + 1)::int` })
    .from(table)
    .where(eq(table.accountId, accountId))
  if (!row) throw new Error('position query returned no row')
  return row.count >= limit || row.next >= limit ? undefined : row.next
}

/**
 * Deletes one record of the account and closes the gap: every following
 * record moves down by one, one row at a time in ascending order, so each
 * update targets the slot the previous one (or the deletion) just freed.
 * `false` when the record does not exist for this account.
 */
async function deleteAndRenumber(tx: Tx, table: ChildTable, accountId: string, id: string): Promise<boolean> {
  const [deleted] = await tx
    .delete(table)
    .where(and(eq(table.id, id), eq(table.accountId, accountId)))
    .returning({ position: table.position })
  if (!deleted) return false
  const following = await tx
    .select({ id: table.id })
    .from(table)
    .where(and(eq(table.accountId, accountId), gt(table.position, deleted.position)))
    .orderBy(asc(table.position))
  for (const row of following) {
    await tx
      .update(table)
      .set({ position: sql`${table.position} - 1` })
      .where(and(eq(table.id, row.id), eq(table.accountId, accountId)))
  }
  return true
}

/** An insert refused by the position CHECK or the position unique index is the ceiling, whatever reached it first. */
function isCeilingViolation(error: unknown): boolean {
  const classified = classifyThrown(error)
  if (!classified?.constraint) return false
  return classified.constraint.endsWith('_position_check') || classified.constraint.endsWith('_position_key')
}

async function readAggregate(db: Executor, accountId: string): Promise<ProfileAggregate> {
  const [profile] = await db.select(PROFILE_COLUMNS).from(profiles).where(eq(profiles.accountId, accountId)).limit(1)
  const education = await db.select(EDUCATION_COLUMNS).from(profileEducation).where(eq(profileEducation.accountId, accountId)).orderBy(asc(profileEducation.position))
  const experience = await db.select(EXPERIENCE_COLUMNS).from(profileExperience).where(eq(profileExperience.accountId, accountId)).orderBy(asc(profileExperience.position))
  const skills = await db.select(SKILL_COLUMNS).from(profileSkills).where(eq(profileSkills.accountId, accountId)).orderBy(asc(profileSkills.position))
  const achievements = await db
    .select(ACHIEVEMENT_COLUMNS)
    .from(profileAchievements)
    .where(eq(profileAchievements.accountId, accountId))
    .orderBy(asc(profileAchievements.position))
  return {
    profile: profile ? toProfile(profile) : undefined,
    education: education.map(toEducation),
    experience: experience.map(toExperience),
    skills: skills.map(toSkill),
    achievements: achievements.map(toAchievement),
  }
}

/** The head columns a patch names, with `undefined` entries dropped so an absent field is never written. */
function headFields(patch: ProfilePatch): Partial<Pick<ProfilePatch, 'headline' | 'about' | 'location' | 'visibility'>> {
  const fields: Record<string, unknown> = {}
  for (const key of ['headline', 'about', 'location', 'visibility'] as const) {
    if (patch[key] !== undefined) fields[key] = patch[key]
  }
  return fields
}

export class DrizzleProfileStore implements ProfileStore {
  constructor(private readonly db: Db) {}

  /**
   * A transaction whose commit-phase failure is distinguishable: once the
   * callback has returned, any failure other than a serialization failure
   * or deadlock (which PostgreSQL only reports for a transaction it rolled
   * back) is reported as `StoreCommitUncertainError`, because the COMMIT
   * may have been applied before the answer was lost. Failures before that
   * point propagate unchanged and mean a definite rollback.
   */
  private async commitGuarded<T>(run: (tx: Tx) => Promise<T>): Promise<T> {
    let committing = false
    try {
      return await this.db.transaction(async (tx) => {
        const result = await run(tx)
        committing = true
        return result
      })
    } catch (error) {
      if (committing && !classifyThrown(error)?.retryable) throw new StoreCommitUncertainError(error)
      throw error
    }
  }

  loadProfile(accountId: string): Promise<ProfileAggregate> {
    return readAggregate(this.db, accountId)
  }

  updateProfile({ accountId, patch }: { accountId: string; patch: ProfilePatch }): Promise<ProfileUpdateOutcome> {
    return withRetry(() =>
      this.db.transaction(async (tx): Promise<ProfileUpdateOutcome> => {
        const account = await lockAccount(tx, accountId)
        if (!account || account.status !== 'active') return { kind: 'account_inactive' }

        let displayName = account.displayName
        if (patch.displayName !== undefined) {
          const [updated] = await tx
            .update(accounts)
            .set({ displayName: patch.displayName, updatedAt: nowSql })
            .where(eq(accounts.id, accountId))
            .returning({ displayName: accounts.displayName })
          displayName = updated?.displayName ?? patch.displayName
        }

        const head = headFields(patch)
        if (Object.keys(head).length > 0) {
          // First head write creates the row; later writes change only the named columns.
          await tx
            .insert(profiles)
            .values({ accountId, ...head })
            .onConflictDoUpdate({ target: profiles.accountId, set: { ...head, updatedAt: nowSql } })
        }

        return { kind: 'updated', displayName, aggregate: await readAggregate(tx, accountId) }
      }),
    )
  }

  /* ---------------------------------------------------------------------- */
  /* Education                                                               */
  /* ---------------------------------------------------------------------- */

  async addEducation({ accountId, record, limit }: { accountId: string; record: EducationInput; limit: number }): Promise<RecordCreateOutcome<EducationRecord>> {
    try {
      return await withRetry(() =>
        this.db.transaction(async (tx): Promise<RecordCreateOutcome<EducationRecord>> => {
          const account = await lockAccount(tx, accountId)
          if (!account || account.status !== 'active') return { kind: 'account_inactive' }
          const position = await nextPosition(tx, profileEducation, accountId, limit)
          if (position === undefined) return { kind: 'limit_reached' }
          const [row] = await tx.insert(profileEducation).values({ accountId, position, ...record }).returning(EDUCATION_COLUMNS)
          if (!row) throw new Error('education insert returned no row')
          return { kind: 'created', record: toEducation(row) }
        }),
      )
    } catch (error) {
      if (isCeilingViolation(error)) return { kind: 'limit_reached' }
      throw error
    }
  }

  updateEducation({ accountId, id, patch, today }: { accountId: string; id: string; patch: EducationPatch; today: CalendarMonth }): Promise<RecordUpdateOutcome<EducationRecord>> {
    return withRetry(() =>
      this.db.transaction(async (tx): Promise<RecordUpdateOutcome<EducationRecord>> => {
        const account = await lockAccount(tx, accountId)
        if (!account || account.status !== 'active') return { kind: 'account_inactive' }
        const [existing] = await tx
          .select(EDUCATION_COLUMNS)
          .from(profileEducation)
          .where(and(eq(profileEducation.id, id), eq(profileEducation.accountId, accountId)))
          .limit(1)
        if (!existing) return { kind: 'not_found' }
        const merged = mergeEducation(toEducation(existing), patch, today)
        if (!merged.ok) return { kind: 'invalid', details: merged.details }
        const [row] = await tx
          .update(profileEducation)
          .set({ ...merged.next, updatedAt: nowSql })
          .where(and(eq(profileEducation.id, id), eq(profileEducation.accountId, accountId)))
          .returning(EDUCATION_COLUMNS)
        if (!row) return { kind: 'not_found' }
        return { kind: 'updated', record: toEducation(row) }
      }),
    )
  }

  deleteEducation({ accountId, id }: { accountId: string; id: string }): Promise<RecordDeleteOutcome> {
    return withRetry(() =>
      this.db.transaction(async (tx): Promise<RecordDeleteOutcome> => {
        const account = await lockAccount(tx, accountId)
        if (!account || account.status !== 'active') return { kind: 'account_inactive' }
        return (await deleteAndRenumber(tx, profileEducation, accountId, id)) ? { kind: 'deleted' } : { kind: 'not_found' }
      }),
    )
  }

  /* ---------------------------------------------------------------------- */
  /* Experience                                                              */
  /* ---------------------------------------------------------------------- */

  async addExperience({ accountId, record, limit }: { accountId: string; record: ExperienceInput; limit: number }): Promise<RecordCreateOutcome<ExperienceRecord>> {
    try {
      return await withRetry(() =>
        this.db.transaction(async (tx): Promise<RecordCreateOutcome<ExperienceRecord>> => {
          const account = await lockAccount(tx, accountId)
          if (!account || account.status !== 'active') return { kind: 'account_inactive' }
          const position = await nextPosition(tx, profileExperience, accountId, limit)
          if (position === undefined) return { kind: 'limit_reached' }
          const [row] = await tx.insert(profileExperience).values({ accountId, position, ...record }).returning(EXPERIENCE_COLUMNS)
          if (!row) throw new Error('experience insert returned no row')
          return { kind: 'created', record: toExperience(row) }
        }),
      )
    } catch (error) {
      if (isCeilingViolation(error)) return { kind: 'limit_reached' }
      throw error
    }
  }

  updateExperience({ accountId, id, patch, today }: { accountId: string; id: string; patch: ExperiencePatch; today: CalendarMonth }): Promise<RecordUpdateOutcome<ExperienceRecord>> {
    return withRetry(() =>
      this.db.transaction(async (tx): Promise<RecordUpdateOutcome<ExperienceRecord>> => {
        const account = await lockAccount(tx, accountId)
        if (!account || account.status !== 'active') return { kind: 'account_inactive' }
        const [existing] = await tx
          .select(EXPERIENCE_COLUMNS)
          .from(profileExperience)
          .where(and(eq(profileExperience.id, id), eq(profileExperience.accountId, accountId)))
          .limit(1)
        if (!existing) return { kind: 'not_found' }
        const merged = mergeExperience(toExperience(existing), patch, today)
        if (!merged.ok) return { kind: 'invalid', details: merged.details }
        const [row] = await tx
          .update(profileExperience)
          .set({ ...merged.next, updatedAt: nowSql })
          .where(and(eq(profileExperience.id, id), eq(profileExperience.accountId, accountId)))
          .returning(EXPERIENCE_COLUMNS)
        if (!row) return { kind: 'not_found' }
        return { kind: 'updated', record: toExperience(row) }
      }),
    )
  }

  deleteExperience({ accountId, id }: { accountId: string; id: string }): Promise<RecordDeleteOutcome> {
    return withRetry(() =>
      this.db.transaction(async (tx): Promise<RecordDeleteOutcome> => {
        const account = await lockAccount(tx, accountId)
        if (!account || account.status !== 'active') return { kind: 'account_inactive' }
        return (await deleteAndRenumber(tx, profileExperience, accountId, id)) ? { kind: 'deleted' } : { kind: 'not_found' }
      }),
    )
  }

  /* ---------------------------------------------------------------------- */
  /* Achievements                                                            */
  /* ---------------------------------------------------------------------- */

  async addAchievement({ accountId, record, limit }: { accountId: string; record: AchievementInput; limit: number }): Promise<RecordCreateOutcome<AchievementRecord>> {
    try {
      return await withRetry(() =>
        this.db.transaction(async (tx): Promise<RecordCreateOutcome<AchievementRecord>> => {
          const account = await lockAccount(tx, accountId)
          if (!account || account.status !== 'active') return { kind: 'account_inactive' }
          const position = await nextPosition(tx, profileAchievements, accountId, limit)
          if (position === undefined) return { kind: 'limit_reached' }
          const [row] = await tx.insert(profileAchievements).values({ accountId, position, ...record }).returning(ACHIEVEMENT_COLUMNS)
          if (!row) throw new Error('achievement insert returned no row')
          return { kind: 'created', record: toAchievement(row) }
        }),
      )
    } catch (error) {
      if (isCeilingViolation(error)) return { kind: 'limit_reached' }
      throw error
    }
  }

  updateAchievement({ accountId, id, patch, today }: { accountId: string; id: string; patch: AchievementPatch; today: CalendarMonth }): Promise<RecordUpdateOutcome<AchievementRecord>> {
    return withRetry(() =>
      this.db.transaction(async (tx): Promise<RecordUpdateOutcome<AchievementRecord>> => {
        const account = await lockAccount(tx, accountId)
        if (!account || account.status !== 'active') return { kind: 'account_inactive' }
        const [existing] = await tx
          .select(ACHIEVEMENT_COLUMNS)
          .from(profileAchievements)
          .where(and(eq(profileAchievements.id, id), eq(profileAchievements.accountId, accountId)))
          .limit(1)
        if (!existing) return { kind: 'not_found' }
        const merged = mergeAchievement(toAchievement(existing), patch, today)
        if (!merged.ok) return { kind: 'invalid', details: merged.details }
        const [row] = await tx
          .update(profileAchievements)
          .set({ ...merged.next, updatedAt: nowSql })
          .where(and(eq(profileAchievements.id, id), eq(profileAchievements.accountId, accountId)))
          .returning(ACHIEVEMENT_COLUMNS)
        if (!row) return { kind: 'not_found' }
        return { kind: 'updated', record: toAchievement(row) }
      }),
    )
  }

  deleteAchievement({ accountId, id }: { accountId: string; id: string }): Promise<RecordDeleteOutcome> {
    return withRetry(() =>
      this.db.transaction(async (tx): Promise<RecordDeleteOutcome> => {
        const account = await lockAccount(tx, accountId)
        if (!account || account.status !== 'active') return { kind: 'account_inactive' }
        return (await deleteAndRenumber(tx, profileAchievements, accountId, id)) ? { kind: 'deleted' } : { kind: 'not_found' }
      }),
    )
  }

  /* ---------------------------------------------------------------------- */
  /* Skills                                                                  */
  /* ---------------------------------------------------------------------- */

  replaceSkills({ accountId, skills }: { accountId: string; skills: readonly SkillInput[] }): Promise<SkillsReplaceOutcome> {
    return withRetry(() =>
      this.db.transaction(async (tx): Promise<SkillsReplaceOutcome> => {
        const account = await lockAccount(tx, accountId)
        if (!account || account.status !== 'active') return { kind: 'account_inactive' }
        await tx.delete(profileSkills).where(eq(profileSkills.accountId, accountId))
        if (skills.length === 0) return { kind: 'replaced', skills: [] }
        const rows = await tx
          .insert(profileSkills)
          .values(skills.map((skill, position) => ({ accountId, skillKey: skill.skillKey, skill: skill.skill, level: skill.level, position })))
          .returning(SKILL_COLUMNS)
        return { kind: 'replaced', skills: rows.map(toSkill).sort((a, b) => a.position - b.position) }
      }),
    )
  }

  /* ---------------------------------------------------------------------- */
  /* Picture (migration 0009)                                                */
  /* ---------------------------------------------------------------------- */

  async loadPicture(accountId: string): Promise<ProfilePictureRecord | undefined> {
    const [row] = await this.db.select(PICTURE_COLUMNS).from(profilePictures).where(eq(profilePictures.accountId, accountId)).limit(1)
    return row ? toPicture(row) : undefined
  }

  replacePicture({ accountId, picture }: { accountId: string; picture: ProfilePictureInput }): Promise<PictureReplaceOutcome> {
    return withRetry(() =>
      this.commitGuarded(async (tx): Promise<PictureReplaceOutcome> => {
        const account = await lockAccount(tx, accountId)
        if (!account || account.status !== 'active') return { kind: 'account_inactive' }
        const [current] = await tx.select({ objectKey: profilePictures.objectKey }).from(profilePictures).where(eq(profilePictures.accountId, accountId)).limit(1)
        if (current) {
          const [updated] = await tx
            .update(profilePictures)
            .set({ version: picture.version, objectKey: picture.objectKey, byteSize: picture.byteSize, width: picture.width, height: picture.height, updatedAt: nowSql })
            .where(eq(profilePictures.accountId, accountId))
            .returning(PICTURE_COLUMNS)
          if (!updated) throw new Error('picture update returned no row')
          return { kind: 'replaced', record: toPicture(updated), previousObjectKey: current.objectKey }
        }
        const [inserted] = await tx
          .insert(profilePictures)
          .values({
            accountId,
            version: picture.version,
            objectKey: picture.objectKey,
            contentType: picture.contentType,
            byteSize: picture.byteSize,
            width: picture.width,
            height: picture.height,
          })
          .returning(PICTURE_COLUMNS)
        if (!inserted) throw new Error('picture insert returned no row')
        return { kind: 'replaced', record: toPicture(inserted), previousObjectKey: null }
      }),
    )
  }

  deletePicture({ accountId }: { accountId: string }): Promise<PictureDeleteOutcome> {
    return withRetry(() =>
      this.commitGuarded(async (tx): Promise<PictureDeleteOutcome> => {
        const account = await lockAccount(tx, accountId)
        if (!account || account.status !== 'active') return { kind: 'account_inactive' }
        const [deleted] = await tx.delete(profilePictures).where(eq(profilePictures.accountId, accountId)).returning({ objectKey: profilePictures.objectKey })
        return deleted ? { kind: 'deleted', objectKey: deleted.objectKey } : { kind: 'not_found' }
      }),
    )
  }
}
