import { useEffect } from 'react'
import { site } from '../config/site'

/**
 * Sets the document title and meta description for a page.
 * Usage: usePageMeta('Opportunities', 'Browse jobs, internships ...')
 */
export function usePageMeta(title?: string, description?: string) {
  useEffect(() => {
    document.title = title ? `${title} | ${site.name}` : site.name

    if (description) {
      let tag = document.querySelector<HTMLMetaElement>(
        'meta[name="description"]',
      )
      if (!tag) {
        tag = document.createElement('meta')
        tag.name = 'description'
        document.head.appendChild(tag)
      }
      tag.content = description
    }
  }, [title, description])
}
