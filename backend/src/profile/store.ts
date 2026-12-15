import type { ErrorDetail } from '../lib/errors.js'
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
  ProfilePatch,
  SkillInput,
  SkillRecord,
} from './types.js'

/**
 * Persistence boundary for profiles. `loadProfile` is the only read; every
 * other method is one write use case and one database transaction that
 *
 *  1. locks the `accounts` row (`FOR NO KEY UPDATE`) and re-checks that the
 *     account is still `active`, so a write can never race a suspension or
 *     deactivation; the profile tables follow `account_tokens` in the
 *     approved lock order and nothing else is locked;
 *  2. scopes every statement to that account id (the only identity a
 *     caller may supply is the session's, and child records are addressed
 *     by `(id, account_id)`, so a foreign record simply does not exist);
 *  3. assigns positions itself and, after a deletion, closes the gap with
 *     one single-row update per following record in ascending order, each
 *     moving into the slot the previous one freed, so the immediate unique
 *     index on `(account_id, position)` is never violated mid-statement.
 *
 * Outcomes are values, never exceptions, for every expected refusal; the
 * service maps them to responses. An unexpected failure propagates and rolls
 * the transaction back. The Drizzle implementation lives in
 * `store.drizzle.ts`; an in-memory double lives in `tests/support/`.
 */

export interface ProfileWriteRefusal {
  readonly kind: 'account_inactive'
}

export type ProfileUpdateOutcome = { readonly kind: 'updated'; readonly displayName: string; readonly aggregate: ProfileAggregate } | ProfileWriteRefusal

export type RecordCreateOutcome<R> = { readonly kind: 'created'; readonly record: R } | { readonly kind: 'limit_reached' } | ProfileWriteRefusal

export type RecordUpdateOutcome<R> =
  | { readonly kind: 'updated'; readonly record: R }
  | { readonly kind: 'not_found' }
  | { readonly kind: 'invalid'; readonly details: readonly ErrorDetail[] }
  | ProfileWriteRefusal

export type RecordDeleteOutcome = { readonly kind: 'deleted' } | { readonly kind: 'not_found' } | ProfileWriteRefusal

export type SkillsReplaceOutcome = { readonly kind: 'replaced'; readonly skills: readonly SkillRecord[] } | ProfileWriteRefusal

export interface ProfileStore {
  /** Read-only; never creates anything. An account without a `profiles` row gets `profile: undefined`. */
  loadProfile(accountId: string): Promise<ProfileAggregate>

  /** Display name to `accounts`, head fields to `profiles` (row created on first write), one transaction. */
  updateProfile(input: { readonly accountId: string; readonly patch: ProfilePatch }): Promise<ProfileUpdateOutcome>

  addEducation(input: { readonly accountId: string; readonly record: EducationInput; readonly limit: number }): Promise<RecordCreateOutcome<EducationRecord>>
  updateEducation(input: {
    readonly accountId: string
    readonly id: string
    readonly patch: EducationPatch
    readonly today: CalendarMonth
  }): Promise<RecordUpdateOutcome<EducationRecord>>
  deleteEducation(input: { readonly accountId: string; readonly id: string }): Promise<RecordDeleteOutcome>

  addExperience(input: { readonly accountId: string; readonly record: ExperienceInput; readonly limit: number }): Promise<RecordCreateOutcome<ExperienceRecord>>
  updateExperience(input: {
    readonly accountId: string
    readonly id: string
    readonly patch: ExperiencePatch
    readonly today: CalendarMonth
  }): Promise<RecordUpdateOutcome<ExperienceRecord>>
  deleteExperience(input: { readonly accountId: string; readonly id: string }): Promise<RecordDeleteOutcome>

  addAchievement(input: { readonly accountId: string; readonly record: AchievementInput; readonly limit: number }): Promise<RecordCreateOutcome<AchievementRecord>>
  updateAchievement(input: {
    readonly accountId: string
    readonly id: string
    readonly patch: AchievementPatch
    readonly today: CalendarMonth
  }): Promise<RecordUpdateOutcome<AchievementRecord>>
  deleteAchievement(input: { readonly accountId: string; readonly id: string }): Promise<RecordDeleteOutcome>

  /** Deletes every skill of the account and inserts the list with positions 0..n-1, atomically. */
  replaceSkills(input: { readonly accountId: string; readonly skills: readonly SkillInput[] }): Promise<SkillsReplaceOutcome>
}
