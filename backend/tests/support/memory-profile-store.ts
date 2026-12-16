import { randomUUID } from 'node:crypto'
import type { Clock } from '../../src/lib/clock.js'
import { mergeAchievement, mergeEducation, mergeExperience } from '../../src/profile/rules.js'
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
} from '../../src/profile/store.js'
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
} from '../../src/profile/types.js'
import type { MemoryAuthStore } from './memory-auth-store.js'

/**
 * In-memory `ProfileStore` for service and router tests. It shares the
 * account map of the `MemoryAuthStore` so the display name is canonical in
 * one place and the status check under the "lock" sees what the auth side
 * sees. It follows the same rules as the SQL (account must be active, one
 * head row per account created on first write, contiguous positions with
 * single-row ascending renumbering after a deletion, unique position and
 * skill key per account, ceilings) and records every write as a unit so a
 * test can prove atomicity: `failNextWith` aborts the next write before
 * anything changes, and a write that throws midway never happens here
 * because each one is applied only after every rule passed.
 */

interface PositionedRecord {
  readonly id: string
  readonly accountId: string
  readonly position: number
}

export class MemoryProfileStore implements ProfileStore {
  readonly profiles = new Map<string, ProfileHeadRecord>()
  readonly education: EducationRecord[] = []
  readonly experience: ExperienceRecord[] = []
  readonly skills: SkillRecord[] = []
  readonly achievements: AchievementRecord[] = []
  readonly pictures = new Map<string, ProfilePictureRecord>()
  /** Test hook: when set, the next write throws this error before changing anything. */
  failNextWith: Error | undefined
  /** Test hook: when set, the next `loadPicture` throws this error instead of answering. */
  failNextPictureReadWith: Error | undefined
  /** Test hook: runs once, right after the next `loadPicture` has taken its answer (a racing writer). */
  afterNextPictureRead: (() => void) | undefined
  /** Every `loadPicture` call's account id, in order (for assertions on how many reads a flow needs). */
  readonly pictureReads: string[] = []
  /**
   * Test hook for an ambiguous commit of the next picture write: `applied`
   * makes the change durable and then throws `StoreCommitUncertainError`
   * (the commit went through but the answer was lost); `lost` throws the
   * same error without applying anything (the commit never happened).
   */
  uncertainNextCommit: 'applied' | 'lost' | undefined
  /** Every write use case that completed, in order (for atomicity and scoping assertions). */
  readonly writes: string[] = []

  constructor(
    private readonly auth: MemoryAuthStore,
    private readonly clock: Clock,
  ) {}

  private now(): Date {
    return this.clock.now()
  }

  private maybeFail(): void {
    if (this.failNextWith) {
      const error = this.failNextWith
      this.failNextWith = undefined
      throw error
    }
  }

  /** The "lock": the account must exist and be active at the moment of the write. */
  private activeAccount(accountId: string) {
    const account = this.auth.accounts.get(accountId)
    return account && account.status === 'active' ? account : undefined
  }

  private aggregate(accountId: string): ProfileAggregate {
    const byPosition = <T extends { position: number }>(rows: readonly T[]) => [...rows].sort((a, b) => a.position - b.position)
    return {
      profile: this.profiles.get(accountId),
      education: byPosition(this.education.filter((row) => row.accountId === accountId)),
      experience: byPosition(this.experience.filter((row) => row.accountId === accountId)),
      skills: byPosition(this.skills.filter((row) => row.accountId === accountId)),
      achievements: byPosition(this.achievements.filter((row) => row.accountId === accountId)),
    }
  }

  async loadProfile(accountId: string): Promise<ProfileAggregate> {
    return this.aggregate(accountId)
  }

  async updateProfile({ accountId, patch }: { accountId: string; patch: ProfilePatch }): Promise<ProfileUpdateOutcome> {
    this.maybeFail()
    const account = this.activeAccount(accountId)
    if (!account) return { kind: 'account_inactive' }
    const now = this.now()
    if (patch.displayName !== undefined) this.auth.accounts.set(accountId, { ...account, displayName: patch.displayName })
    const head = (['headline', 'about', 'location', 'visibility'] as const).filter((key) => patch[key] !== undefined)
    if (head.length > 0) {
      const existing = this.profiles.get(accountId)
      const next: ProfileHeadRecord = {
        accountId,
        headline: existing?.headline ?? null,
        about: existing?.about ?? null,
        location: existing?.location ?? null,
        visibility: existing?.visibility ?? 'private',
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        ...Object.fromEntries(head.map((key) => [key, patch[key]])),
      }
      this.profiles.set(accountId, next)
    }
    this.writes.push('updateProfile')
    return { kind: 'updated', displayName: this.auth.accounts.get(accountId)!.displayName, aggregate: this.aggregate(accountId) }
  }

  /* ---------------------------------------------------------------------- */
  /* Shared child-record mechanics                                           */
  /* ---------------------------------------------------------------------- */

  private nextPosition(rows: readonly PositionedRecord[], accountId: string, limit: number): number | undefined {
    const mine = rows.filter((row) => row.accountId === accountId)
    const next = mine.reduce((max, row) => Math.max(max, row.position), -1) + 1
    return mine.length >= limit || next >= limit ? undefined : next
  }

  /** Removes the record and renumbers the following ones one at a time in ascending order; throws if two rows would collide. */
  private deleteAndRenumber<T extends PositionedRecord>(rows: T[], accountId: string, id: string): boolean {
    const index = rows.findIndex((row) => row.id === id && row.accountId === accountId)
    if (index === -1) return false
    const [deleted] = rows.splice(index, 1)
    const following = rows.filter((row) => row.accountId === accountId && row.position > deleted!.position).sort((a, b) => a.position - b.position)
    for (const row of following) {
      const target = row.position - 1
      if (rows.some((other) => other.accountId === accountId && other.position === target)) throw new Error('position collision during renumbering')
      rows[rows.indexOf(row)] = { ...row, position: target }
    }
    return true
  }

  /* ---------------------------------------------------------------------- */
  /* Education                                                               */
  /* ---------------------------------------------------------------------- */

  async addEducation({ accountId, record, limit }: { accountId: string; record: EducationInput; limit: number }): Promise<RecordCreateOutcome<EducationRecord>> {
    this.maybeFail()
    if (!this.activeAccount(accountId)) return { kind: 'account_inactive' }
    const position = this.nextPosition(this.education, accountId, limit)
    if (position === undefined) return { kind: 'limit_reached' }
    const now = this.now()
    const row: EducationRecord = { id: randomUUID(), accountId, position, ...record, createdAt: now, updatedAt: now }
    this.education.push(row)
    this.writes.push('addEducation')
    return { kind: 'created', record: row }
  }

  async updateEducation({ accountId, id, patch, today }: { accountId: string; id: string; patch: EducationPatch; today: CalendarMonth }): Promise<RecordUpdateOutcome<EducationRecord>> {
    this.maybeFail()
    if (!this.activeAccount(accountId)) return { kind: 'account_inactive' }
    const index = this.education.findIndex((row) => row.id === id && row.accountId === accountId)
    if (index === -1) return { kind: 'not_found' }
    const merged = mergeEducation(this.education[index]!, patch, today)
    if (!merged.ok) return { kind: 'invalid', details: merged.details }
    const row: EducationRecord = { ...this.education[index]!, ...merged.next, updatedAt: this.now() }
    this.education[index] = row
    this.writes.push('updateEducation')
    return { kind: 'updated', record: row }
  }

  async deleteEducation({ accountId, id }: { accountId: string; id: string }): Promise<RecordDeleteOutcome> {
    this.maybeFail()
    if (!this.activeAccount(accountId)) return { kind: 'account_inactive' }
    const deleted = this.deleteAndRenumber(this.education, accountId, id)
    if (deleted) this.writes.push('deleteEducation')
    return deleted ? { kind: 'deleted' } : { kind: 'not_found' }
  }

  /* ---------------------------------------------------------------------- */
  /* Experience                                                              */
  /* ---------------------------------------------------------------------- */

  async addExperience({ accountId, record, limit }: { accountId: string; record: ExperienceInput; limit: number }): Promise<RecordCreateOutcome<ExperienceRecord>> {
    this.maybeFail()
    if (!this.activeAccount(accountId)) return { kind: 'account_inactive' }
    const position = this.nextPosition(this.experience, accountId, limit)
    if (position === undefined) return { kind: 'limit_reached' }
    const now = this.now()
    const row: ExperienceRecord = { id: randomUUID(), accountId, position, ...record, createdAt: now, updatedAt: now }
    this.experience.push(row)
    this.writes.push('addExperience')
    return { kind: 'created', record: row }
  }

  async updateExperience({ accountId, id, patch, today }: { accountId: string; id: string; patch: ExperiencePatch; today: CalendarMonth }): Promise<RecordUpdateOutcome<ExperienceRecord>> {
    this.maybeFail()
    if (!this.activeAccount(accountId)) return { kind: 'account_inactive' }
    const index = this.experience.findIndex((row) => row.id === id && row.accountId === accountId)
    if (index === -1) return { kind: 'not_found' }
    const merged = mergeExperience(this.experience[index]!, patch, today)
    if (!merged.ok) return { kind: 'invalid', details: merged.details }
    const row: ExperienceRecord = { ...this.experience[index]!, ...merged.next, updatedAt: this.now() }
    this.experience[index] = row
    this.writes.push('updateExperience')
    return { kind: 'updated', record: row }
  }

  async deleteExperience({ accountId, id }: { accountId: string; id: string }): Promise<RecordDeleteOutcome> {
    this.maybeFail()
    if (!this.activeAccount(accountId)) return { kind: 'account_inactive' }
    const deleted = this.deleteAndRenumber(this.experience, accountId, id)
    if (deleted) this.writes.push('deleteExperience')
    return deleted ? { kind: 'deleted' } : { kind: 'not_found' }
  }

  /* ---------------------------------------------------------------------- */
  /* Achievements                                                            */
  /* ---------------------------------------------------------------------- */

  async addAchievement({ accountId, record, limit }: { accountId: string; record: AchievementInput; limit: number }): Promise<RecordCreateOutcome<AchievementRecord>> {
    this.maybeFail()
    if (!this.activeAccount(accountId)) return { kind: 'account_inactive' }
    const position = this.nextPosition(this.achievements, accountId, limit)
    if (position === undefined) return { kind: 'limit_reached' }
    const now = this.now()
    const row: AchievementRecord = { id: randomUUID(), accountId, position, ...record, createdAt: now, updatedAt: now }
    this.achievements.push(row)
    this.writes.push('addAchievement')
    return { kind: 'created', record: row }
  }

  async updateAchievement({ accountId, id, patch, today }: { accountId: string; id: string; patch: AchievementPatch; today: CalendarMonth }): Promise<RecordUpdateOutcome<AchievementRecord>> {
    this.maybeFail()
    if (!this.activeAccount(accountId)) return { kind: 'account_inactive' }
    const index = this.achievements.findIndex((row) => row.id === id && row.accountId === accountId)
    if (index === -1) return { kind: 'not_found' }
    const merged = mergeAchievement(this.achievements[index]!, patch, today)
    if (!merged.ok) return { kind: 'invalid', details: merged.details }
    const row: AchievementRecord = { ...this.achievements[index]!, ...merged.next, updatedAt: this.now() }
    this.achievements[index] = row
    this.writes.push('updateAchievement')
    return { kind: 'updated', record: row }
  }

  async deleteAchievement({ accountId, id }: { accountId: string; id: string }): Promise<RecordDeleteOutcome> {
    this.maybeFail()
    if (!this.activeAccount(accountId)) return { kind: 'account_inactive' }
    const deleted = this.deleteAndRenumber(this.achievements, accountId, id)
    if (deleted) this.writes.push('deleteAchievement')
    return deleted ? { kind: 'deleted' } : { kind: 'not_found' }
  }

  /* ---------------------------------------------------------------------- */
  /* Skills                                                                  */
  /* ---------------------------------------------------------------------- */

  async replaceSkills({ accountId, skills }: { accountId: string; skills: readonly SkillInput[] }): Promise<SkillsReplaceOutcome> {
    this.maybeFail()
    if (!this.activeAccount(accountId)) return { kind: 'account_inactive' }
    const keys = new Set(skills.map((skill) => skill.skillKey))
    if (keys.size !== skills.length) throw new Error('duplicate skill key (primary key violation)')
    const now = this.now()
    const rows: SkillRecord[] = skills.map((skill, position) => ({ accountId, skillKey: skill.skillKey, skill: skill.skill, level: skill.level, position, createdAt: now }))
    // Atomic: the previous list is removed and the new one added in one step.
    const kept = this.skills.filter((row) => row.accountId !== accountId)
    this.skills.splice(0, this.skills.length, ...kept, ...rows)
    this.writes.push('replaceSkills')
    return { kind: 'replaced', skills: rows }
  }

  /* ---------------------------------------------------------------------- */
  /* Picture                                                                 */
  /* ---------------------------------------------------------------------- */

  async loadPicture(accountId: string): Promise<ProfilePictureRecord | undefined> {
    this.pictureReads.push(accountId)
    if (this.failNextPictureReadWith) {
      const error = this.failNextPictureReadWith
      this.failNextPictureReadWith = undefined
      throw error
    }
    const record = this.pictures.get(accountId)
    const after = this.afterNextPictureRead
    this.afterNextPictureRead = undefined
    after?.()
    return record
  }

  /** Applies `change` as one unit, honouring the uncertain-commit hook. */
  private commit<T>(change: () => T): T {
    const mode = this.uncertainNextCommit
    this.uncertainNextCommit = undefined
    if (mode === 'lost') throw new StoreCommitUncertainError(new Error('simulated lost commit'))
    const result = change()
    if (mode === 'applied') throw new StoreCommitUncertainError(new Error('simulated commit with lost answer'))
    return result
  }

  async replacePicture({ accountId, picture }: { accountId: string; picture: ProfilePictureInput }): Promise<PictureReplaceOutcome> {
    this.maybeFail()
    if (!this.activeAccount(accountId)) return { kind: 'account_inactive' }
    const existing = this.pictures.get(accountId)
    for (const other of this.pictures.values()) {
      if (other.objectKey === picture.objectKey && other.accountId !== accountId) throw new Error('duplicate object key (unique violation)')
    }
    const now = this.now()
    const record: ProfilePictureRecord = {
      accountId,
      version: picture.version,
      objectKey: picture.objectKey,
      contentType: existing?.contentType ?? picture.contentType,
      byteSize: picture.byteSize,
      width: picture.width,
      height: picture.height,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    }
    return this.commit(() => {
      this.pictures.set(accountId, record)
      this.writes.push('replacePicture')
      return { kind: 'replaced', record, previousObjectKey: existing?.objectKey ?? null }
    })
  }

  async deletePicture({ accountId }: { accountId: string }): Promise<PictureDeleteOutcome> {
    this.maybeFail()
    if (!this.activeAccount(accountId)) return { kind: 'account_inactive' }
    const existing = this.pictures.get(accountId)
    return this.commit(() => {
      if (!existing) return { kind: 'not_found' }
      this.pictures.delete(accountId)
      this.writes.push('deletePicture')
      return { kind: 'deleted', objectKey: existing.objectKey }
    })
  }
}
