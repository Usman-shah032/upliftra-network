import { useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react'

import { authApi, type AuthApi } from './api.ts'
import { AuthContext, type AuthContextValue } from './context.ts'
import { createAuthController } from './controller.ts'

/**
 * One authentication state for the whole app. The session itself lives in
 * an HttpOnly cookie the backend sets; the frontend only ever holds the
 * account and session summary that `GET /me` and `POST /login` return.
 * Nothing here touches localStorage or sessionStorage. The transitions
 * live in controller.ts; this component only subscribes to them.
 */

type AuthProviderProps = {
  children: ReactNode
  /** Replaced in tests; the application passes nothing and uses the real client. */
  api?: AuthApi
}

export function AuthProvider({ children, api = authApi }: AuthProviderProps) {
  const controller = useMemo(() => createAuthController(api), [api])
  const state = useSyncExternalStore(controller.subscribe, controller.getState, controller.getState)

  // One restore per mounted provider. StrictMode runs the effect twice in
  // development: the first restore is cancelled by dispose() and the
  // second one is the one whose answer is applied.
  useEffect(() => {
    void controller.restore()
    return () => controller.dispose()
  }, [controller])

  const value = useMemo<AuthContextValue>(
    () => ({
      ...state,
      initialising: state.status === 'loading',
      login: controller.login,
      logout: controller.logout,
      logoutAll: controller.logoutAll,
      refresh: controller.restore,
      markSignedOut: controller.markSignedOut,
      updateAccount: controller.updateAccount,
      acceptLegal: controller.acceptLegal,
      markLegalAcceptanceRequired: controller.markLegalAcceptanceRequired,
    }),
    [state, controller],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
