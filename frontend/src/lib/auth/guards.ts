import { loginPathFor, safeRedirectPath } from './redirect.ts'
import type { AuthStatus } from './state.ts'

/**
 * Route-guard decisions as pure functions, used by the `RequireAuth` and
 * `RedirectIfAuthenticated` route wrappers and tested without React.
 */

export type GuardDecision = { kind: 'wait' } | { kind: 'render' } | { kind: 'unavailable' } | { kind: 'redirect'; to: string }

/**
 * Protected pages: nothing of the page renders until the session is known.
 * Anonymous visitors go to sign-in with a safe return path; a failed restore
 * shows the retry state instead of either the page or the sign-in form.
 */
export function guardProtected(status: AuthStatus, currentPath: string): GuardDecision {
  switch (status) {
    case 'loading':
      return { kind: 'wait' }
    case 'authenticated':
      return { kind: 'render' }
    case 'anonymous':
      return { kind: 'redirect', to: loginPathFor(currentPath) }
    case 'unavailable':
      return { kind: 'unavailable' }
  }
}

/**
 * Sign-in and registration: a signed-in person is sent on to `next` (or the
 * portal). While the session is still unknown the form waits, so a signed-in
 * visitor never sees the form flash. When the restore failed the form is
 * shown: signing in is exactly the way out of that state.
 */
export function guardAnonymousOnly(status: AuthStatus, next: string | null): GuardDecision {
  switch (status) {
    case 'loading':
      return { kind: 'wait' }
    case 'authenticated':
      return { kind: 'redirect', to: safeRedirectPath(next) }
    case 'anonymous':
    case 'unavailable':
      return { kind: 'render' }
  }
}
