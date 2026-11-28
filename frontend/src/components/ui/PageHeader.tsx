import type { ReactNode } from 'react'

type PageHeaderProps = {
  eyebrow: string
  title: string
  description?: string
  /** Short status label shown beside the eyebrow, for example "Draft". */
  badge?: string
  /** Optional actions rendered under the description. */
  children?: ReactNode
}

/**
 * Standard header for secondary public pages (Contact, FAQ, legal pages).
 * Uses the design tokens so every page shares the same hierarchy.
 */
function PageHeader({ eyebrow, title, description, badge, children }: PageHeaderProps) {
  return (
    <section className="border-b border-line bg-surface">
      <div className="container-page section-y-sm">
        <div className="max-w-3xl">
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-eyebrow text-brand-600">{eyebrow}</p>
            {badge && (
              <span className="rounded-full border border-brand-200 bg-brand-50 px-2.5 py-0.5 text-xs font-semibold text-brand-700">
                {badge}
              </span>
            )}
          </div>
          <h1 className="mt-3 text-title text-navy-900">{title}</h1>
          {description && (
            <p className="mt-4 container-reading text-body text-muted sm:text-body-lg">
              {description}
            </p>
          )}
          {children && <div className="mt-6 flex flex-wrap gap-3">{children}</div>}
        </div>
      </div>
    </section>
  )
}

export default PageHeader
