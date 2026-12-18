import { createContext } from 'react'

import type { LegalDeclarations, LegalStanding } from '../legal/types.ts'
import type { AuthState } from './state.ts'
import type { AuthAccount, AuthenticatedUser, LoginInput } from './types.ts'

export type AuthContextValue = AuthState & {
  /** True while the first restore has not answered yet. */
  readonly initialising: boolean
  /** Signs in and, on success, publishes the account. Throws on failure. */
  login(input: LoginInput): Promise<AuthenticatedUser>
  /** Ends this session on the backend and publishes the anonymous state. */
  logout(): Promise<void>
  /** Ends every session of the account on the backend. */
  logoutAll(): Promise<void>
  /** Re-runs `GET /me`, for the retry state after a failed restore and to learn the authorization after a login. */
  refresh(): Promise<void>
  /** Applies a 401 noticed by any caller: the session is gone. */
  markSignedOut(): void
  /** Publishes account fields changed through another API (the profile editor's display name or picture). */
  updateAccount(patch: Partial<Pick<AuthAccount, 'displayName' | 'picture'>>): void
  /** Records the member's explicit acceptance of the current legal documents and publishes the new standing. Throws on failure. */
  acceptLegal(declarations: LegalDeclarations): Promise<LegalStanding>
  /** Applies a `LEGAL_ACCEPTANCE_REQUIRED` answer noticed by any caller: the standing is re-read before the next member page renders. */
  markLegalAcceptanceRequired(): void
}

export const AuthContext = createContext<AuthContextValue | null>(null)
