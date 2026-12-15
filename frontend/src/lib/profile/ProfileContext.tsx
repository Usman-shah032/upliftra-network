import { useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react'

import { useAuth } from '../auth/useAuth.ts'
import { profileApi, type ProfileApi } from './api.ts'
import { ProfileContext, type ProfileContextValue } from './context.ts'
import { createProfileController } from './controller.ts'

/**
 * One profile state for the signed-in account. The controller is created
 * per account id: when the account changes or the session ends, the old
 * controller is disposed and its data is gone with it, so nothing private
 * ever carries over. Nothing here touches localStorage or sessionStorage.
 */

type ProfileProviderProps = {
  children: ReactNode
  /** Replaced in tests; the application passes nothing and uses the real client. */
  api?: ProfileApi
}

export function ProfileProvider({ children, api = profileApi }: ProfileProviderProps) {
  const { status, account, markSignedOut } = useAuth()
  const accountId = status === 'authenticated' ? account.id : null

  // `accountId` is a deliberate dependency: a new account gets a new
  // controller, which is what isolates one person's profile from the next.
  const controller = useMemo(
    () => createProfileController(api, { onSessionEnded: markSignedOut }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [api, markSignedOut, accountId],
  )
  const state = useSyncExternalStore(controller.subscribe, controller.getState, controller.getState)

  useEffect(() => {
    if (accountId !== null) void controller.load()
    return () => controller.dispose()
  }, [controller, accountId])

  const value = useMemo<ProfileContextValue>(
    () => ({
      ...state,
      load: controller.load,
      updateHead: controller.updateHead,
      addEducation: controller.addEducation,
      updateEducation: controller.updateEducation,
      removeEducation: controller.removeEducation,
      addExperience: controller.addExperience,
      updateExperience: controller.updateExperience,
      removeExperience: controller.removeExperience,
      replaceSkills: controller.replaceSkills,
      addAchievement: controller.addAchievement,
      updateAchievement: controller.updateAchievement,
      removeAchievement: controller.removeAchievement,
      reset: controller.reset,
    }),
    [state, controller],
  )

  return <ProfileContext.Provider value={value}>{children}</ProfileContext.Provider>
}
