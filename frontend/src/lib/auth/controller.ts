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
}

export const DEFAULT_RESTORE_TIMEOUT_MS = 10_000

export function createAuthController(api: AuthApi, { restoreTimeoutMs = DEFAULT_RESTORE_TIMEOUT_MS }: AuthControllerOptions = {}): AuthController {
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
      dispatch({ type: 'signed_in', account: user.account, session: user.session, authorization: user.authorization })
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
      dispatch({ type: 'signed_in', account: user.account, session: user.session, authorization: user.authorization })
    }
    return user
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
    dispose() {
      cancelRestore()
      sequence.next()
    },
  }
}
