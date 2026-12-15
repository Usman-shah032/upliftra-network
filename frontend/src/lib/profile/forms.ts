import { checkDisplayName } from '../auth/validation.ts'
import {
  ACHIEVEMENT_KINDS,
  PROFILE_TEXT_LIMITS,
  PROFILE_VISIBILITIES,
  SKILL_LEVELS,
  type AchievementInput,
  type AchievementKind,
  type AchievementPatch,
  type AchievementRecord,
  type EducationInput,
  type EducationPatch,
  type EducationRecord,
  type ExperienceInput,
  type ExperiencePatch,
  type ExperienceRecord,
  type ProfileHead,
  type ProfileHeadPatch,
  type ProfileVisibility,
  type SkillInput,
  type SkillLevel,
  type SkillRecord,
} from './types.ts'
import {
  checkAchievementDates,
  checkEducationDates,
  checkExperienceDates,
  checkMonth,
  checkOptionalText,
  checkRequiredText,
  checkYear,
  deriveSkillKey,
  findDuplicateSkills,
  type Today,
} from './validation.ts'

/**
 * Form models of the profile editor: every field is a string as typed, so
 * nothing the person entered is lost while it is invalid, and each form
 * has one `check` that turns it into the exact request body or into
 * field errors. Patches carry only what changed against the stored record,
 * with `null` for a cleared optional field, so the backend sees the same
 * minimal body a careful person would write by hand.
 */

export type FormErrors = Readonly<Record<string, string>>
export type FormResult<T> = { ok: true; value: T } | { ok: false; errors: FormErrors }

const EMPTY_MESSAGES = {
  institution: 'Enter the institution.',
  qualification: 'Enter the qualification.',
  organization: 'Enter the organisation.',
  title: 'Enter the title.',
} as const

/* ------------------------------------------------------------------------ */
/* Personal information and privacy (the profile head)                       */
/* ------------------------------------------------------------------------ */

export type HeadFormValues = {
  displayName: string
  headline: string
  about: string
  location: string
}

export function headFormFrom(head: ProfileHead): HeadFormValues {
  return { displayName: head.displayName, headline: head.headline ?? '', about: head.about ?? '', location: head.location ?? '' }
}

export type HeadFormResult = FormResult<{ displayName: string; headline: string | null; about: string | null; location: string | null }>

export function checkHeadForm(values: HeadFormValues): HeadFormResult {
  const errors: Record<string, string> = {}
  const displayName = checkDisplayName(values.displayName)
  const headline = checkOptionalText(values.headline, PROFILE_TEXT_LIMITS.headline)
  const about = checkOptionalText(values.about, PROFILE_TEXT_LIMITS.about, true)
  const location = checkOptionalText(values.location, PROFILE_TEXT_LIMITS.location)
  if (!displayName.ok) errors['displayName'] = displayName.message
  if (!headline.ok) errors['headline'] = headline.message
  if (!about.ok) errors['about'] = about.message
  if (!location.ok) errors['location'] = location.message
  if (!displayName.ok || !headline.ok || !about.ok || !location.ok) return { ok: false, errors }
  return { ok: true, value: { displayName: displayName.value, headline: headline.value, about: about.value, location: location.value } }
}

/** The fields that differ from the stored head, or `null` when nothing changed. */
export function headPatchFrom(head: ProfileHead, value: Extract<HeadFormResult, { ok: true }>['value']): ProfileHeadPatch | null {
  const patch: ProfileHeadPatch = {}
  if (value.displayName !== head.displayName) patch.displayName = value.displayName
  if (value.headline !== head.headline) patch.headline = value.headline
  if (value.about !== head.about) patch.about = value.about
  if (value.location !== head.location) patch.location = value.location
  return Object.keys(patch).length === 0 ? null : patch
}

/** Whether the typed values would change anything once normalised. */
export function headFormDirty(head: ProfileHead, values: HeadFormValues): boolean {
  const check = checkHeadForm(values)
  if (!check.ok) return headFormFrom(head).displayName !== values.displayName || rawDiffers(head, values)
  return headPatchFrom(head, check.value) !== null
}

function rawDiffers(head: ProfileHead, values: HeadFormValues): boolean {
  const original = headFormFrom(head)
  return original.headline !== values.headline || original.about !== values.about || original.location !== values.location
}

export function isProfileVisibility(value: string): value is ProfileVisibility {
  return (PROFILE_VISIBILITIES as readonly string[]).includes(value)
}

/* ------------------------------------------------------------------------ */
/* Education                                                                 */
/* ------------------------------------------------------------------------ */

export type EducationFormValues = {
  institution: string
  qualification: string
  fieldOfStudy: string
  startYear: string
  endYear: string
  isCurrent: boolean
  description: string
}

export function emptyEducationForm(): EducationFormValues {
  return { institution: '', qualification: '', fieldOfStudy: '', startYear: '', endYear: '', isCurrent: false, description: '' }
}

export function educationFormFrom(record: EducationRecord): EducationFormValues {
  return {
    institution: record.institution,
    qualification: record.qualification,
    fieldOfStudy: record.fieldOfStudy ?? '',
    startYear: String(record.startYear),
    endYear: record.endYear === null ? '' : String(record.endYear),
    isCurrent: record.isCurrent,
    description: record.description ?? '',
  }
}

export function checkEducationForm(values: EducationFormValues, today: Today): FormResult<Required<EducationInput>> {
  const errors: Record<string, string> = {}
  const institution = checkRequiredText(values.institution, PROFILE_TEXT_LIMITS.name, EMPTY_MESSAGES.institution)
  const qualification = checkRequiredText(values.qualification, PROFILE_TEXT_LIMITS.name, EMPTY_MESSAGES.qualification)
  const fieldOfStudy = checkOptionalText(values.fieldOfStudy, PROFILE_TEXT_LIMITS.name)
  const startYear = checkYear(values.startYear, true)
  const endYear = values.isCurrent ? ({ ok: true, value: null } as const) : checkYear(values.endYear, false)
  const description = checkOptionalText(values.description, PROFILE_TEXT_LIMITS.educationDescription, true)
  if (!institution.ok) errors['institution'] = institution.message
  if (!qualification.ok) errors['qualification'] = qualification.message
  if (!fieldOfStudy.ok) errors['fieldOfStudy'] = fieldOfStudy.message
  if (!startYear.ok) errors['startYear'] = startYear.message
  if (!endYear.ok) errors['endYear'] = endYear.message
  if (!description.ok) errors['description'] = description.message
  if (!institution.ok || !qualification.ok || !fieldOfStudy.ok || !startYear.ok || !endYear.ok || !description.ok) return { ok: false, errors }
  const record = { startYear: startYear.value as number, endYear: endYear.value, isCurrent: values.isCurrent }
  const dateErrors = checkEducationDates(record, today)
  if (Object.keys(dateErrors).length > 0) return { ok: false, errors: dateErrors }
  return {
    ok: true,
    value: {
      institution: institution.value,
      qualification: qualification.value,
      fieldOfStudy: fieldOfStudy.value,
      startYear: record.startYear,
      endYear: record.endYear,
      isCurrent: record.isCurrent,
      description: description.value,
    },
  }
}

export function educationPatchFrom(record: EducationRecord, value: Required<EducationInput>): EducationPatch | null {
  const patch: EducationPatch = {}
  if (value.institution !== record.institution) patch.institution = value.institution
  if (value.qualification !== record.qualification) patch.qualification = value.qualification
  if (value.fieldOfStudy !== record.fieldOfStudy) patch.fieldOfStudy = value.fieldOfStudy
  if (value.startYear !== record.startYear) patch.startYear = value.startYear
  if (value.endYear !== record.endYear) patch.endYear = value.endYear
  if (value.isCurrent !== record.isCurrent) patch.isCurrent = value.isCurrent
  if (value.description !== record.description) patch.description = value.description
  return Object.keys(patch).length === 0 ? null : patch
}

/* ------------------------------------------------------------------------ */
/* Experience                                                                */
/* ------------------------------------------------------------------------ */

export type ExperienceFormValues = {
  organization: string
  title: string
  location: string
  startYear: string
  startMonth: string
  endYear: string
  endMonth: string
  isCurrent: boolean
  description: string
}

export function emptyExperienceForm(): ExperienceFormValues {
  return { organization: '', title: '', location: '', startYear: '', startMonth: '', endYear: '', endMonth: '', isCurrent: false, description: '' }
}

export function experienceFormFrom(record: ExperienceRecord): ExperienceFormValues {
  return {
    organization: record.organization,
    title: record.title,
    location: record.location ?? '',
    startYear: String(record.startYear),
    startMonth: String(record.startMonth),
    endYear: record.endYear === null ? '' : String(record.endYear),
    endMonth: record.endMonth === null ? '' : String(record.endMonth),
    isCurrent: record.isCurrent,
    description: record.description ?? '',
  }
}

export function checkExperienceForm(values: ExperienceFormValues, today: Today): FormResult<Required<ExperienceInput>> {
  const errors: Record<string, string> = {}
  const organization = checkRequiredText(values.organization, PROFILE_TEXT_LIMITS.name, EMPTY_MESSAGES.organization)
  const title = checkRequiredText(values.title, PROFILE_TEXT_LIMITS.name, EMPTY_MESSAGES.title)
  const location = checkOptionalText(values.location, PROFILE_TEXT_LIMITS.location)
  const startYear = checkYear(values.startYear, true)
  const startMonth = checkMonth(values.startMonth, true)
  const endYear = values.isCurrent ? ({ ok: true, value: null } as const) : checkYear(values.endYear, false)
  const endMonth = values.isCurrent ? ({ ok: true, value: null } as const) : checkMonth(values.endMonth, false)
  const description = checkOptionalText(values.description, PROFILE_TEXT_LIMITS.experienceDescription, true)
  if (!organization.ok) errors['organization'] = organization.message
  if (!title.ok) errors['title'] = title.message
  if (!location.ok) errors['location'] = location.message
  if (!startYear.ok) errors['startYear'] = startYear.message
  if (!startMonth.ok) errors['startMonth'] = startMonth.message
  if (!endYear.ok) errors['endYear'] = endYear.message
  if (!endMonth.ok) errors['endMonth'] = endMonth.message
  if (!description.ok) errors['description'] = description.message
  if (Object.keys(errors).length > 0) return { ok: false, errors }
  const record = {
    startYear: (startYear as { value: number }).value,
    startMonth: (startMonth as { value: number }).value,
    endYear: (endYear as { value: number | null }).value,
    endMonth: (endMonth as { value: number | null }).value,
    isCurrent: values.isCurrent,
  }
  const dateErrors = checkExperienceDates(record, today)
  if (Object.keys(dateErrors).length > 0) return { ok: false, errors: dateErrors }
  return {
    ok: true,
    value: {
      organization: (organization as { value: string }).value,
      title: (title as { value: string }).value,
      location: (location as { value: string | null }).value,
      ...record,
      description: (description as { value: string | null }).value,
    },
  }
}

export function experiencePatchFrom(record: ExperienceRecord, value: Required<ExperienceInput>): ExperiencePatch | null {
  const patch: ExperiencePatch = {}
  if (value.organization !== record.organization) patch.organization = value.organization
  if (value.title !== record.title) patch.title = value.title
  if (value.location !== record.location) patch.location = value.location
  if (value.startYear !== record.startYear) patch.startYear = value.startYear
  if (value.startMonth !== record.startMonth) patch.startMonth = value.startMonth
  if (value.endYear !== record.endYear) patch.endYear = value.endYear
  if (value.endMonth !== record.endMonth) patch.endMonth = value.endMonth
  if (value.isCurrent !== record.isCurrent) patch.isCurrent = value.isCurrent
  if (value.description !== record.description) patch.description = value.description
  return Object.keys(patch).length === 0 ? null : patch
}

/* ------------------------------------------------------------------------ */
/* Achievements                                                              */
/* ------------------------------------------------------------------------ */

export type AchievementFormValues = {
  kind: string
  title: string
  issuer: string
  issuedYear: string
  issuedMonth: string
  description: string
}

export function emptyAchievementForm(kind: AchievementKind = 'certification'): AchievementFormValues {
  return { kind, title: '', issuer: '', issuedYear: '', issuedMonth: '', description: '' }
}

export function achievementFormFrom(record: AchievementRecord): AchievementFormValues {
  return {
    kind: record.kind,
    title: record.title,
    issuer: record.issuer ?? '',
    issuedYear: record.issuedYear === null ? '' : String(record.issuedYear),
    issuedMonth: record.issuedMonth === null ? '' : String(record.issuedMonth),
    description: record.description ?? '',
  }
}

export function isAchievementKind(value: string): value is AchievementKind {
  return (ACHIEVEMENT_KINDS as readonly string[]).includes(value)
}

export function checkAchievementForm(values: AchievementFormValues, today: Today): FormResult<Required<AchievementInput>> {
  const errors: Record<string, string> = {}
  const title = checkRequiredText(values.title, PROFILE_TEXT_LIMITS.name, EMPTY_MESSAGES.title)
  const issuer = checkOptionalText(values.issuer, PROFILE_TEXT_LIMITS.name)
  const issuedYear = checkYear(values.issuedYear, false)
  const issuedMonth = checkMonth(values.issuedMonth, false)
  const description = checkOptionalText(values.description, PROFILE_TEXT_LIMITS.achievementDescription, true)
  if (!isAchievementKind(values.kind)) errors['kind'] = 'Choose the kind of achievement.'
  if (!title.ok) errors['title'] = title.message
  if (!issuer.ok) errors['issuer'] = issuer.message
  if (!issuedYear.ok) errors['issuedYear'] = issuedYear.message
  if (!issuedMonth.ok) errors['issuedMonth'] = issuedMonth.message
  if (!description.ok) errors['description'] = description.message
  if (Object.keys(errors).length > 0) return { ok: false, errors }
  const dates = { issuedYear: (issuedYear as { value: number | null }).value, issuedMonth: (issuedMonth as { value: number | null }).value }
  const dateErrors = checkAchievementDates(dates, today)
  if (Object.keys(dateErrors).length > 0) return { ok: false, errors: dateErrors }
  return {
    ok: true,
    value: {
      kind: values.kind as AchievementKind,
      title: (title as { value: string }).value,
      issuer: (issuer as { value: string | null }).value,
      ...dates,
      description: (description as { value: string | null }).value,
    },
  }
}

export function achievementPatchFrom(record: AchievementRecord, value: Required<AchievementInput>): AchievementPatch | null {
  const patch: AchievementPatch = {}
  if (value.kind !== record.kind) patch.kind = value.kind
  if (value.title !== record.title) patch.title = value.title
  if (value.issuer !== record.issuer) patch.issuer = value.issuer
  if (value.issuedYear !== record.issuedYear) patch.issuedYear = value.issuedYear
  if (value.issuedMonth !== record.issuedMonth) patch.issuedMonth = value.issuedMonth
  if (value.description !== record.description) patch.description = value.description
  return Object.keys(patch).length === 0 ? null : patch
}

/* ------------------------------------------------------------------------ */
/* Skills                                                                    */
/* ------------------------------------------------------------------------ */

/** The editable list: labels and levels only; positions and keys are the backend's. */
export type SkillDraft = { skill: string; level: SkillLevel | null }

export function skillDraftFrom(skills: readonly SkillRecord[]): SkillDraft[] {
  return skills.map((entry) => ({ skill: entry.skill, level: entry.level }))
}

export function isSkillLevel(value: string): value is SkillLevel {
  return (SKILL_LEVELS as readonly string[]).includes(value)
}

/** Whether the draft differs from what is stored, in labels, levels or order. */
export function skillsDirty(stored: readonly SkillRecord[], draft: readonly SkillDraft[]): boolean {
  if (stored.length !== draft.length) return true
  return stored.some((entry, index) => entry.skill !== draft[index]!.skill || entry.level !== draft[index]!.level)
}

/** The request body for `PUT /me/skills`, or field errors keyed `skills.<i>.skill` like the backend's. */
export function checkSkillDraft(draft: readonly SkillDraft[]): FormResult<SkillInput[]> {
  const errors: Record<string, string> = {}
  const labels = draft.map((entry) => entry.skill)
  for (const index of findDuplicateSkills(labels)) errors[`skills.${index}.skill`] = 'This duplicates another skill in the list.'
  draft.forEach((entry, index) => {
    if (deriveSkillKey(entry.skill).length === 0) errors[`skills.${index}.skill`] = 'Enter a skill.'
  })
  if (Object.keys(errors).length > 0) return { ok: false, errors }
  return { ok: true, value: draft.map((entry) => ({ skill: entry.skill, level: entry.level })) }
}
