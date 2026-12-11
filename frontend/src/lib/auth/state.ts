import type { AuthAccount, AuthSession } from './types.ts'

/**
 * Authentication state as a pure reducer, so the transitions can be tested
 * without React and the provider stays thin.
 *
 * - `loading`: the first `GET /me` has not answered yet. Protected pages
 *   render nothing but a loading indicator in this state.
 * - `authenticated`: the backend confirmed a live session.
 * - `anonymous`: no session (no cookie, or the backend answered 401).
 * - `unavailable`: the restore could not get an answer (network failure,
 *   5xx, 429). Nothing is known about the session; pages may offer a retry
 *   and sign-in still works.
 */
export type AuthState =
  | { status: 'loading'; account: null; session: null }
  | { status: 'authenticated'; account: AuthAccount; session: AuthSession }
  | { status: 'anonymous'; account: null; session: null }
  | { status: 'unavailable'; account: null; session: null }

export type AuthStatus = AuthState['status']

export type AuthAction =
  | { type: 'restore_started' }
  | { type: 'signed_in'; account: AuthAccount; session: AuthSession }
  | { type: 'signed_out' }
  | { type: 'restore_failed' }

export const initialAuthState: AuthState = { status: 'loading', account: null, session: null }

export function authReducer(state: AuthState, action: AuthAction): AuthState {
  switch (action.type) {
    case 'restore_started':
      // Only an unknown state goes back to loading; a confirmed session or
      // its absence is kept on screen while a refresh runs.
      return state.status === 'unavailable' ? initialAuthState : state
    case 'signed_in':
      return { status: 'authenticated', account: action.account, session: action.session }
    case 'signed_out':
      return { status: 'anonymous', account: null, session: null }
    case 'restore_failed':
      // A session that was already confirmed stays confirmed: a transient
      // failure of a background refresh must not sign the person out.
      return state.status === 'authenticated' ? state : { status: 'unavailable', account: null, session: null }
  }
}

/**
 * Guards stale updates: every asynchronous operation takes a ticket when it
 * starts and may only apply its result if no later operation has started
 * since. A slow `GET /me` can therefore never overwrite a login that
 * finished after it began.
 */
export function createSequence() {
  let latest = 0
  return {
    next(): number {
      latest += 1
      return latest
    },
    isCurrent(ticket: number): boolean {
      return ticket === latest
    },
  }
}
