import type { AuthApi } from '../../src/lib/auth/api.ts'
import { ApiError } from '../../src/lib/auth/api.ts'
import type { AuthenticatedUser } from '../../src/lib/auth/types.ts'
import type { LegalApi } from '../../src/lib/legal/api.ts'
import type { LegalDeclarations, LegalRequirements, LegalStanding } from '../../src/lib/legal/types.ts'

/** Synthetic account and session; nothing here corresponds to a real person. */
export const sampleUser: AuthenticatedUser = {
  account: {
    id: '0193f5a0-0000-7000-8000-000000000001',
    email: 'test.user@example.test',
    displayName: 'Test User',
    category: 'student',
    status: 'active',
    createdAt: '2026-12-01T10:00:00.000Z',
    picture: null,
  },
  session: {
    remembered: false,
    createdAt: '2026-12-11T09:00:00.000Z',
    expiresAt: '2026-12-12T09:00:00.000Z',
  },
  authorization: { capabilities: [], roleRequests: [] },
  legal: {
    compliant: true,
    documents: {
      terms: { version: '2026-12-draft', accepted: true, acceptedAt: '2026-12-01T10:00:00.000Z' },
      privacy: { version: '2026-12-draft', accepted: true, acceptedAt: '2026-12-01T10:00:00.000Z' },
      adult_eligibility: { version: '2026-12-draft', accepted: true, acceptedAt: '2026-12-01T10:00:00.000Z' },
    },
  },
}

/** The current requirements as the backend answers them outside production. */
export const sampleRequirements: LegalRequirements = {
  minimumAge: 18,
  documents: { terms: { version: '2026-12-draft' }, privacy: { version: '2026-12-draft' }, adult_eligibility: { version: '2026-12-draft' } },
  registrationOpen: true,
  registrationCategories: ['student', 'professional', 'mentor', 'recruiter'],
}

/** The declarations a form built from `sampleRequirements` sends. */
export const sampleDeclarations: LegalDeclarations = {
  terms: { version: '2026-12-draft', accepted: true },
  privacy: { version: '2026-12-draft', accepted: true },
  adult_eligibility: { version: '2026-12-draft', accepted: true },
}

/** The standing of a member whose terms acceptance predates the current version. */
export const outdatedStanding: LegalStanding = {
  compliant: false,
  documents: {
    terms: { version: '2026-12-draft', accepted: false, acceptedAt: null },
    privacy: { version: '2026-12-draft', accepted: true, acceptedAt: '2026-12-01T10:00:00.000Z' },
    adult_eligibility: { version: '2026-12-draft', accepted: true, acceptedAt: '2026-12-01T10:00:00.000Z' },
  },
}

export const legalAcceptanceRequired = () =>
  new ApiError(403, 'LEGAL_ACCEPTANCE_REQUIRED', 'Accept the current legal documents to continue.', {
    details: [{ path: 'terms', message: 'the current version must be accepted' }],
  })

type LegalCall = { method: keyof LegalApi; args: unknown[] }

/** A legal API client whose every method is a stub the test configures; unconfigured methods reject. */
export function createFakeLegalApi(overrides: Partial<LegalApi> = {}) {
  const calls: LegalCall[] = []
  const refuse = (method: keyof LegalApi) => () => Promise.reject(new Error(`unexpected call: ${method}`))
  const methods: (keyof LegalApi)[] = ['requirements', 'status', 'accept']
  const api = {} as LegalApi
  for (const method of methods) {
    const impl = (overrides[method] ?? refuse(method)) as (...args: unknown[]) => Promise<unknown>
    ;(api as unknown as Record<string, unknown>)[method] = (...args: unknown[]) => {
      calls.push({ method, args })
      return impl(...args)
    }
  }
  return { api, calls }
}

export const unauthenticated = () => new ApiError(401, 'AUTHENTICATION_REQUIRED', 'Sign in to continue.')

/** A promise whose settlement the test controls, with the signal the call received. */
export function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

type Call = { method: keyof AuthApi; args: unknown[] }

/**
 * An API client whose every method is a stub the test configures. By default
 * every call rejects, so a test must say what it expects to be called.
 */
export function createFakeApi(overrides: Partial<AuthApi> = {}) {
  const calls: Call[] = []
  const refuse = (method: keyof AuthApi) => () => Promise.reject(new Error(`unexpected call: ${method}`))
  const methods: (keyof AuthApi)[] = [
    'registerStart',
    'registerResend',
    'registerComplete',
    'login',
    'me',
    'logout',
    'logoutAll',
    'forgotPassword',
    'resetPassword',
  ]
  const api = {} as AuthApi
  for (const method of methods) {
    const impl = (overrides[method] ?? refuse(method)) as (...args: unknown[]) => Promise<unknown>
    ;(api as unknown as Record<string, unknown>)[method] = (...args: unknown[]) => {
      calls.push({ method, args })
      return impl(...args)
    }
  }
  return { api, calls }
}

/** Resolves after pending microtasks and a macrotask, so awaited chains settle. */
export function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}
