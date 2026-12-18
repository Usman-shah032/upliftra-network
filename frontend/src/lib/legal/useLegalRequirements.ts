import { useCallback, useEffect, useRef, useState } from 'react'

import { isAbortError } from '../api/client.ts'
import { legalApi, type LegalApi } from './api.ts'
import type { LegalRequirements } from './types.ts'

/**
 * The current legal requirements, loaded from the backend when the
 * component mounts and again on `reload()`. A form built from them always
 * declares the versions the backend requires right now; when the backend
 * answers 409 to a stale declaration the page calls `reload()` and shows
 * the documents again. Nothing is cached across mounts on purpose.
 */
export type LegalRequirementsState =
  | { status: 'loading'; requirements: null }
  | { status: 'ready'; requirements: LegalRequirements }
  | { status: 'failed'; requirements: null; error: unknown }

export function useLegalRequirements(api: LegalApi = legalApi): LegalRequirementsState & { reload: () => void } {
  // The state is keyed by attempt: `reload()` starts a new attempt, whose
  // answer is the only one applied, and the loading state is derived rather
  // than set inside the effect (an answer for an older attempt is ignored).
  const [attempt, setAttempt] = useState(0)
  const [settled, setSettled] = useState<{ attempt: number; state: LegalRequirementsState } | null>(null)
  const controller = useRef<AbortController | null>(null)

  useEffect(() => {
    controller.current?.abort()
    const current = new AbortController()
    controller.current = current
    api
      .requirements(current.signal)
      .then((requirements) => {
        if (!current.signal.aborted) setSettled({ attempt, state: { status: 'ready', requirements } })
      })
      .catch((error: unknown) => {
        if (isAbortError(error) || current.signal.aborted) return
        setSettled({ attempt, state: { status: 'failed', requirements: null, error } })
      })
    return () => current.abort()
  }, [api, attempt])

  const reload = useCallback(() => setAttempt((count) => count + 1), [])

  const state: LegalRequirementsState = settled !== null && settled.attempt === attempt ? settled.state : { status: 'loading', requirements: null }
  return { ...state, reload }
}
