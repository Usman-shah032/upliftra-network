import type { AccountRoleName, AccountRoleStatus, AccountStatus, AdminRoleName } from '../db/constants.js'

/**
 * Capability-based authorization, computed from server-side records only.
 *
 * Inputs are the account's lifecycle `status` and the rows of
 * `account_roles` (member roles: mentor, recruiter, with a decision status)
 * and `admin_roles` (administrative roles with a revocation timestamp).
 * The registration `category` is never an input: it records what the
 * person asked for and confers nothing. Every rule is explicit; nothing is
 * implied from another role (an admin holds `moderator:access` only with
 * a moderator row of their own), and anything not listed is denied.
 *
 * The result is a closed vocabulary (`CAPABILITIES`) so that a route can
 * only ever demand a capability this policy knows; `requireCapability`
 * refuses to be built with any other value.
 */

export const CAPABILITIES = ['mentor:access', 'recruiter:access', 'admin:access', 'moderator:access'] as const
export type Capability = (typeof CAPABILITIES)[number]

export function isCapability(value: unknown): value is Capability {
  return typeof value === 'string' && (CAPABILITIES as readonly string[]).includes(value)
}

export interface MemberRoleRecord {
  readonly role: AccountRoleName
  readonly status: AccountRoleStatus
  readonly requestedAt: Date
  readonly decidedAt: Date | null
}

export interface AdminRoleRecord {
  readonly role: AdminRoleName
  readonly grantedAt: Date
  readonly revokedAt: Date | null
}

/** What the store returns for one account; both lists may be empty. */
export interface AuthorizationRecords {
  readonly memberRoles: readonly MemberRoleRecord[]
  readonly adminRoles: readonly AdminRoleRecord[]
}

export const NO_AUTHORIZATION_RECORDS: AuthorizationRecords = Object.freeze({ memberRoles: [], adminRoles: [] })

const MEMBER_CAPABILITY: Readonly<Record<AccountRoleName, Capability>> = { mentor: 'mentor:access', recruiter: 'recruiter:access' }
const ADMIN_CAPABILITY: Readonly<Record<AdminRoleName, Capability>> = { admin: 'admin:access', moderator: 'moderator:access' }

/**
 * The policy. Pure: same inputs, same output, no clock, no I/O.
 *
 * - A non-active account (suspended, deactivated) holds no capability.
 * - A member role grants its capability only while `status` is `approved`;
 *   pending, suspended and revoked rows grant nothing.
 * - An administrative role grants its capability only while `revokedAt` is null.
 * - Roles are independent: several approved rows yield several
 *   capabilities; none implies another.
 *
 * The output is sorted in `CAPABILITIES` order and never contains duplicates.
 */
export function computeCapabilities(account: { readonly status: AccountStatus }, records: AuthorizationRecords): readonly Capability[] {
  if (account.status !== 'active') return []
  const granted = new Set<Capability>()
  for (const member of records.memberRoles) {
    const capability = MEMBER_CAPABILITY[member.role]
    if (capability !== undefined && member.status === 'approved') granted.add(capability)
  }
  for (const admin of records.adminRoles) {
    const capability = ADMIN_CAPABILITY[admin.role]
    if (capability !== undefined && admin.revokedAt === null) granted.add(capability)
  }
  return CAPABILITIES.filter((capability) => granted.has(capability))
}

export interface PublicRoleRequest {
  readonly role: AccountRoleName
  readonly status: AccountRoleStatus
  /** ISO-8601. */
  readonly requestedAt: string
  readonly decidedAt: string | null
}

/** The member's own authorization as `GET /auth/me` returns it. */
export interface PublicAuthorization {
  readonly capabilities: readonly Capability[]
  readonly roleRequests: readonly PublicRoleRequest[]
}

/**
 * Safe representation for the member: their capabilities and their own
 * role requests with status and dates. Never the reviewer (`decided_by`),
 * never administrative rows (an administrator's standing is visible only
 * through `capabilities`), never anything about another account.
 */
export function publicAuthorization(capabilities: readonly Capability[], records: AuthorizationRecords): PublicAuthorization {
  return {
    capabilities: [...capabilities],
    roleRequests: records.memberRoles.map((member) => ({
      role: member.role,
      status: member.status,
      requestedAt: member.requestedAt.toISOString(),
      decidedAt: member.decidedAt === null ? null : member.decidedAt.toISOString(),
    })),
  }
}
