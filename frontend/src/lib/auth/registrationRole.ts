import { ACCOUNT_CATEGORIES, type AccountCategory } from './types.ts'

/** The label of each category on the registration forms. */
export const REGISTRATION_ROLE_LABELS: Readonly<Record<AccountCategory, string>> = {
  student: 'Student',
  professional: 'Professional',
  mentor: 'Mentor',
  recruiter: 'Recruiter / Company',
}

/**
 * The options the completion form offers: the categories the backend
 * reports as open to registration (`registrationCategories`), in the
 * fixed order. The backend refuses the rest, so they are not offered.
 */
export function registrationRoleOptions(open: readonly AccountCategory[]): { value: AccountCategory; label: string }[] {
  return ACCOUNT_CATEGORIES.filter((category) => open.includes(category)).map((value) => ({ value, label: REGISTRATION_ROLE_LABELS[value] }))
}

/** True when the backend offers every category; false while registration is narrowed (the student-first launch). */
export function allRolesOpen(open: readonly AccountCategory[]): boolean {
  return ACCOUNT_CATEGORIES.every((category) => open.includes(category))
}

/** A preselected role only if it can be chosen; otherwise no preselection. */
export function offeredRole(role: AccountCategory | '', open: readonly AccountCategory[]): AccountCategory | '' {
  return role !== '' && open.includes(role) ? role : ''
}

/**
 * Carries the role chosen on the homepage portal cards (`/register?role=`)
 * across the e-mail round trip, so the completion page can preselect it.
 * The e-mailed link is built by the backend and carries no role, so this
 * uses the tab's session storage; the value is a UI preference only, is
 * one of four fixed words, grants nothing, and is removed once read. No
 * token, password or address is ever stored here.
 */
const STORAGE_KEY = 'upliftra.registration.role'

export function parseRegistrationRole(value: string | null | undefined): AccountCategory | '' {
  return (ACCOUNT_CATEGORIES as readonly string[]).includes(value ?? '') ? (value as AccountCategory) : ''
}

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage
  } catch {
    // Storage can be disabled (privacy modes); the preselection is then simply absent.
    return null
  }
}

export function rememberRegistrationRole(role: AccountCategory | ''): void {
  const store = storage()
  if (!store) return
  try {
    if (role === '') store.removeItem(STORAGE_KEY)
    else store.setItem(STORAGE_KEY, role)
  } catch {
    // Quota or policy errors only cost the preselection.
  }
}

/** Returns the remembered role, if any, and forgets it. */
export function takeRegistrationRole(): AccountCategory | '' {
  const store = storage()
  if (!store) return ''
  try {
    const role = parseRegistrationRole(store.getItem(STORAGE_KEY))
    store.removeItem(STORAGE_KEY)
    return role
  } catch {
    return ''
  }
}
