import type { AuthAuthorization } from '../auth/types.ts'

/**
 * The portal's own navigation: every signed-in member sees the same pages,
 * and a capability-gated area appears only once the backend's
 * authorization grants it (the guard on the page decides again).
 */

export type PortalNavItem = {
  to: string
  label: string
  /** `true` for the dashboard, whose link must not match every portal path. */
  end?: boolean
}

export const PORTAL_NAV: readonly PortalNavItem[] = [
  { to: '/portal', label: 'Dashboard', end: true },
  { to: '/portal/profile', label: 'Profile' },
  { to: '/portal/opportunities', label: 'Opportunities' },
  { to: '/portal/learning', label: 'Learning' },
  { to: '/portal/events', label: 'Events' },
  { to: '/portal/mentors', label: 'Mentors' },
]

export function portalNavFor(authorization: AuthAuthorization | null): PortalNavItem[] {
  const items = [...PORTAL_NAV]
  if (authorization?.capabilities.includes('mentor:access')) items.push({ to: '/portal/mentor', label: 'Mentor portal' })
  if (authorization?.capabilities.includes('recruiter:access')) items.push({ to: '/portal/recruiter', label: 'Recruiter portal' })
  return items
}
