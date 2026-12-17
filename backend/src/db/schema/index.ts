/**
 * Typed mirror of the account, profile, profile-picture and legal-acceptance schema. The SQL migrations are authoritative;
 * these modules exist so that application code and the offline tests see the
 * same names, types, nullability, defaults, constraints and indexes.
 */
export { accountEvents } from './accountEvents.js'
export { accountPasswords } from './accountPasswords.js'
export { accountRoles } from './accountRoles.js'
export { accountTokens } from './accountTokens.js'
export { accounts } from './accounts.js'
export { adminRoles } from './adminRoles.js'
export { legalAcceptances } from './legalAcceptances.js'
export { upliftra } from './namespace.js'
export { profileAchievements } from './profileAchievements.js'
export { profileEducation } from './profileEducation.js'
export { profileExperience } from './profileExperience.js'
export { profilePictures } from './profilePictures.js'
export { profileSkills } from './profileSkills.js'
export { profiles } from './profiles.js'
export { registrationIntents } from './registrationIntents.js'
export { schemaMigrations } from './schemaMigrations.js'
export { sessions } from './sessions.js'

import { accountEvents } from './accountEvents.js'
import { accountPasswords } from './accountPasswords.js'
import { accountRoles } from './accountRoles.js'
import { accountTokens } from './accountTokens.js'
import { accounts } from './accounts.js'
import { adminRoles } from './adminRoles.js'
import { legalAcceptances } from './legalAcceptances.js'
import { profileAchievements } from './profileAchievements.js'
import { profileEducation } from './profileEducation.js'
import { profileExperience } from './profileExperience.js'
import { profilePictures } from './profilePictures.js'
import { profileSkills } from './profileSkills.js'
import { profiles } from './profiles.js'
import { registrationIntents } from './registrationIntents.js'
import { schemaMigrations } from './schemaMigrations.js'
import { sessions } from './sessions.js'

/** Table map handed to `drizzle({ client, schema })`; contains tables only. */
export const schema = {
  schemaMigrations,
  accounts,
  accountPasswords,
  accountRoles,
  adminRoles,
  sessions,
  accountTokens,
  accountEvents,
  registrationIntents,
  profiles,
  profileEducation,
  profileExperience,
  profileSkills,
  profileAchievements,
  profilePictures,
  legalAcceptances,
} as const

export type Schema = typeof schema
