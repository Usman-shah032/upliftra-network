import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

import { clearFragment, readFragmentToken, type FragmentToken } from './fragmentToken.ts'

/**
 * Reads the e-mailed token from the URL fragment exactly once, before the
 * first paint, and removes it from the address bar and the history entry.
 * The token lives in component state only and is sent nowhere until the
 * page submits it.
 *
 * The browser URL is cleaned synchronously; the router's own copy of the
 * location is then brought in line with one replace navigation, so no
 * `useLocation()` consumer (ScrollToTop, for one) keeps seeing the token.
 */
export function useFragmentToken(): FragmentToken {
  const [result] = useState<FragmentToken>(() => {
    const parsed = readFragmentToken(window.location.hash)
    clearFragment(window.history, window.location)
    return parsed
  })
  const location = useLocation()
  const navigate = useNavigate()

  useEffect(() => {
    if (location.hash.length > 0) {
      navigate(`${location.pathname}${location.search}`, { replace: true })
    }
  }, [location.hash, location.pathname, location.search, navigate])

  return result
}
