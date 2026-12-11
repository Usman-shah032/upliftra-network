/**
 * Types of the authentication API contract (`backend/src/modules/auth/router.ts`,
 * documented in backend/README.md → "Authentication"). Kept in one place so
 * every page and the context speak the same shapes.
 */

export const ACCOUNT_CATEGORIES = ['student', 'professional', 'mentor', 'recruiter'] as const
export type AccountCategory = (typeof ACCOUNT_CATEGORIES)[number]

export type AccountStatus = 'active' | 'suspended' | 'deactivated'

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
}

export type AuthSession = {
  remembered: boolean
  /** ISO-8601 timestamps; `expiresAt` is the absolute limit, idle expiry is shorter. */
  createdAt: string
  expiresAt: string
}

export type AuthenticatedUser = {
  account: AuthAccount
  session: AuthSession
}

export type RegisterCompleteInput = {
  token: string
  displayName: string
  category: AccountCategory
  password: string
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

/** One entry of the backend's `details` array on validation-style errors. */
export type ApiErrorDetail = {
  path: string
  message: string
}

/** The backend's JSON error envelope. */
export type ApiErrorBody = {
  error: {
    code: string
    message: string
    requestId?: string
    details?: ApiErrorDetail[]
  }
}

/** Error codes the pages react to by name. Any other code gets the generic message. */
export const AUTH_ERROR_CODES = {
  invalidCredentials: 'INVALID_CREDENTIALS',
  accountInactive: 'ACCOUNT_INACTIVE',
  authenticationRequired: 'AUTHENTICATION_REQUIRED',
  registrationTokenInvalid: 'REGISTRATION_TOKEN_INVALID',
  resetTokenInvalid: 'RESET_TOKEN_INVALID',
  accountExists: 'ACCOUNT_EXISTS',
  passwordRejected: 'PASSWORD_REJECTED',
  validationFailed: 'VALIDATION_FAILED',
  originNotTrusted: 'ORIGIN_NOT_TRUSTED',
  rateLimited: 'RATE_LIMITED',
  serverBusy: 'SERVER_BUSY',
} as const
