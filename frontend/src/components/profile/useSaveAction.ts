import { useCallback, useEffect, useRef, useState } from 'react'

import { isAbortError } from '../../lib/api/client.ts'
import { describeProfileError, profileFieldErrorsFrom, type ProfileFieldErrors } from '../../lib/profile/errors.ts'

export type SaveOutcome<T> = { ok: true; value: T } | { ok: false }

/**
 * The save flow every profile form shares: one request at a time, the
 * page-level message and the field messages from a failed answer, and
 * nothing applied after the form unmounted. The entered values are the
 * form's own state and are left exactly as they were when a save fails.
 */
export function useSaveAction(shownFields: readonly string[]) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string>()
  const [serverErrors, setServerErrors] = useState<ProfileFieldErrors>({})
  const mounted = useRef(true)
  const inFlight = useRef(false)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const run = useCallback(
    async <T>(action: () => Promise<T>): Promise<SaveOutcome<T>> => {
      if (inFlight.current) return { ok: false }
      inFlight.current = true
      setSaving(true)
      setError(undefined)
      setServerErrors({})
      try {
        const value = await action()
        return { ok: true, value }
      } catch (failure) {
        if (!isAbortError(failure) && mounted.current) {
          setServerErrors(profileFieldErrorsFrom(failure))
          setError(describeProfileError(failure, shownFields))
        }
        return { ok: false }
      } finally {
        inFlight.current = false
        if (mounted.current) setSaving(false)
      }
    },
    [shownFields],
  )

  const clear = useCallback(() => {
    setError(undefined)
    setServerErrors({})
  }, [])

  return { saving, error, serverErrors, run, clear, setError }
}
