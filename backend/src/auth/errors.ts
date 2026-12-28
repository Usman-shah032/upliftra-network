import { AppError } from '../lib/errors.js'
import { PASSWORD_REJECTION_MESSAGES, type PasswordRejection } from './password.js'

/** Error codes the authentication endpoints can return, with fixed messages. */
export const AUTH_ERROR_CODES = {
  invalidCredentials: 'INVALID_CREDENTIALS',
  accountInactive: 'ACCOUNT_INACTIVE',
  authenticationRequired: 'AUTHENTICATION_REQUIRED',
  registrationTokenInvalid: 'REGISTRATION_TOKEN_INVALID',
  resetTokenInvalid: 'RESET_TOKEN_INVALID',
  accountExists: 'ACCOUNT_EXISTS',
  passwordRejected: 'PASSWORD_REJECTED',
  forbidden: 'FORBIDDEN',
  /** Public registration is closed by configuration (`REGISTRATION_OPEN`); existing members are unaffected. */
  registrationClosed: 'REGISTRATION_CLOSED',
  /** The chosen registration category is not open by configuration (`REGISTRATION_CATEGORIES`); the token is not consumed. */
  registrationCategoryClosed: 'REGISTRATION_CATEGORY_CLOSED',
} as const

export function registrationClosed(): AppError {
  return new AppError(AUTH_ERROR_CODES.registrationClosed, 403, 'Public registration is not open yet.')
}

export function registrationCategoryClosed(): AppError {
  return new AppError(AUTH_ERROR_CODES.registrationCategoryClosed, 403, 'Registration is not open for this role yet.')
}

export function invalidCredentials(): AppError {
  return new AppError(AUTH_ERROR_CODES.invalidCredentials, 401, 'The e-mail address or password is incorrect.')
}

export function accountInactive(): AppError {
  return new AppError(AUTH_ERROR_CODES.accountInactive, 403, 'This account cannot sign in at the moment.')
}

export function authenticationRequired(): AppError {
  return new AppError(AUTH_ERROR_CODES.authenticationRequired, 401, 'Sign in to continue.')
}

export function registrationTokenInvalid(): AppError {
  return new AppError(AUTH_ERROR_CODES.registrationTokenInvalid, 400, 'This registration link is invalid or has expired. Request a new one.')
}

export function resetTokenInvalid(): AppError {
  return new AppError(AUTH_ERROR_CODES.resetTokenInvalid, 400, 'This password reset link is invalid or has expired. Request a new one.')
}

export function accountExists(): AppError {
  return new AppError(AUTH_ERROR_CODES.accountExists, 409, 'An account already exists for this e-mail address. Sign in instead.')
}

/** Signed in, but without the capability the route demands. The message never names the capability. */
export function forbidden(): AppError {
  return new AppError(AUTH_ERROR_CODES.forbidden, 403, 'You do not have access to this.')
}

export function passwordRejected(reason: PasswordRejection): AppError {
  return new AppError(AUTH_ERROR_CODES.passwordRejected, 400, 'The password does not meet the requirements.', {
    details: [{ path: 'password', message: PASSWORD_REJECTION_MESSAGES[reason] }],
  })
}
