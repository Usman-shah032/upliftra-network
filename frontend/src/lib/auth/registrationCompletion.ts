import { GENERIC_ERROR_MESSAGE, describeAuthError } from './errors.ts'
import type { AuthStatus } from './state.ts'

/**
 * What happens after `POST /register/complete` succeeds. Registration never
 * creates a session, so the usual next step is the sign-in page. When
 * another account is signed in on this device, the person is shown the
 * confirmation and chooses: keep the current session, or sign out to sign
 * in with the new account. The existing session is never ended on its own.
 */
export type RegistrationNextStep = 'sign-in' | 'choose'

export function afterRegistration(status: AuthStatus): RegistrationNextStep {
  return status === 'authenticated' ? 'choose' : 'sign-in'
}

export type SwitchResult = { kind: 'signed-out' } | { kind: 'failed'; message: string }

/**
 * Ends the current session so the new account can be signed in. Never
 * throws: a failure comes back as a message for the page. The controller
 * clears the local session even when the request fails, so the page must
 * not offer "continue with the current account" after a failure.
 */
export async function switchToNewAccount(logout: () => Promise<void>): Promise<SwitchResult> {
  try {
    await logout()
    return { kind: 'signed-out' }
  } catch (error) {
    return { kind: 'failed', message: describeAuthError(error) ?? GENERIC_ERROR_MESSAGE }
  }
}
