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
    <section className="border-b border-line bg-white">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 sm:py-14 lg:px-8 lg:py-16">
        <div className="max-w-3xl">
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-brand-600">
              {eyebrow}
            </p>
            {badge && (
              <span className="rounded-full border border-brand-200 bg-brand-50 px-2.5 py-0.5 text-xs font-semibold text-brand-700">
                {badge}
              </span>
            )}
          </div>
          <h1 className="mt-3 text-3xl font-bold leading-tight tracking-tight text-navy-900 sm:text-4xl lg:text-5xl">
            {title}
          </h1>
          {description && (
            <p className="mt-4 text-base leading-7 text-muted sm:text-lg sm:leading-8">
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
