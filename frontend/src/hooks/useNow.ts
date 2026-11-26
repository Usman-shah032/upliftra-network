import { useSyncExternalStore } from 'react'

const MINUTE = 60_000

function subscribe(onChange: () => void) {
  const id = window.setInterval(onChange, MINUTE)
  return () => window.clearInterval(id)
}

// Snapshot is rounded to the minute so it stays stable between renders.
function getSnapshot() {
  return Math.floor(Date.now() / MINUTE) * MINUTE
}

function getServerSnapshot() {
  return 0
}

/**
 * Current time in milliseconds, refreshed once a minute.
 * Safe to call during render (unlike Date.now()).
 */
export function useNow(): number {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}
