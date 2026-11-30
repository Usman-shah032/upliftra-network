import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'

/**
 * Scrolls to the top on every route change, or to the element matching the
 * URL hash (for example /#faq) when one is present.
 *
 * Query-string changes on the same page (a homepage search, a filter, an
 * opened detail) deliberately do not scroll: the pages that need it
 * scroll themselves.
 *
 * Route modules load lazily, so on a direct visit with a hash the target
 * may not exist yet when this effect first runs. In that case the page
 * starts at the top and the anchor is scrolled to as soon as it appears.
 */
function ScrollToTop() {
  const { pathname, hash } = useLocation()

  useEffect(() => {
    if (!hash) {
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' })
      return
    }

    const id = hash.slice(1)
    const target = document.getElementById(id)
    if (target) {
      target.scrollIntoView({ block: 'start' })
      return
    }

    window.scrollTo({ top: 0, left: 0, behavior: 'auto' })
    const observer = new MutationObserver(() => {
      const element = document.getElementById(id)
      if (element) {
        observer.disconnect()
        element.scrollIntoView({ block: 'start' })
      }
    })
    observer.observe(document.body, { childList: true, subtree: true })
    return () => observer.disconnect()
  }, [pathname, hash])

  return null
}

export default ScrollToTop
