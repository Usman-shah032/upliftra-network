import { createContext } from 'react'

import type { ProfileController } from './controller.ts'
import type { ProfileState } from './state.ts'

/** The profile state plus the controller's operations, for `useProfile()`. */
export type ProfileContextValue = ProfileState & Omit<ProfileController, 'getState' | 'subscribe' | 'detach'>

export const ProfileContext = createContext<ProfileContextValue | null>(null)
