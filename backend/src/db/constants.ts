/**
 * Shared vocabularies, limits and privilege declarations for the account
 * schema (Phase 7B3-B), the profile schema (Phase 7G step B), the
 * profile-picture metadata table (Phase 7G.2, migration 0009, applied) and
 * the legal-acceptance history (Phase 8A.2 step A, migration 0010, applied and
 * owner-verified on 17 December 2026).
 *
 * The SQL migrations under `backend/db/migrations/` are the authoritative
 * database definitions; the Drizzle modules under `src/db/schema/` are their
 * typed mirror, and the offline tests check that the three stay consistent.
 * Nothing in this module runs SQL or opens a connection.
 */

export const DATABASE_SCHEMA = 'upliftra'

export const ACCOUNT_CATEGORIES = ['student', 'professional', 'mentor', 'recruiter'] as const
export type AccountCategory = (typeof ACCOUNT_CATEGORIES)[number]

export const ACCOUNT_STATUSES = ['active', 'suspended', 'deactivated'] as const
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number]

/** Roles a member may request at registration; capabilities exist only once `approved`. */
export const ACCOUNT_ROLE_NAMES = ['mentor', 'recruiter'] as const
export type AccountRoleName = (typeof ACCOUNT_ROLE_NAMES)[number]

export const ACCOUNT_ROLE_STATUSES = ['pending', 'approved', 'suspended', 'revoked'] as const
export type AccountRoleStatus = (typeof ACCOUNT_ROLE_STATUSES)[number]

/** Administrative roles; rows are written only by owner-executed migrator SQL. */
export const ADMIN_ROLE_NAMES = ['admin', 'moderator'] as const
export type AdminRoleName = (typeof ADMIN_ROLE_NAMES)[number]

/**
 * Account-bound token purposes. Registration is email-first: proof of mailbox
 * ownership lives in `registration_intents` before any account exists, so no
 * `email_verification` purpose is issued and no unverified account can exist.
 */
export const TOKEN_PURPOSES = ['password_reset'] as const
export type TokenPurpose = (typeof TOKEN_PURPOSES)[number]

export const SESSION_REVOKED_REASONS = [
  'logout',
  'logout_all',
  'password_change',
  'password_reset',
  'suspension',
  'deactivation',
  'admin',
] as const
export type SessionRevokedReason = (typeof SESSION_REVOKED_REASONS)[number]

export const ACCOUNT_EVENT_TYPES = [
  'registered',
  'registration_duplicate',
  'registration_started',
  'registration_resent',
  'registration_rejected',
  'login_succeeded',
  'login_failed',
  'logout',
  'logout_all',
  'password_reset_requested',
  'password_reset_completed',
  'password_changed',
  'role_requested',
  'role_approved',
  'role_suspended',
  'role_revoked',
  'admin_role_granted',
  'admin_role_revoked',
  'account_suspended',
  'account_reinstated',
  'account_deactivated',
  'account_reactivated',
  'deletion_requested',
  'deletion_cancelled',
  'account_deleted',
] as const
export type AccountEventType = (typeof ACCOUNT_EVENT_TYPES)[number]

/* ------------------------------------------------------------------------ */
/* Storage limits enforced by CHECK constraints (application validation is   */
/* stricter and lives in later phases)                                       */
/* ------------------------------------------------------------------------ */

export const EMAIL_LIMITS = { minLength: 6, maxLength: 254 } as const
export const DISPLAY_NAME_LIMITS = { minLength: 1, maxLength: 120 } as const
export const LEGAL_VERSION_LIMITS = { minLength: 1, maxLength: 64 } as const
export const USER_AGENT_MAX_LENGTH = 200
export const PASSWORD_HASH_MAX_LENGTH = 512
/** SHA-256 digest length; the raw token (32 random bytes) is never stored. */
export const TOKEN_HASH_BYTES = 32

const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS

/** Approved candidate session policy. Idle expiry is derived from `last_seen_at`; absolute expiry is stored. */
export const SESSION_LIFETIMES = {
  normal: { idleMs: 2 * HOUR_MS, absoluteMs: 24 * HOUR_MS },
  remembered: { idleMs: 7 * DAY_MS, absoluteMs: 30 * DAY_MS },
  lastSeenTouchIntervalMs: 5 * 60 * 1000,
} as const

/** Approved candidate token lifetimes; the SQL CHECK constraints enforce these as ceilings. */
export const TOKEN_LIFETIMES = {
  password_reset: 30 * 60 * 1000,
} as const

/**
 * Email-first registration policy (approved 2026-12-08). The CHECK ceiling on
 * `registration_intents` is 2 hours; the candidate lifetime is 60 minutes. A
 * resend replaces the token in place after the cooldown and within the issue
 * budget; abandoned intents are purged by an owner-approved job after
 * `purgeAfterExpiryMs`.
 */
export const REGISTRATION_INTENT_POLICY = {
  lifetimeMs: 60 * 60 * 1000,
  lifetimeCeilingMs: 2 * HOUR_MS,
  resendCooldownMs: 60 * 1000,
  maxIssues: 5,
  purgeAfterExpiryMs: DAY_MS,
} as const

/* ------------------------------------------------------------------------ */
/* Profiles (Phase 7G step B; migration 0008, applied 14 December 2026)      */
/* ------------------------------------------------------------------------ */

/** Stored metadata only: no read path discloses a profile to another member in Phase 7G. */
export const PROFILE_VISIBILITIES = ['private', 'members'] as const
export type ProfileVisibility = (typeof PROFILE_VISIBILITIES)[number]
export const DEFAULT_PROFILE_VISIBILITY: ProfileVisibility = 'private'

export const SKILL_LEVELS = ['beginner', 'intermediate', 'advanced', 'expert'] as const
export type SkillLevel = (typeof SKILL_LEVELS)[number]

export const ACHIEVEMENT_KINDS = ['qualification', 'certification', 'award', 'publication', 'other'] as const
export type AchievementKind = (typeof ACHIEVEMENT_KINDS)[number]

/**
 * Per-account record ceilings (approved 14 December 2026). Each is a database
 * fact, not only an application rule: the child table's `position` column is
 * bounded to `0..limit-1` by CHECK and unique per account by a unique index,
 * so a row beyond the ceiling is unrepresentable however requests interleave.
 * The service additionally serialises every profile write under the account
 * row lock and answers a friendly conflict before the constraint would fire.
 */
export const PROFILE_RECORD_LIMITS = {
  skills: 50,
  education: 20,
  experience: 30,
  achievements: 30,
} as const

/** Character limits enforced by CHECK (`char_length`, after trimming). */
export const PROFILE_TEXT_LIMITS = {
  headline: 120,
  about: 2000,
  location: 120,
  /** institution, qualification, field of study, organization, title, issuer */
  name: 160,
  skill: 60,
  educationDescription: 1000,
  experienceDescription: 2000,
  achievementDescription: 1000,
} as const

/** Inclusive year range accepted for education, experience and achievement dates. */
export const PROFILE_YEAR_RANGE = { min: 1900, max: 2100 } as const

/* ------------------------------------------------------------------------ */
/* Profile pictures (Phase 7G.2; migration 0009, applied and owner-verified) */
/* ------------------------------------------------------------------------ */

/**
 * Upload and storage limits for the member's profile picture (approved
 * 15 December 2026). The upload is decoded once, re-encoded as a 256 x 256
 * JPEG and only that derivative is stored, in a private bucket, under
 * `<account id>/<version>.jpg`. Dimension, pixel and byte limits are
 * checked before decoding; they reduce but do not absolutely bound the
 * decoder's memory, which is why decoding is also admission-controlled.
 */
export const PROFILE_PICTURE_LIMITS = {
  /** Largest accepted upload body (bytes). */
  maxUploadBytes: 5 * 1024 * 1024,
  /** Shortest accepted side of the source image (pixels). */
  minSide: 64,
  /** Longest accepted side of the source image (pixels). */
  maxSide: 6000,
  /** Largest accepted source area (pixels); also the decoder's hard limit. */
  maxPixels: 25_000_000,
  /** Side of the stored square derivative (pixels). */
  outputSide: 256,
  /** Largest stored object (bytes); also the bucket's configured file-size limit. */
  maxStoredBytes: 512 * 1024,
  /** Source formats accepted on upload, by declared type and by magic bytes. */
  acceptedContentTypes: ['image/jpeg', 'image/png', 'image/webp'],
  /** The only stored type. */
  storedContentType: 'image/jpeg',
} as const

/** `version` of a stored picture: 16 random bytes as 32 lowercase hex characters, immutable per object. */
export const PROFILE_PICTURE_VERSION_PATTERN = /^[0-9a-f]{32}$/

/* ------------------------------------------------------------------------ */
/* Legal acceptances (Phase 8A.2; migration 0010, authored, applied and owner-verified 17 December 2026) */
/* ------------------------------------------------------------------------ */

/**
 * Documents and declarations whose acceptance is recorded in
 * `legal_acceptances`, one row per account, document and version. The
 * adult eligibility declaration (18 or older, owner decision of
 * 17 December 2026) is versioned like a document so that a change of the
 * threshold or wording is a new version, never a silent reinterpretation.
 */
export const LEGAL_DOCUMENTS = ['terms', 'privacy', 'adult_eligibility'] as const
export type LegalDocument = (typeof LEGAL_DOCUMENTS)[number]

/**
 * How a history row came to exist. `legacy` rows are the pre-0010 evidence
 * copied verbatim from `accounts` by the migration itself; they exist for
 * `terms` and `privacy` only (CHECK) and must be retrospective, which the
 * runtime role cannot produce because it may not insert either timestamp.
 */
export const LEGAL_ACCEPTANCE_ORIGINS = ['registration', 'reacceptance', 'legacy'] as const
export type LegalAcceptanceOrigin = (typeof LEGAL_ACCEPTANCE_ORIGINS)[number]

/** Shape of a document or declaration version identifier (CHECK on `accounts` and `legal_acceptances`, and the env validation). */
export const LEGAL_VERSION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/

/**
 * The minimum age the adult eligibility declaration asserts (owner decision,
 * 17 December 2026). It is published with the requirements so the client
 * shows the figure the declaration's version stands for; a change of the
 * threshold is a new declaration version, never a silent edit here.
 */
export const ADULT_ELIGIBILITY_MINIMUM_AGE = 18

/* ------------------------------------------------------------------------ */
/* Migrations                                                                */
/* ------------------------------------------------------------------------ */

/** Transaction-scoped advisory lock key taken by every migration (`pg_try_advisory_xact_lock`). */
export const MIGRATION_LOCK_KEY = 714300001

/**
 * Approved (database, migrator, runtime) PostgreSQL role mapping, embedded
 * verbatim in every migration's precondition block. The Supabase pooler login
 * `upliftra_app.<project ref>` is a login name, not a PostgreSQL role name;
 * `current_user` inside the session is the bare role.
 */
export const MIGRATION_ENVIRONMENTS = [
  { label: 'local-test', database: 'upliftra_test', migratorRole: 'upliftra_test_migrator', runtimeRole: 'upliftra_test_user' },
  { label: 'cloud', database: 'postgres', migratorRole: 'upliftra_migrator', runtimeRole: 'upliftra_app' },
] as const

export const MIGRATION_FILES = [
  { version: '0001', name: 'schema_migrations' },
  { version: '0002', name: 'accounts' },
  { version: '0003', name: 'roles' },
  { version: '0004', name: 'sessions' },
  { version: '0005', name: 'account_tokens' },
  { version: '0006', name: 'account_events' },
  { version: '0007', name: 'registration_intents' },
  { version: '0008', name: 'profiles' },
  { version: '0009', name: 'profile_pictures' },
  { version: '0010', name: 'legal_acceptances' },
] as const

/* ------------------------------------------------------------------------ */
/* Runtime privilege matrix (least privilege)                                */
/* ------------------------------------------------------------------------ */

export interface RuntimeTableGrant {
  readonly select: boolean
  /** `'all'` for table-level INSERT, a column list for column-level INSERT, `false` for none. */
  readonly insert: 'all' | readonly string[] | false
  /** Column list for column-level UPDATE, `false` for none. Table-level UPDATE is never granted. */
  readonly update: readonly string[] | false
  readonly delete: boolean
}

export const ACCOUNT_TABLE_NAMES = [
  'schema_migrations',
  'accounts',
  'account_passwords',
  'account_roles',
  'admin_roles',
  'sessions',
  'account_tokens',
  'account_events',
  'registration_intents',
  'profiles',
  'profile_education',
  'profile_experience',
  'profile_skills',
  'profile_achievements',
  'profile_pictures',
  'legal_acceptances',
] as const
export type AccountTableName = (typeof ACCOUNT_TABLE_NAMES)[number]

/**
 * Exactly what each migration grants to the runtime role, and therefore what
 * the owner-run verification expects. SQL privileges cannot restrict rows to
 * business conditions: which rows may be updated or deleted, by whom and
 * when, remains application authorization.
 */
export const RUNTIME_TABLE_GRANTS: Readonly<Record<AccountTableName, RuntimeTableGrant>> = {
  schema_migrations: { select: false, insert: false, update: false, delete: false },
  accounts: {
    select: true,
    insert: 'all',
    /** The four legal columns were added by 0010 for the re-acceptance transaction; everything else dates from 0002. */
    update: ['display_name', 'status', 'status_changed_at', 'deletion_requested_at', 'updated_at', 'terms_version', 'terms_accepted_at', 'privacy_version', 'privacy_acknowledged_at'],
    delete: false,
  },
  account_passwords: { select: true, insert: 'all', update: ['password_hash', 'updated_at'], delete: false },
  account_roles: { select: true, insert: ['account_id', 'role'], update: false, delete: false },
  admin_roles: { select: true, insert: false, update: false, delete: false },
  sessions: { select: true, insert: 'all', update: ['last_seen_at', 'revoked_at', 'revoked_reason'], delete: true },
  account_tokens: { select: true, insert: 'all', update: ['consumed_at', 'superseded_at'], delete: true },
  account_events: { select: false, insert: 'all', update: false, delete: false },
  registration_intents: { select: true, insert: 'all', update: ['token_hash', 'issued_at', 'expires_at', 'issue_count'], delete: true },
  profiles: { select: true, insert: 'all', update: ['headline', 'about', 'location', 'visibility', 'updated_at'], delete: false },
  profile_education: {
    select: true,
    insert: 'all',
    update: ['position', 'institution', 'qualification', 'field_of_study', 'start_year', 'end_year', 'is_current', 'description', 'updated_at'],
    delete: true,
  },
  profile_experience: {
    select: true,
    insert: 'all',
    update: ['position', 'organization', 'title', 'location', 'start_year', 'start_month', 'end_year', 'end_month', 'is_current', 'description', 'updated_at'],
    delete: true,
  },
  profile_skills: { select: true, insert: 'all', update: false, delete: true },
  profile_achievements: {
    select: true,
    insert: 'all',
    update: ['position', 'kind', 'title', 'issuer', 'issued_year', 'issued_month', 'description', 'updated_at'],
    delete: true,
  },
  profile_pictures: { select: true, insert: 'all', update: ['version', 'object_key', 'byte_size', 'width', 'height', 'updated_at'], delete: true },
  /** Append only: the timestamps are never insertable, so every row the runtime role writes carries the server's clock. */
  legal_acceptances: { select: true, insert: ['account_id', 'document', 'version', 'origin'], update: false, delete: false },
}

/** Privileges never granted to the runtime role on any table. */
export const FORBIDDEN_RUNTIME_TABLE_PRIVILEGES = ['TRUNCATE', 'TRIGGER', 'REFERENCES'] as const

/** Indexes considered and deliberately deferred until the feature that needs them exists. */
export const DEFERRED_INDEXES = [
  { table: 'account_tokens', columns: ['expires_at'], reason: 'token purge job not yet approved; table stays small' },
  { table: 'account_events', columns: ['occurred_at'], reason: 'retention pruning not yet approved' },
  { table: 'account_roles', columns: ['role', 'requested_at'], partial: "status = 'pending'", reason: 'review queue feature not yet approved' },
  { table: 'registration_intents', columns: ['expires_at'], reason: 'purge job not yet approved; at most one row per address' },
] as const

/* ------------------------------------------------------------------------ */
/* Named constraints and indexes, shared with the safe error classifier      */
/* ------------------------------------------------------------------------ */

export type ConstraintKind = 'primary_key' | 'unique' | 'foreign_key' | 'check'

export interface KnownConstraint {
  readonly table: AccountTableName
  readonly kind: ConstraintKind
}

/**
 * Every named constraint created by the migrations. The error classifier
 * reports a constraint name only when it appears here, so an unexpected or
 * attacker-influenced name can never reach a log line.
 */
export const KNOWN_CONSTRAINTS = {
  schema_migrations_pkey: { table: 'schema_migrations', kind: 'primary_key' },
  schema_migrations_version_check: { table: 'schema_migrations', kind: 'check' },
  schema_migrations_name_check: { table: 'schema_migrations', kind: 'check' },
  schema_migrations_checksum_check: { table: 'schema_migrations', kind: 'check' },

  accounts_pkey: { table: 'accounts', kind: 'primary_key' },
  accounts_email_key: { table: 'accounts', kind: 'unique' },
  accounts_email_lowercase_check: { table: 'accounts', kind: 'check' },
  accounts_email_ascii_check: { table: 'accounts', kind: 'check' },
  accounts_email_length_check: { table: 'accounts', kind: 'check' },
  accounts_email_shape_check: { table: 'accounts', kind: 'check' },
  accounts_display_name_length_check: { table: 'accounts', kind: 'check' },
  accounts_display_name_trimmed_check: { table: 'accounts', kind: 'check' },
  accounts_category_check: { table: 'accounts', kind: 'check' },
  accounts_status_check: { table: 'accounts', kind: 'check' },
  accounts_status_changed_at_check: { table: 'accounts', kind: 'check' },
  accounts_email_verified_at_check: { table: 'accounts', kind: 'check' },
  accounts_terms_version_check: { table: 'accounts', kind: 'check' },
  accounts_privacy_version_check: { table: 'accounts', kind: 'check' },
  accounts_deletion_request_check: { table: 'accounts', kind: 'check' },
  accounts_updated_at_check: { table: 'accounts', kind: 'check' },

  account_passwords_pkey: { table: 'account_passwords', kind: 'primary_key' },
  account_passwords_account_id_fkey: { table: 'account_passwords', kind: 'foreign_key' },
  account_passwords_hash_format_check: { table: 'account_passwords', kind: 'check' },

  account_roles_pkey: { table: 'account_roles', kind: 'primary_key' },
  account_roles_account_id_fkey: { table: 'account_roles', kind: 'foreign_key' },
  account_roles_decided_by_fkey: { table: 'account_roles', kind: 'foreign_key' },
  account_roles_role_check: { table: 'account_roles', kind: 'check' },
  account_roles_status_check: { table: 'account_roles', kind: 'check' },
  account_roles_decision_consistency_check: { table: 'account_roles', kind: 'check' },
  account_roles_decided_at_check: { table: 'account_roles', kind: 'check' },
  account_roles_decided_by_check: { table: 'account_roles', kind: 'check' },

  admin_roles_pkey: { table: 'admin_roles', kind: 'primary_key' },
  admin_roles_account_id_fkey: { table: 'admin_roles', kind: 'foreign_key' },
  admin_roles_role_check: { table: 'admin_roles', kind: 'check' },
  admin_roles_revoked_at_check: { table: 'admin_roles', kind: 'check' },

  sessions_pkey: { table: 'sessions', kind: 'primary_key' },
  sessions_account_id_fkey: { table: 'sessions', kind: 'foreign_key' },
  sessions_token_hash_key: { table: 'sessions', kind: 'unique' },
  sessions_token_hash_length_check: { table: 'sessions', kind: 'check' },
  sessions_expires_after_created_check: { table: 'sessions', kind: 'check' },
  sessions_absolute_lifetime_check: { table: 'sessions', kind: 'check' },
  sessions_last_seen_check: { table: 'sessions', kind: 'check' },
  sessions_revoked_at_check: { table: 'sessions', kind: 'check' },
  sessions_revocation_consistency_check: { table: 'sessions', kind: 'check' },
  sessions_revoked_reason_check: { table: 'sessions', kind: 'check' },
  sessions_user_agent_length_check: { table: 'sessions', kind: 'check' },

  account_tokens_pkey: { table: 'account_tokens', kind: 'primary_key' },
  account_tokens_account_id_fkey: { table: 'account_tokens', kind: 'foreign_key' },
  account_tokens_token_hash_key: { table: 'account_tokens', kind: 'unique' },
  account_tokens_one_live_per_purpose: { table: 'account_tokens', kind: 'unique' },
  account_tokens_token_hash_length_check: { table: 'account_tokens', kind: 'check' },
  account_tokens_purpose_check: { table: 'account_tokens', kind: 'check' },
  account_tokens_email_lowercase_check: { table: 'account_tokens', kind: 'check' },
  account_tokens_email_ascii_check: { table: 'account_tokens', kind: 'check' },
  account_tokens_email_length_check: { table: 'account_tokens', kind: 'check' },
  account_tokens_email_shape_check: { table: 'account_tokens', kind: 'check' },
  account_tokens_expires_after_created_check: { table: 'account_tokens', kind: 'check' },
  account_tokens_lifetime_check: { table: 'account_tokens', kind: 'check' },
  account_tokens_consumed_at_check: { table: 'account_tokens', kind: 'check' },
  account_tokens_consumed_before_expiry_check: { table: 'account_tokens', kind: 'check' },
  account_tokens_superseded_at_check: { table: 'account_tokens', kind: 'check' },
  account_tokens_single_outcome_check: { table: 'account_tokens', kind: 'check' },

  account_events_pkey: { table: 'account_events', kind: 'primary_key' },
  account_events_event_type_check: { table: 'account_events', kind: 'check' },

  registration_intents_pkey: { table: 'registration_intents', kind: 'primary_key' },
  registration_intents_email_key: { table: 'registration_intents', kind: 'unique' },
  registration_intents_token_hash_key: { table: 'registration_intents', kind: 'unique' },
  registration_intents_token_hash_length_check: { table: 'registration_intents', kind: 'check' },
  registration_intents_email_lowercase_check: { table: 'registration_intents', kind: 'check' },
  registration_intents_email_ascii_check: { table: 'registration_intents', kind: 'check' },
  registration_intents_email_length_check: { table: 'registration_intents', kind: 'check' },
  registration_intents_email_shape_check: { table: 'registration_intents', kind: 'check' },
  registration_intents_issued_at_check: { table: 'registration_intents', kind: 'check' },
  registration_intents_expires_after_issued_check: { table: 'registration_intents', kind: 'check' },
  registration_intents_lifetime_check: { table: 'registration_intents', kind: 'check' },
  registration_intents_issue_count_check: { table: 'registration_intents', kind: 'check' },

  profiles_pkey: { table: 'profiles', kind: 'primary_key' },
  profiles_account_id_fkey: { table: 'profiles', kind: 'foreign_key' },
  profiles_headline_check: { table: 'profiles', kind: 'check' },
  profiles_about_check: { table: 'profiles', kind: 'check' },
  profiles_location_check: { table: 'profiles', kind: 'check' },
  profiles_visibility_check: { table: 'profiles', kind: 'check' },
  profiles_updated_at_check: { table: 'profiles', kind: 'check' },

  profile_education_pkey: { table: 'profile_education', kind: 'primary_key' },
  profile_education_account_id_fkey: { table: 'profile_education', kind: 'foreign_key' },
  profile_education_position_key: { table: 'profile_education', kind: 'unique' },
  profile_education_institution_check: { table: 'profile_education', kind: 'check' },
  profile_education_qualification_check: { table: 'profile_education', kind: 'check' },
  profile_education_field_of_study_check: { table: 'profile_education', kind: 'check' },
  profile_education_start_year_check: { table: 'profile_education', kind: 'check' },
  profile_education_end_year_check: { table: 'profile_education', kind: 'check' },
  profile_education_current_check: { table: 'profile_education', kind: 'check' },
  profile_education_description_check: { table: 'profile_education', kind: 'check' },
  profile_education_position_check: { table: 'profile_education', kind: 'check' },
  profile_education_updated_at_check: { table: 'profile_education', kind: 'check' },

  profile_experience_pkey: { table: 'profile_experience', kind: 'primary_key' },
  profile_experience_account_id_fkey: { table: 'profile_experience', kind: 'foreign_key' },
  profile_experience_position_key: { table: 'profile_experience', kind: 'unique' },
  profile_experience_organization_check: { table: 'profile_experience', kind: 'check' },
  profile_experience_title_check: { table: 'profile_experience', kind: 'check' },
  profile_experience_location_check: { table: 'profile_experience', kind: 'check' },
  profile_experience_start_year_check: { table: 'profile_experience', kind: 'check' },
  profile_experience_start_month_check: { table: 'profile_experience', kind: 'check' },
  profile_experience_end_year_check: { table: 'profile_experience', kind: 'check' },
  profile_experience_end_month_check: { table: 'profile_experience', kind: 'check' },
  profile_experience_end_pair_check: { table: 'profile_experience', kind: 'check' },
  profile_experience_end_after_start_check: { table: 'profile_experience', kind: 'check' },
  profile_experience_current_check: { table: 'profile_experience', kind: 'check' },
  profile_experience_description_check: { table: 'profile_experience', kind: 'check' },
  profile_experience_position_check: { table: 'profile_experience', kind: 'check' },
  profile_experience_updated_at_check: { table: 'profile_experience', kind: 'check' },

  profile_skills_pkey: { table: 'profile_skills', kind: 'primary_key' },
  profile_skills_account_id_fkey: { table: 'profile_skills', kind: 'foreign_key' },
  profile_skills_position_key: { table: 'profile_skills', kind: 'unique' },
  profile_skills_skill_key_check: { table: 'profile_skills', kind: 'check' },
  profile_skills_skill_check: { table: 'profile_skills', kind: 'check' },
  profile_skills_level_check: { table: 'profile_skills', kind: 'check' },
  profile_skills_position_check: { table: 'profile_skills', kind: 'check' },

  profile_achievements_pkey: { table: 'profile_achievements', kind: 'primary_key' },
  profile_achievements_account_id_fkey: { table: 'profile_achievements', kind: 'foreign_key' },
  profile_achievements_position_key: { table: 'profile_achievements', kind: 'unique' },
  profile_achievements_kind_check: { table: 'profile_achievements', kind: 'check' },
  profile_achievements_title_check: { table: 'profile_achievements', kind: 'check' },
  profile_achievements_issuer_check: { table: 'profile_achievements', kind: 'check' },
  profile_achievements_issued_year_check: { table: 'profile_achievements', kind: 'check' },
  profile_achievements_issued_month_check: { table: 'profile_achievements', kind: 'check' },
  profile_achievements_issued_pair_check: { table: 'profile_achievements', kind: 'check' },
  profile_achievements_description_check: { table: 'profile_achievements', kind: 'check' },
  profile_achievements_position_check: { table: 'profile_achievements', kind: 'check' },
  profile_achievements_updated_at_check: { table: 'profile_achievements', kind: 'check' },

  profile_pictures_pkey: { table: 'profile_pictures', kind: 'primary_key' },
  profile_pictures_account_id_fkey: { table: 'profile_pictures', kind: 'foreign_key' },
  profile_pictures_object_key_key: { table: 'profile_pictures', kind: 'unique' },

  legal_acceptances_pkey: { table: 'legal_acceptances', kind: 'primary_key' },
  legal_acceptances_explicit_key: { table: 'legal_acceptances', kind: 'unique' },
  legal_acceptances_account_id_fkey: { table: 'legal_acceptances', kind: 'foreign_key' },
  legal_acceptances_document_check: { table: 'legal_acceptances', kind: 'check' },
  legal_acceptances_version_check: { table: 'legal_acceptances', kind: 'check' },
  legal_acceptances_origin_check: { table: 'legal_acceptances', kind: 'check' },
  legal_acceptances_recorded_at_check: { table: 'legal_acceptances', kind: 'check' },
  legal_acceptances_legacy_document_check: { table: 'legal_acceptances', kind: 'check' },
  legal_acceptances_legacy_retrospective_check: { table: 'legal_acceptances', kind: 'check' },
  profile_pictures_version_check: { table: 'profile_pictures', kind: 'check' },
  profile_pictures_object_key_check: { table: 'profile_pictures', kind: 'check' },
  profile_pictures_content_type_check: { table: 'profile_pictures', kind: 'check' },
  profile_pictures_byte_size_check: { table: 'profile_pictures', kind: 'check' },
  profile_pictures_width_check: { table: 'profile_pictures', kind: 'check' },
  profile_pictures_height_check: { table: 'profile_pictures', kind: 'check' },
  profile_pictures_updated_at_check: { table: 'profile_pictures', kind: 'check' },
} as const satisfies Record<string, KnownConstraint>

export type KnownConstraintName = keyof typeof KNOWN_CONSTRAINTS

export function isKnownConstraintName(value: unknown): value is KnownConstraintName {
  return typeof value === 'string' && Object.hasOwn(KNOWN_CONSTRAINTS, value)
}
