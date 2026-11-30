import { useEffect, useState } from 'react'
import { useNavigation } from 'react-router-dom'

/** How long a client-side navigation may take before feedback is shown. */
const SHOW_AFTER_MS = 150

/**
 * True while a client-side navigation has been loading a lazy route module
 * for longer than a short grace period. The grace period keeps the
 * indicator (and its screen-reader announcement) from flashing on the
 * usual cached navigation, which completes in a few milliseconds; it never
 * delays the page itself.
 */
export function useRoutePending(): boolean {
  const navigation = useNavigation()
  const loading = navigation.state === 'loading'
  const [pending, setPending] = useState(false)

  useEffect(() => {
    if (!loading) {
      return
    }
    const timer = window.setTimeout(() => setPending(true), SHOW_AFTER_MS)
    return () => window.clearTimeout(timer)
  }, [loading])

  // Clear immediately when the navigation finishes. Tracked during render
  // so no extra effect pass is needed.
  if (!loading && pending) {
    setPending(false)
  }

  return loading && pending
}
