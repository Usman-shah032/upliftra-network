export { AuthProvider } from './AuthContext.tsx'
export { useAuth } from './useAuth.ts'
export type { AuthContextValue } from './context.ts'
export { ApiError, NetworkError, authApi, isAbortError } from './api.ts'
export { describeAuthError, fieldErrorsFrom, type FieldErrors } from './errors.ts'
export { findRoleRequest, hasCapability, type MemberCapability } from './guards.ts'
export { LEGAL_ACCEPT_PATH, legalAcceptPathFor } from './redirect.ts'
export type {
  AccountPicture,
  AuthAccount,
  AuthAuthorization,
  AuthSession,
  AuthenticatedUser,
  AccountCategory,
  AccountRoleName,
  AccountRoleStatus,
  Capability,
  RoleRequest,
} from './types.ts'
