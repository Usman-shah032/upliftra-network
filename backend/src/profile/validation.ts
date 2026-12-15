import { z } from 'zod'
import { displayNameSchema, parseBody } from '../auth/validation.js'
import { ACHIEVEMENT_KINDS, PROFILE_RECORD_LIMITS, PROFILE_TEXT_LIMITS, PROFILE_VISIBILITIES, PROFILE_YEAR_RANGE, SKILL_LEVELS } from '../db/constants.js'
import { codePointLength, findTextProblem, normalizeMultiLine, normalizeSingleLine } from './normalize.js'
import type { AchievementInput, AchievementPatch, EducationInput, EducationPatch, ExperienceInput, ExperiencePatch, ProfilePatch } from './types.js'

/**
 * Request-body schemas for the profile endpoints. Every rule has a fixed,
 * value-free message keyed by field. Text fields are normalised here
 * (`normalize.ts`) so that services and stores only ever see canonical
 * values that satisfy the storage CHECK constraints; an optional field that
 * is empty after normalisation becomes `null`, never an empty string.
 *
 * Unknown fields are refused by `strictObject`, which is also what keeps
 * protected account fields (e-mail, category, status, roles, legal
 * acceptance, identifiers) out of every profile request: no schema here
 * names them, so a body carrying one is a validation failure.
 *
 * Date-consistency rules that need "today" live in `rules.ts` and are
 * applied by the service (create) and inside the write transaction
 * (partial update, on the merged record).
 */

/** Generous raw bound (UTF-16 units) before normalisation; the real limit is counted in code points afterwards. */
const rawBound = (limit: number) => limit * 4 + 256

const acceptable = (value: string, limit: number, multiLine: boolean) =>
  value.length > 0 && findTextProblem(value, multiLine) === undefined && codePointLength(value) <= limit

/** Required single-line text, 1..limit code points after normalisation. */
function line(limit: number) {
  return z
    .string()
    .max(rawBound(limit))
    .transform(normalizeSingleLine)
    .refine((value) => acceptable(value, limit, false))
}

/** Optional single-line text: `null` or empty clears; otherwise 1..limit code points. */
function optionalLine(limit: number) {
  return z
    .string()
    .max(rawBound(limit))
    .nullable()
    .transform((value) => (value === null ? null : normalizeSingleLine(value)))
    .transform((value) => (value === '' ? null : value))
    .refine((value) => value === null || acceptable(value, limit, false))
}

/** Optional multi-line text with the same clearing rule. */
function optionalParagraph(limit: number) {
  return z
    .string()
    .max(rawBound(limit))
    .nullable()
    .transform((value) => (value === null ? null : normalizeMultiLine(value)))
    .transform((value) => (value === '' ? null : value))
    .refine((value) => value === null || acceptable(value, limit, true))
}

const year = z.number().int().min(PROFILE_YEAR_RANGE.min).max(PROFILE_YEAR_RANGE.max)
const month = z.number().int().min(1).max(12)

/* ------------------------------------------------------------------------ */
/* Profile head                                                              */
/* ------------------------------------------------------------------------ */

export const profilePatchSchema = z
  .strictObject({
    displayName: displayNameSchema.optional(),
    headline: optionalLine(PROFILE_TEXT_LIMITS.headline).optional(),
    about: optionalParagraph(PROFILE_TEXT_LIMITS.about).optional(),
    location: optionalLine(PROFILE_TEXT_LIMITS.location).optional(),
    visibility: z.enum(PROFILE_VISIBILITIES).optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined))

/* ------------------------------------------------------------------------ */
/* Education                                                                 */
/* ------------------------------------------------------------------------ */

const educationFields = {
  institution: line(PROFILE_TEXT_LIMITS.name),
  qualification: line(PROFILE_TEXT_LIMITS.name),
  fieldOfStudy: optionalLine(PROFILE_TEXT_LIMITS.name),
  startYear: year,
  endYear: year.nullable(),
  isCurrent: z.boolean(),
  description: optionalParagraph(PROFILE_TEXT_LIMITS.educationDescription),
}

export const educationCreateSchema = z.strictObject({
  ...educationFields,
  fieldOfStudy: educationFields.fieldOfStudy.default(null),
  endYear: educationFields.endYear.default(null),
  isCurrent: educationFields.isCurrent.default(false),
  description: educationFields.description.default(null),
})

export const educationPatchSchema = z
  .strictObject({
    institution: educationFields.institution.optional(),
    qualification: educationFields.qualification.optional(),
    fieldOfStudy: educationFields.fieldOfStudy.optional(),
    startYear: educationFields.startYear.optional(),
    endYear: educationFields.endYear.optional(),
    isCurrent: educationFields.isCurrent.optional(),
    description: educationFields.description.optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined))

/* ------------------------------------------------------------------------ */
/* Experience                                                                */
/* ------------------------------------------------------------------------ */

const experienceFields = {
  organization: line(PROFILE_TEXT_LIMITS.name),
  title: line(PROFILE_TEXT_LIMITS.name),
  location: optionalLine(PROFILE_TEXT_LIMITS.location),
  startYear: year,
  startMonth: month,
  endYear: year.nullable(),
  endMonth: month.nullable(),
  isCurrent: z.boolean(),
  description: optionalParagraph(PROFILE_TEXT_LIMITS.experienceDescription),
}

export const experienceCreateSchema = z.strictObject({
  ...experienceFields,
  location: experienceFields.location.default(null),
  endYear: experienceFields.endYear.default(null),
  endMonth: experienceFields.endMonth.default(null),
  isCurrent: experienceFields.isCurrent.default(false),
  description: experienceFields.description.default(null),
})

export const experiencePatchSchema = z
  .strictObject({
    organization: experienceFields.organization.optional(),
    title: experienceFields.title.optional(),
    location: experienceFields.location.optional(),
    startYear: experienceFields.startYear.optional(),
    startMonth: experienceFields.startMonth.optional(),
    endYear: experienceFields.endYear.optional(),
    endMonth: experienceFields.endMonth.optional(),
    isCurrent: experienceFields.isCurrent.optional(),
    description: experienceFields.description.optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined))

/* ------------------------------------------------------------------------ */
/* Achievements                                                              */
/* ------------------------------------------------------------------------ */

const achievementFields = {
  kind: z.enum(ACHIEVEMENT_KINDS),
  title: line(PROFILE_TEXT_LIMITS.name),
  issuer: optionalLine(PROFILE_TEXT_LIMITS.name),
  issuedYear: year.nullable(),
  issuedMonth: month.nullable(),
  description: optionalParagraph(PROFILE_TEXT_LIMITS.achievementDescription),
}

export const achievementCreateSchema = z.strictObject({
  ...achievementFields,
  issuer: achievementFields.issuer.default(null),
  issuedYear: achievementFields.issuedYear.default(null),
  issuedMonth: achievementFields.issuedMonth.default(null),
  description: achievementFields.description.default(null),
})

export const achievementPatchSchema = z
  .strictObject({
    kind: achievementFields.kind.optional(),
    title: achievementFields.title.optional(),
    issuer: achievementFields.issuer.optional(),
    issuedYear: achievementFields.issuedYear.optional(),
    issuedMonth: achievementFields.issuedMonth.optional(),
    description: achievementFields.description.optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined))

/* ------------------------------------------------------------------------ */
/* Skills                                                                    */
/* ------------------------------------------------------------------------ */

/**
 * The list is bounded here only loosely (the JSON body limit is the hard
 * bound); the approved ceiling of 50 is applied by the service as a 409 so
 * that every ceiling answers the same way. Keys are derived by the service.
 */
export const skillsReplaceSchema = z.strictObject({
  skills: z.array(
    z.strictObject({
      skill: line(PROFILE_TEXT_LIMITS.skill),
      level: z.enum(SKILL_LEVELS).nullable().default(null),
    }),
  ),
})

export type ProfilePatchBody = z.infer<typeof profilePatchSchema>
export type EducationCreateBody = z.infer<typeof educationCreateSchema>
export type EducationPatchBody = z.infer<typeof educationPatchSchema>
export type ExperienceCreateBody = z.infer<typeof experienceCreateSchema>
export type ExperiencePatchBody = z.infer<typeof experiencePatchSchema>
export type AchievementCreateBody = z.infer<typeof achievementCreateSchema>
export type AchievementPatchBody = z.infer<typeof achievementPatchSchema>
export type SkillsReplaceBody = z.infer<typeof skillsReplaceSchema>

// The parsed bodies are structurally the canonical inputs; these aliases keep that fact checked.
const _profilePatch: ProfilePatch = {} as ProfilePatchBody
const _educationInput: EducationInput = {} as EducationCreateBody
const _educationPatch: EducationPatch = {} as EducationPatchBody
const _experienceInput: ExperienceInput = {} as ExperienceCreateBody
const _experiencePatch: ExperiencePatch = {} as ExperiencePatchBody
const _achievementInput: AchievementInput = {} as AchievementCreateBody
const _achievementPatch: AchievementPatch = {} as AchievementPatchBody
void [_profilePatch, _educationInput, _educationPatch, _experienceInput, _experiencePatch, _achievementInput, _achievementPatch]

/* ------------------------------------------------------------------------ */
/* Messages                                                                  */
/* ------------------------------------------------------------------------ */

const text = (limit: number) => `must be 1 to ${limit} characters without control characters`
const paragraph = (limit: number) => `must be 1 to ${limit} characters; line breaks are allowed, other control characters are not`
const yearRule = `must be a whole year from ${PROFILE_YEAR_RANGE.min} to ${PROFILE_YEAR_RANGE.max}`
const monthRule = 'must be a whole month from 1 to 12'

/** Fixed wording per field (full path or last segment); no rule text ever includes the submitted value. */
export const PROFILE_FIELD_RULES: Readonly<Record<string, string>> = {
  body: 'must contain at least one field to change',
  displayName: `must be 1 to 120 characters without control characters`,
  headline: text(PROFILE_TEXT_LIMITS.headline),
  about: paragraph(PROFILE_TEXT_LIMITS.about),
  location: text(PROFILE_TEXT_LIMITS.location),
  visibility: `must be one of ${PROFILE_VISIBILITIES.join(', ')}`,
  institution: text(PROFILE_TEXT_LIMITS.name),
  qualification: text(PROFILE_TEXT_LIMITS.name),
  fieldOfStudy: text(PROFILE_TEXT_LIMITS.name),
  organization: text(PROFILE_TEXT_LIMITS.name),
  title: text(PROFILE_TEXT_LIMITS.name),
  issuer: text(PROFILE_TEXT_LIMITS.name),
  startYear: yearRule,
  endYear: yearRule,
  issuedYear: yearRule,
  startMonth: monthRule,
  endMonth: monthRule,
  issuedMonth: monthRule,
  isCurrent: 'must be true or false',
  description: paragraph(PROFILE_TEXT_LIMITS.experienceDescription),
  kind: `must be one of ${ACHIEVEMENT_KINDS.join(', ')}`,
  skills: `must be a list of at most ${PROFILE_RECORD_LIMITS.skills} skills`,
  skill: text(PROFILE_TEXT_LIMITS.skill),
  level: `must be empty or one of ${SKILL_LEVELS.join(', ')}`,
}

/** Rules the service applies to the normalised skill list, by the item's `skill` path. */
export const SKILL_LIST_RULES = {
  duplicate: 'duplicates another skill in the list',
  keyTooLong: `normalises to more than ${PROFILE_TEXT_LIMITS.skill} characters`,
  keyEmpty: 'normalises to an empty value',
} as const

export function parseProfileBody<S extends z.ZodType>(schema: S, body: unknown): z.infer<S> {
  return parseBody(schema, body, PROFILE_FIELD_RULES)
}
