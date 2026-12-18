import { legalApi as defaultLegalApi, type LegalApi } from '../legal/api.ts'
import type { LegalDeclarations, LegalStanding } from '../legal/types.ts'
import { ApiError, isAbortError, type AuthApi } from './api.ts'
import { authReducer, createSequence, initialAuthState, type AuthAction, type AuthState } from './state.ts'
import { AUTH_ERROR_CODES, type AuthAccount, type AuthenticatedUser, type LoginInput } from './types.ts'

/**
 * The authentication state machine without React: it owns the state, talks
 * to the API client and tells subscribers when something changed. The
 * provider in AuthContext.tsx is a thin bridge to it, so every transition
 * (restore, stale answers, login, logout, failures) is tested in plain Node.
 */
export type AuthController = {
  getState(): AuthState
  subscribe(listener: () => void): () => void
  /** Runs `GET /me`; safe to call again, a newer call cancels an older one. */
  restore(): Promise<void>
  login(input: LoginInput): Promise<AuthenticatedUser>
  logout(): Promise<void>
  logoutAll(): Promise<void>
  /** Applies a 401 noticed elsewhere, or a reset that revoked every session. */
  markSignedOut(): void
  /**
   * Replaces the account summary after a change made through another API
   * (the profile editor saving a display name or a picture). Only applies
   * while the same account is signed in; never touches the session or
   * authorization. The values come from a backend answer, never from a
   * request the frontend made up.
   */
  updateAccount(patch: Partial<Pick<AuthAccount, 'displayName' | 'picture'>>): void
  /**
   * `POST /legal/accept` for the signed-in account; on success the standing
   * the backend answered replaces the one held here, for that account only.
   * Throws on failure (a 409 means the versions changed: reload them).
   */
  acceptLegal(declarations: LegalDeclarations): Promise<LegalStanding>
  /**
   * Applies a `LEGAL_ACCEPTANCE_REQUIRED` answer noticed by any caller: the
   * standing held here is dropped so the legal guard asks the backend again
   * and sends the person to accept. Never signs anyone out.
   */
  markLegalAcceptanceRequired(): void
  /** Cancels any request in flight; later answers are ignored. */
  dispose(): void
}

export type AuthControllerOptions = {
  /**
   * How long `GET /me` may take before the restore counts as failed. A
   * backend that accepts the connection but never answers must not keep
   * the sign-in form behind a spinner; after this the app is `unavailable`,
   * where sign-in still works.
   */
  restoreTimeoutMs?: number
  /** Replaced in tests; the application uses the real legal client. */
  legalApi?: LegalApi
}

export const DEFAULT_RESTORE_TIMEOUT_MS = 10_000

export function createAuthController(
  api: AuthApi,
  { restoreTimeoutMs = DEFAULT_RESTORE_TIMEOUT_MS, legalApi = defaultLegalApi }: AuthControllerOptions = {},
): AuthController {
  let state: AuthState = initialAuthState
  const listeners = new Set<() => void>()
  // Every operation takes a ticket; only the newest may publish a result,
  // so a slow `GET /me` can never overwrite a login that finished after it
  // began, and nothing is applied after dispose().
  const sequence = createSequence()
  let restoreController: AbortController | null = null

  function dispatch(action: AuthAction) {
    const next = authReducer(state, action)
    if (next === state) return
    state = next
    for (const listener of listeners) listener()
  }

  function cancelRestore() {
    restoreController?.abort()
    restoreController = null
  }

  async function restore() {
    cancelRestore()
    const controller = new AbortController()
    restoreController = controller
    const ticket = sequence.next()
    // A timeout aborts with a reason that is not an AbortError, so the
    // client reports it as a failed request rather than a cancellation.
    const timer = setTimeout(
      () => controller.abort(new DOMException('The session check timed out.', 'TimeoutError')),
      restoreTimeoutMs,
    )
    dispatch({ type: 'restore_started' })
    try {
      const user = await api.me(controller.signal)
      if (!sequence.isCurrent(ticket)) return
      dispatch({ type: 'signed_in', account: user.account, session: user.session, authorization: user.authorization, legal: user.legal })
    } catch (error) {
      if (isAbortError(error) || !sequence.isCurrent(ticket)) return
      if (error instanceof ApiError && error.code === AUTH_ERROR_CODES.authenticationRequired) {
        dispatch({ type: 'signed_out' })
      } else {
        dispatch({ type: 'restore_failed' })
      }
    } finally {
      clearTimeout(timer)
      if (restoreController === controller) restoreController = null
    }
  }

  async function login(input: LoginInput) {
    cancelRestore()
    const ticket = sequence.next()
    let user: AuthenticatedUser
    try {
      user = await api.login(input)
    } catch (error) {
      // The cancelled restore can no longer answer; a state still waiting
      // for it would otherwise spin forever.
      if (sequence.isCurrent(ticket) && state.status === 'loading') dispatch({ type: 'restore_failed' })
      throw error
    }
    if (sequence.isCurrent(ticket)) {
      dispatch({ type: 'signed_in', account: user.account, session: user.session, authorization: user.authorization, legal: user.legal })
    }
    return user
  }

  async function acceptLegal(declarations: LegalDeclarations) {
    if (state.status !== 'authenticated') throw new ApiError(401, AUTH_ERROR_CODES.authenticationRequired, 'Sign in to continue.')
    // The acceptance belongs to the account signed in when it started. It
    // does not take a ticket of its own: a restore that runs meanwhile
    // publishes the same backend truth, and a logout or another login
    // changes the account, after which the answer is discarded below.
    const accountId = state.account.id
    const legal = await legalApi.accept(declarations)
    dispatch({ type: 'legal_updated', accountId, legal })
    return legal
  }

  async function signOutWith(call: () => Promise<void>) {
    cancelRestore()
    const ticket = sequence.next()
    try {
      await call()
    } catch (error) {
      // A 401 means the session was already gone. Anything else is reported
      // to the caller, but the local state is cleared either way so the UI
      // never keeps showing an account the backend may no longer honour.
      if (sequence.isCurrent(ticket)) dispatch({ type: 'signed_out' })
      if (error instanceof ApiError && error.code === AUTH_ERROR_CODES.authenticationRequired) return
      throw error
    }
    if (sequence.isCurrent(ticket)) dispatch({ type: 'signed_out' })
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    restore,
    login,
    logout: () => signOutWith(() => api.logout()),
    logoutAll: () => signOutWith(() => api.logoutAll()),
    markSignedOut() {
      cancelRestore()
      sequence.next()
      dispatch({ type: 'signed_out' })
    },
    updateAccount(patch) {
      if (state.status !== 'authenticated') return
      dispatch({ type: 'account_updated', account: { ...state.account, ...patch } })
    },
    acceptLegal,
    markLegalAcceptanceRequired() {
      dispatch({ type: 'legal_unknown' })
    },
    dispose() {
      cancelRestore()
      sequence.next()
    },
  }
}
