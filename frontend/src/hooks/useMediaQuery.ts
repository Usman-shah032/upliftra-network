import { useSyncExternalStore } from 'react'

/**
 * Tracks a CSS media query at runtime. The first client render already
 * reflects the real match, listeners are removed on unmount, and a change
 * in the preference or viewport re-renders the caller.
 */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const list = window.matchMedia(query)
      list.addEventListener('change', onChange)
      return () => list.removeEventListener('change', onChange)
    },
    () => window.matchMedia(query).matches,
    () => false,
  )
}
