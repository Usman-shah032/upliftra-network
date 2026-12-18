import { createJsonClient, unexpectedResponse, type FetchLike } from '../api/client.ts'
import { parseLegalStanding } from '../legal/api.ts'
import {
  ACCOUNT_ROLE_NAMES,
  ACCOUNT_ROLE_STATUSES,
  CAPABILITIES,
  type AccountPicture,
  type AuthAuthorization,
  type AuthenticatedUser,
  type Capability,
  type LoginInput,
  type RegisterCompleteInput,
  type ResetPasswordInput,
  type RoleRequest,
} from './types.ts'

/**
 * Typed client for `/api/v1/auth`, built on the shared JSON client
 * (`lib/api/client.ts`): same-origin relative URLs, cookie credentials,
 * the backend's error envelope as `ApiError`, a failed connection as
 * `NetworkError`. No token ever passes through here except the
 * registration and reset tokens the pages read from the URL fragment,
 * which travel in request bodies only. Nothing is written to storage and
 * nothing is logged.
 */

export { ApiError, NetworkError, isAbortError, type FetchLike } from '../api/client.ts'

export const AUTH_API_BASE = '/api/v1/auth'

export type AuthApiOptions = {
  fetch?: FetchLike
  baseUrl?: string
}

export type AuthApi = {
  registerStart(email: string, signal?: AbortSignal): Promise<void>
  registerResend(email: string, signal?: AbortSignal): Promise<void>
  registerComplete(input: RegisterCompleteInput, signal?: AbortSignal): Promise<AuthenticatedUser['account']>
  login(input: LoginInput, signal?: AbortSignal): Promise<AuthenticatedUser>
  me(signal?: AbortSignal): Promise<AuthenticatedUser>
  logout(signal?: AbortSignal): Promise<void>
  logoutAll(signal?: AbortSignal): Promise<void>
  forgotPassword(email: string, signal?: AbortSignal): Promise<void>
  resetPassword(input: ResetPasswordInput, signal?: AbortSignal): Promise<void>
}

export function createAuthApi({ fetch: fetchImpl, baseUrl = AUTH_API_BASE }: AuthApiOptions = {}): AuthApi {
  const client = createJsonClient(baseUrl, fetchImpl)
  const request = client.request

  function asUser(value: unknown): AuthenticatedUser {
    const record = value as Partial<AuthenticatedUser> | undefined
    if (!record || typeof record !== 'object' || !isAccount(record.account) || !isSession(record.session)) {
      throw unexpectedResponse(200)
    }
    return {
      account: withPicture(record.account),
      session: record.session,
      authorization: parseAuthorization(record.authorization),
      legal: parseLegalStanding(record.legal),
    }
  }

  return {
    async registerStart(email, signal) {
      await request('/register/start', { method: 'POST', body: { email }, signal })
    },
    async registerResend(email, signal) {
      await request('/register/resend', { method: 'POST', body: { email }, signal })
    },
    async registerComplete(input, signal) {
      // The declarations travel exactly as built from the requirements the
      // form showed; the backend refuses a stale version with 409 and a
      // missing or unconfirmed document with 400.
      const result = (await request('/register/complete', {
        method: 'POST',
        body: { token: input.token, displayName: input.displayName, category: input.category, password: input.password, legal: input.legal },
        signal,
      })) as { account?: unknown } | undefined
      if (!result || !isAccount(result.account)) throw unexpectedResponse(201)
      return withPicture(result.account)
    },
    async login(input, signal) {
      return asUser(await request('/login', { method: 'POST', body: input, signal }))
    },
    async me(signal) {
      return asUser(await request('/me', { method: 'GET', signal }))
    },
    async logout(signal) {
      await request('/logout', { method: 'POST', signal })
    },
    async logoutAll(signal) {
      await request('/logout-all', { method: 'POST', signal })
    },
    async forgotPassword(email, signal) {
      await request('/password/forgot', { method: 'POST', body: { email }, signal })
    },
    async resetPassword(input, signal) {
      await request('/password/reset', { method: 'POST', body: input, signal })
    },
  }
}

/** The picture summary: exactly a version (32 lower-case hex characters) and a timestamp, or `null`. */
export function isAccountPicture(value: unknown): value is AccountPicture {
  if (typeof value !== 'object' || value === null) return false
  const picture = value as Record<string, unknown>
  return typeof picture['version'] === 'string' && /^[0-9a-f]{32}$/.test(picture['version']) && typeof picture['updatedAt'] === 'string'
}

/**
 * The account with its picture field made explicit. A backend that predates
 * the picture field (the transition while the two sides are deployed) is
 * read as "no picture" rather than refused, so a mismatch in deployment
 * order can never lock everyone out of signing in.
 */
export function withPicture<T extends object>(account: T): T & { picture: AccountPicture | null } {
  const picture = (account as { picture?: AccountPicture | null }).picture ?? null
  return { ...account, picture }
}

/** An account answer; `picture` may be absent (read as `null`, see `withPicture`), `null`, or a well-formed summary. */
export function isAccount(value: unknown): value is AuthenticatedUser['account'] {
  if (typeof value !== 'object' || value === null) return false
  const account = value as Record<string, unknown>
  return (
    typeof account['id'] === 'string' &&
    typeof account['email'] === 'string' &&
    typeof account['displayName'] === 'string' &&
    typeof account['category'] === 'string' &&
    typeof account['status'] === 'string' &&
    typeof account['createdAt'] === 'string' &&
    (account['picture'] === undefined || account['picture'] === null || isAccountPicture(account['picture']))
  )
}

function isSession(value: unknown): value is AuthenticatedUser['session'] {
  if (typeof value !== 'object' || value === null) return false
  const session = value as Record<string, unknown>
  return typeof session['remembered'] === 'boolean' && typeof session['createdAt'] === 'string' && typeof session['expiresAt'] === 'string'
}

function isCapability(value: unknown): value is Capability {
  return typeof value === 'string' && (CAPABILITIES as readonly string[]).includes(value)
}

function isRoleRequest(value: unknown): value is RoleRequest {
  if (typeof value !== 'object' || value === null) return false
  const request = value as Record<string, unknown>
  return (
    typeof request['role'] === 'string' &&
    (ACCOUNT_ROLE_NAMES as readonly string[]).includes(request['role']) &&
    typeof request['status'] === 'string' &&
    (ACCOUNT_ROLE_STATUSES as readonly string[]).includes(request['status']) &&
    typeof request['requestedAt'] === 'string' &&
    (request['decidedAt'] === null || typeof request['decidedAt'] === 'string')
  )
}

/**
 * The `authorization` object when the answer carries a well-formed one,
 * otherwise `null` (the login answer has none). A capability or request
 * the vocabulary does not know is dropped rather than trusted: an unknown
 * word can never unlock anything.
 */
export function parseAuthorization(value: unknown): AuthAuthorization | null {
  if (typeof value !== 'object' || value === null) return null
  const record = value as Record<string, unknown>
  if (!Array.isArray(record['capabilities']) || !Array.isArray(record['roleRequests'])) return null
  return {
    capabilities: record['capabilities'].filter(isCapability),
    roleRequests: record['roleRequests'].filter(isRoleRequest),
  }
}

/** The application's client, bound to the browser's `fetch` at call time so tests can replace it. */
export const authApi: AuthApi = createAuthApi()
