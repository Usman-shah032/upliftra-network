/**
 * Types of the authentication API contract (`backend/src/modules/auth/router.ts`,
 * documented in backend/README.md → "Authentication" and "Authorization").
 * Kept in one place so every page and the context speak the same shapes.
 */

import type { LegalDeclarations, LegalStanding } from '../legal/types.ts'

export type { ApiErrorBody, ApiErrorDetail } from '../api/client.ts'

export const ACCOUNT_CATEGORIES = ['student', 'professional', 'mentor', 'recruiter'] as const
export type AccountCategory = (typeof ACCOUNT_CATEGORIES)[number]

export type AccountStatus = 'active' | 'suspended' | 'deactivated'

/**
 * The stored profile picture as the backend summarises it on the account
 * and on the profile head: the version to request from
 * `GET /api/v1/profile/me/picture?v=<version>` and when it was stored.
 * Never an object key, a bucket, a storage URL or the bytes themselves.
 */
export type AccountPicture = {
  version: string
  /** ISO-8601 timestamp. */
  updatedAt: string
}

/** `account` as the backend returns it; never contains a password hash or legal timestamps. */
export type AuthAccount = {
  id: string
  email: string
  displayName: string
  /**
   * The category the person chose at registration. It describes intent
   * only: mentor and recruiter requests are pending until approved on the
   * backend, and nothing in the frontend may treat it as a privilege.
   */
  category: AccountCategory
  status: AccountStatus
  /** ISO-8601 timestamp. */
  createdAt: string
  /** `null` while the member has no picture. */
  picture: AccountPicture | null
}

export type AuthSession = {
  remembered: boolean
  /** ISO-8601 timestamps; `expiresAt` is the absolute limit, idle expiry is shorter. */
  createdAt: string
  expiresAt: string
}

/**
 * The closed capability vocabulary of `backend/src/auth/authorization.ts`.
 * A capability is granted by the backend from its role tables on every
 * request; the copy held here is a navigation convenience and never an
 * authorization decision.
 */
export const CAPABILITIES = ['mentor:access', 'recruiter:access', 'admin:access', 'moderator:access'] as const
export type Capability = (typeof CAPABILITIES)[number]

/** Member roles a person can request at registration (`account_roles.role`). */
export const ACCOUNT_ROLE_NAMES = ['mentor', 'recruiter'] as const
export type AccountRoleName = (typeof ACCOUNT_ROLE_NAMES)[number]

/** Lifecycle of a member role request (`account_roles.status`); only `approved` grants anything. */
export const ACCOUNT_ROLE_STATUSES = ['pending', 'approved', 'suspended', 'revoked'] as const
export type AccountRoleStatus = (typeof ACCOUNT_ROLE_STATUSES)[number]

/** The member's own role request as `GET /me` reports it; never names a reviewer. */
export type RoleRequest = {
  role: AccountRoleName
  status: AccountRoleStatus
  /** ISO-8601 timestamps. */
  requestedAt: string
  decidedAt: string | null
}

/** The additive `authorization` object of `GET /me`. */
export type AuthAuthorization = {
  capabilities: readonly Capability[]
  roleRequests: readonly RoleRequest[]
}

export type AuthenticatedUser = {
  account: AuthAccount
  session: AuthSession
  /**
   * Present after `GET /me`; `null` right after `POST /login`, whose
   * answer does not carry it. The capability guards refresh the session
   * before deciding while it is unknown.
   */
  authorization: AuthAuthorization | null
  /**
   * The member's legal standing, carried by both `POST /login` and
   * `GET /me` since Phase 8A.2 step B. `null` only when the answer did not
   * carry a well-formed one; the legal guard then refreshes before
   * deciding, and the backend enforces the requirement regardless.
   */
  legal: LegalStanding | null
}

export type RegisterCompleteInput = {
  token: string
  displayName: string
  category: AccountCategory
  password: string
  /** The explicit declarations for the versions shown on the form (`GET /api/v1/legal/requirements`). */
  legal: LegalDeclarations
}

export type LoginInput = {
  email: string
  password: string
  rememberMe: boolean
}

export type ResetPasswordInput = {
  token: string
  password: string
}

/** Error codes the pages react to by name. Any other code gets the generic message. */
export const AUTH_ERROR_CODES = {
  invalidCredentials: 'INVALID_CREDENTIALS',
  accountInactive: 'ACCOUNT_INACTIVE',
  authenticationRequired: 'AUTHENTICATION_REQUIRED',
  forbidden: 'FORBIDDEN',
  registrationTokenInvalid: 'REGISTRATION_TOKEN_INVALID',
  resetTokenInvalid: 'RESET_TOKEN_INVALID',
  accountExists: 'ACCOUNT_EXISTS',
  passwordRejected: 'PASSWORD_REJECTED',
  validationFailed: 'VALIDATION_FAILED',
  originNotTrusted: 'ORIGIN_NOT_TRUSTED',
  rateLimited: 'RATE_LIMITED',
  serverBusy: 'SERVER_BUSY',
  /** 403 on a protected route while the current legal documents are not explicitly accepted. */
  legalAcceptanceRequired: 'LEGAL_ACCEPTANCE_REQUIRED',
  /** 409 when a legal declaration names a version that is no longer current. */
  legalVersionMismatch: 'LEGAL_VERSION_MISMATCH',
  /** 403 on the three registration routes while the backend's `REGISTRATION_OPEN` is false. */
  registrationClosed: 'REGISTRATION_CLOSED',
  /** 403 from `/register/complete` for a category outside the backend's `REGISTRATION_CATEGORIES`; the link is not consumed. */
  registrationCategoryClosed: 'REGISTRATION_CATEGORY_CLOSED',
} as const
