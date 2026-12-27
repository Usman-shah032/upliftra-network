import { useCallback, useEffect, useRef, useState } from 'react'

import { isAbortError } from '../api/client.ts'
import { membersApi, type MembersApi } from './api.ts'
import type { MemberProfile } from './types.ts'

/**
 * One member's profile, loaded when the id changes and again on
 * `reload()`. Keyed by attempt like the legal requirements hook: only the
 * answer of the current attempt is applied. Nothing is cached across
 * mounts, so a profile that turned private is not shown from memory.
 */
export type MemberProfileState =
  | { status: 'loading'; profile: null }
  | { status: 'ready'; profile: MemberProfile }
  | { status: 'failed'; profile: null; error: unknown }

export function useMemberProfile(accountId: string, api: MembersApi = membersApi): MemberProfileState & { reload: () => void } {
  const [attempt, setAttempt] = useState(0)
  const [settled, setSettled] = useState<{ key: string; state: MemberProfileState } | null>(null)
  const controller = useRef<AbortController | null>(null)
  const key = `${accountId}#${attempt}`

  useEffect(() => {
    controller.current?.abort()
    const current = new AbortController()
    controller.current = current
    api
      .getProfile(accountId, current.signal)
      .then((profile) => {
        if (!current.signal.aborted) setSettled({ key, state: { status: 'ready', profile } })
      })
      .catch((error: unknown) => {
        if (isAbortError(error) || current.signal.aborted) return
        setSettled({ key, state: { status: 'failed', profile: null, error } })
      })
    return () => current.abort()
  }, [api, accountId, key])

  const reload = useCallback(() => setAttempt((count) => count + 1), [])

  const state: MemberProfileState = settled !== null && settled.key === key ? settled.state : { status: 'loading', profile: null }
  return { ...state, reload }
}
