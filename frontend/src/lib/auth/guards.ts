import { needsAcceptance } from '../legal/declarations.ts'
import type { LegalStanding } from '../legal/types.ts'
import { LEGAL_ACCEPT_PATH, legalAcceptPathFor, loginPathFor, safeRedirectPath } from './redirect.ts'
import type { AuthStatus } from './state.ts'
import type { AccountRoleName, AuthAuthorization, Capability, RoleRequest } from './types.ts'

/**
 * Route-guard decisions as pure functions, used by the `RequireAuth`,
 * `RedirectIfAuthenticated` and `RequireCapability` route wrappers and
 * tested without React.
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

export type LegalDecision =
  | GuardDecision
  /** Signed in, but the standing is not known (the answer carried none, or a protected request said it changed): ask `GET /me` first. */
  | { kind: 'refresh' }

/**
 * Member pages (everything under the portal). The backend answers
 * `403 LEGAL_ACCEPTANCE_REQUIRED` on every member route until the current
 * version of each legal document has been explicitly accepted; this guard
 * sends the person to the acceptance page first, with a safe way back, so
 * nobody meets that answer inside a page. It is navigation only: the
 * standing comes from the backend's own answers, an unknown standing is
 * refreshed rather than assumed, and the backend enforces the requirement
 * on every request regardless of what this guard decided.
 */
export function guardLegalCompliance(status: AuthStatus, legal: LegalStanding | null, currentPath: string): LegalDecision {
  const base = guardProtected(status, currentPath)
  if (base.kind !== 'render') return base
  if (legal === null) return { kind: 'refresh' }
  if (needsAcceptance(legal)) return { kind: 'redirect', to: legalAcceptPathFor(currentPath) }
  return { kind: 'render' }
}

/** True for the acceptance page itself, which must stay reachable in the restricted state. */
export function isLegalAcceptPath(pathname: string): boolean {
  return pathname === LEGAL_ACCEPT_PATH
}

/** The member capabilities a person can hold through an approved role request. */
export const MEMBER_CAPABILITIES = ['mentor:access', 'recruiter:access'] as const
export type MemberCapability = (typeof MEMBER_CAPABILITIES)[number]

/** Which role request grants which member capability (`backend/src/auth/authorization.ts`). */
export const CAPABILITY_ROLES: Readonly<Record<MemberCapability, AccountRoleName>> = {
  'mentor:access': 'mentor',
  'recruiter:access': 'recruiter',
}

export type CapabilityDecision =
  | GuardDecision
  /** Signed in, but the capabilities are not known yet (right after login): fetch `GET /me` before deciding. */
  | { kind: 'refresh' }
  /** Signed in without the capability; `request` is the person's own request for the matching role, if any. */
  | { kind: 'forbidden'; request: RoleRequest | null }

/**
 * Capability-gated pages (`/portal/mentor`, `/portal/recruiter`). The
 * decision is a navigation convenience built on the backend's own answer:
 * the capability list comes from `GET /me`, is never derived from the
 * registration category, and every protected API route checks the role
 * tables again on its own. A person without the capability sees their
 * actual request status instead of the page.
 */
export function guardCapability(
  status: AuthStatus,
  authorization: AuthAuthorization | null,
  capability: MemberCapability,
  currentPath: string,
): CapabilityDecision {
  const base = guardProtected(status, currentPath)
  if (base.kind !== 'render') return base
  if (authorization === null) return { kind: 'refresh' }
  if (hasCapability(authorization, capability)) return { kind: 'render' }
  return { kind: 'forbidden', request: findRoleRequest(authorization, CAPABILITY_ROLES[capability]) }
}

export function hasCapability(authorization: AuthAuthorization | null, capability: Capability): boolean {
  return authorization !== null && authorization.capabilities.includes(capability)
}

/**
 * The person's request for a role. The backend keeps one row per role and
 * account, so at most one matches; the newest is taken defensively should
 * several ever be reported.
 */
export function findRoleRequest(authorization: AuthAuthorization | null, role: AccountRoleName): RoleRequest | null {
  if (authorization === null) return null
  let found: RoleRequest | null = null
  for (const request of authorization.roleRequests) {
    if (request.role !== role) continue
    if (found === null || request.requestedAt > found.requestedAt) found = request
  }
  return found
}
