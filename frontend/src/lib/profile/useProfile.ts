import { useContext } from 'react'

import { ProfileContext, type ProfileContextValue } from './context.ts'

export function useProfile(): ProfileContextValue {
  const value = useContext(ProfileContext)
  if (value === null) {
    throw new Error('useProfile must be used inside <ProfileProvider>.')
  }
  return value
}
