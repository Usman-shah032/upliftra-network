import { accountInactive } from '../auth/errors.js'
import type { AccountRecord } from '../auth/store.js'
import { validationError } from '../auth/validation.js'
import { PROFILE_RECORD_LIMITS, PROFILE_TEXT_LIMITS, type SkillLevel } from '../db/constants.js'
import type { Clock } from '../lib/clock.js'
import type { ErrorDetail } from '../lib/errors.js'
import type { Logger } from '../lib/logger.js'
import { computeCompletion, type ProfileCompletion } from './completion.js'
import { profileLimitReached, profileRecordNotFound, type ProfileCollection } from './errors.js'
import { codePointLength, deriveSkillKey, findTextProblem } from './normalize.js'
import { achievementIssues, calendarMonthOf, educationIssues, experienceIssues } from './rules.js'
import type { ProfileStore, RecordCreateOutcome, RecordDeleteOutcome, RecordUpdateOutcome } from './store.js'
import type {
  AchievementInput,
  AchievementPatch,
  AchievementRecord,
  EducationInput,
  EducationPatch,
  EducationRecord,
  ExperienceInput,
  ExperiencePatch,
  ExperienceRecord,
  ProfileAggregate,
  ProfilePatch,
  ProfilePictureRecord,
  SkillInput,
  SkillRecord,
} from './types.js'
import { SKILL_LIST_RULES } from './validation.js'

/**
 * Use-case layer of the profile module. The router has parsed and
 * normalised the body; each method applies the remaining rules (dates,
 * ceilings, the skill list), calls exactly one store use case with the
 * session's account id as the only identity, maps the outcome to a result
 * or an `AppError`, and logs an operation and outcome, never any input.
 */

export interface ProfileServiceDependencies {
  readonly store: ProfileStore
  readonly clock: Clock
}

interface RequestContext {
  /** Request-bound logger; lines carry the request id and never any input. */
  readonly log: Logger
  /** The signed-in account from the session; ownership derives from nothing else. */
  readonly account: AccountRecord
}

export interface ProfileView {
  readonly displayName: string
  readonly aggregate: ProfileAggregate
  readonly completion: ProfileCompletion
  /** The stored picture row, when the member has one; it does not count towards completion. */
  readonly picture: ProfilePictureRecord | undefined
}

/** A skill as the client submitted it, after schema normalisation and before key derivation. */
export interface SubmittedSkill {
  readonly skill: string
  readonly level: SkillLevel | null
}

export interface ProfileService {
  get(input: RequestContext): Promise<ProfileView>
  update(input: RequestContext & { readonly patch: ProfilePatch }): Promise<ProfileView>

  addEducation(input: RequestContext & { readonly record: EducationInput }): Promise<EducationRecord>
  updateEducation(input: RequestContext & { readonly id: string; readonly patch: EducationPatch }): Promise<EducationRecord>
  deleteEducation(input: RequestContext & { readonly id: string }): Promise<void>

  addExperience(input: RequestContext & { readonly record: ExperienceInput }): Promise<ExperienceRecord>
  updateExperience(input: RequestContext & { readonly id: string; readonly patch: ExperiencePatch }): Promise<ExperienceRecord>
  deleteExperience(input: RequestContext & { readonly id: string }): Promise<void>

  addAchievement(input: RequestContext & { readonly record: AchievementInput }): Promise<AchievementRecord>
  updateAchievement(input: RequestContext & { readonly id: string; readonly patch: AchievementPatch }): Promise<AchievementRecord>
  deleteAchievement(input: RequestContext & { readonly id: string }): Promise<void>

  /** Validates the whole list, then replaces the stored list atomically; any refusal leaves the previous list intact. */
  replaceSkills(input: RequestContext & { readonly skills: readonly SubmittedSkill[] }): Promise<readonly SkillRecord[]>
}

/**
 * Derives the canonical key of every submitted skill and refuses the list
 * as a whole on the first class of problem: a key that is empty or longer
 * than the storage limit, or two labels that fold to the same key. Order is
 * preserved; positions are assigned by the store from that order.
 */
export function prepareSkillList(skills: readonly SubmittedSkill[]): { readonly ok: true; readonly skills: SkillInput[] } | { readonly ok: false; readonly details: ErrorDetail[] } {
  const prepared: SkillInput[] = []
  const details: ErrorDetail[] = []
  const seen = new Map<string, number>()
  skills.forEach((submitted, index) => {
    const path = `skills.${index}.skill`
    const skillKey = deriveSkillKey(submitted.skill)
    if (skillKey.length === 0) {
      details.push({ path, message: SKILL_LIST_RULES.keyEmpty })
      return
    }
    if (codePointLength(skillKey) > PROFILE_TEXT_LIMITS.skill || findTextProblem(skillKey) !== undefined) {
      details.push({ path, message: SKILL_LIST_RULES.keyTooLong })
      return
    }
    if (seen.has(skillKey)) {
      details.push({ path, message: SKILL_LIST_RULES.duplicate })
      return
    }
    seen.set(skillKey, index)
    prepared.push({ skill: submitted.skill, skillKey, level: submitted.level })
  })
  return details.length === 0 ? { ok: true, skills: prepared } : { ok: false, details }
}

export function createProfileService(deps: ProfileServiceDependencies): ProfileService {
  const today = () => calendarMonthOf(deps.clock)

  function created<R>(outcome: RecordCreateOutcome<R>, collection: ProfileCollection, log: Logger, operation: string): R {
    log.info({ operation, outcome: outcome.kind }, 'profile record creation handled')
    switch (outcome.kind) {
      case 'created':
        return outcome.record
      case 'limit_reached':
        throw profileLimitReached(collection, PROFILE_RECORD_LIMITS[collection])
      case 'account_inactive':
        throw accountInactive()
    }
  }

  function updated<R>(outcome: RecordUpdateOutcome<R>, log: Logger, operation: string): R {
    log.info({ operation, outcome: outcome.kind }, 'profile record update handled')
    switch (outcome.kind) {
      case 'updated':
        return outcome.record
      case 'not_found':
        throw profileRecordNotFound()
      case 'invalid':
        throw validationError(outcome.details)
      case 'account_inactive':
        throw accountInactive()
    }
  }

  function deleted(outcome: RecordDeleteOutcome, log: Logger, operation: string): void {
    log.info({ operation, outcome: outcome.kind }, 'profile record deletion handled')
    switch (outcome.kind) {
      case 'deleted':
        return
      case 'not_found':
        throw profileRecordNotFound()
      case 'account_inactive':
        throw accountInactive()
    }
  }

  return {
    async get({ account }) {
      const aggregate = await deps.store.loadProfile(account.id)
      const picture = await deps.store.loadPicture(account.id)
      return { displayName: account.displayName, aggregate, completion: computeCompletion(aggregate), picture }
    },

    async update({ account, patch, log }) {
      const outcome = await deps.store.updateProfile({ accountId: account.id, patch })
      log.info({ operation: 'profile.update', outcome: outcome.kind }, 'profile update handled')
      if (outcome.kind === 'account_inactive') throw accountInactive()
      const picture = await deps.store.loadPicture(account.id)
      return { displayName: outcome.displayName, aggregate: outcome.aggregate, completion: computeCompletion(outcome.aggregate), picture }
    },

    async addEducation({ account, record, log }) {
      const issues = educationIssues(record, today())
      if (issues.length > 0) throw validationError(issues)
      return created(await deps.store.addEducation({ accountId: account.id, record, limit: PROFILE_RECORD_LIMITS.education }), 'education', log, 'profile.education.add')
    },
    async updateEducation({ account, id, patch, log }) {
      return updated(await deps.store.updateEducation({ accountId: account.id, id, patch, today: today() }), log, 'profile.education.update')
    },
    async deleteEducation({ account, id, log }) {
      deleted(await deps.store.deleteEducation({ accountId: account.id, id }), log, 'profile.education.delete')
    },

    async addExperience({ account, record, log }) {
      const issues = experienceIssues(record, today())
      if (issues.length > 0) throw validationError(issues)
      return created(await deps.store.addExperience({ accountId: account.id, record, limit: PROFILE_RECORD_LIMITS.experience }), 'experience', log, 'profile.experience.add')
    },
    async updateExperience({ account, id, patch, log }) {
      return updated(await deps.store.updateExperience({ accountId: account.id, id, patch, today: today() }), log, 'profile.experience.update')
    },
    async deleteExperience({ account, id, log }) {
      deleted(await deps.store.deleteExperience({ accountId: account.id, id }), log, 'profile.experience.delete')
    },

    async addAchievement({ account, record, log }) {
      const issues = achievementIssues(record, today())
      if (issues.length > 0) throw validationError(issues)
      return created(await deps.store.addAchievement({ accountId: account.id, record, limit: PROFILE_RECORD_LIMITS.achievements }), 'achievements', log, 'profile.achievement.add')
    },
    async updateAchievement({ account, id, patch, log }) {
      return updated(await deps.store.updateAchievement({ accountId: account.id, id, patch, today: today() }), log, 'profile.achievement.update')
    },
    async deleteAchievement({ account, id, log }) {
      deleted(await deps.store.deleteAchievement({ accountId: account.id, id }), log, 'profile.achievement.delete')
    },

    async replaceSkills({ account, skills, log }) {
      if (skills.length > PROFILE_RECORD_LIMITS.skills) throw profileLimitReached('skills', PROFILE_RECORD_LIMITS.skills)
      const prepared = prepareSkillList(skills)
      if (!prepared.ok) throw validationError(prepared.details)
      const outcome = await deps.store.replaceSkills({ accountId: account.id, skills: prepared.skills })
      log.info({ operation: 'profile.skills.replace', outcome: outcome.kind, count: prepared.skills.length }, 'skill list replacement handled')
      if (outcome.kind === 'account_inactive') throw accountInactive()
      return outcome.skills
    },
  }
}
