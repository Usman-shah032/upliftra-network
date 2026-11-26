import { useEffect } from 'react'
import { site } from '../config/site'

/**
 * Sets the document title and meta description for a page.
 * Usage: usePageMeta('Opportunities', 'Browse jobs, internships ...')
 *
 * Every routed page should call this, otherwise the title and description
 * left behind by the previous page stay in place. When no description is
 * given the site-wide description is restored for the same reason.
 */
export function usePageMeta(title?: string, description?: string) {
  useEffect(() => {
    document.title = title ? `${title} | ${site.name}` : site.name

    let tag = document.querySelector<HTMLMetaElement>(
      'meta[name="description"]',
    )
    if (!tag) {
      tag = document.createElement('meta')
      tag.name = 'description'
      document.head.appendChild(tag)
    }
    tag.content = description ?? site.description
  }, [title, description])
}
