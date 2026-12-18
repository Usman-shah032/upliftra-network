import type { LegalStanding } from '../legal/types.ts'
import type { AuthAccount, AuthAuthorization, AuthSession } from './types.ts'

/**
 * Authentication state as a pure reducer, so the transitions can be tested
 * without React and the provider stays thin.
 *
 * - `loading`: the first `GET /me` has not answered yet. Protected pages
 *   render nothing but a loading indicator in this state.
 * - `authenticated`: the backend confirmed a live session. `authorization`
 *   is the member's capabilities and role requests from `GET /me`, or
 *   `null` right after a login until the next `GET /me` answers. `legal`
 *   is the member's legal standing from the same answers (login carries
 *   it too), or `null` while it is unknown: after a protected request
 *   answered `LEGAL_ACCEPTANCE_REQUIRED`, the standing is dropped and the
 *   legal guard asks the backend again before deciding.
 * - `anonymous`: no session (no cookie, or the backend answered 401).
 * - `unavailable`: the restore could not get an answer (network failure,
 *   5xx, 429). Nothing is known about the session; pages may offer a retry
 *   and sign-in still works.
 */
export type AuthState =
  | { status: 'loading'; account: null; session: null; authorization: null; legal: null }
  | { status: 'authenticated'; account: AuthAccount; session: AuthSession; authorization: AuthAuthorization | null; legal: LegalStanding | null }
  | { status: 'anonymous'; account: null; session: null; authorization: null; legal: null }
  | { status: 'unavailable'; account: null; session: null; authorization: null; legal: null }

export type AuthStatus = AuthState['status']

export type AuthAction =
  | { type: 'restore_started' }
  | { type: 'signed_in'; account: AuthAccount; session: AuthSession; authorization: AuthAuthorization | null; legal: LegalStanding | null }
  | { type: 'signed_out' }
  | { type: 'restore_failed' }
  | { type: 'account_updated'; account: AuthAccount }
  /** The backend answered a new standing (after `POST /legal/accept`), for the account that is signed in. */
  | { type: 'legal_updated'; accountId: string; legal: LegalStanding }
  /** A protected request answered `LEGAL_ACCEPTANCE_REQUIRED`: the standing held here is no longer trusted. */
  | { type: 'legal_unknown' }

export const initialAuthState: AuthState = { status: 'loading', account: null, session: null, authorization: null, legal: null }

export function authReducer(state: AuthState, action: AuthAction): AuthState {
  switch (action.type) {
    case 'restore_started':
      // Only an unknown state goes back to loading; a confirmed session or
      // its absence is kept on screen while a refresh runs.
      return state.status === 'unavailable' ? initialAuthState : state
    case 'signed_in':
      return { status: 'authenticated', account: action.account, session: action.session, authorization: action.authorization, legal: action.legal }
    case 'signed_out':
      return { status: 'anonymous', account: null, session: null, authorization: null, legal: null }
    case 'restore_failed':
      // A session that was already confirmed stays confirmed: a transient
      // failure of a background refresh must not sign the person out.
      return state.status === 'authenticated' ? state : { status: 'unavailable', account: null, session: null, authorization: null, legal: null }
    case 'legal_updated':
      // Only the account whose acceptance it is: a standing answered for a
      // session that has since changed accounts is discarded.
      return state.status === 'authenticated' && state.account.id === action.accountId ? { ...state, legal: action.legal } : state
    case 'legal_unknown':
      return state.status === 'authenticated' && state.legal !== null ? { ...state, legal: null } : state
    case 'account_updated':
      // Account fields changed elsewhere (the profile editor saved a new
      // display name): the same session, the same authorization, only the
      // account summary is replaced. Never applies to another account.
      return state.status === 'authenticated' && state.account.id === action.account.id ? { ...state, account: action.account } : state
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
