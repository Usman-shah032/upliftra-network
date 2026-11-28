import type { ReactNode } from 'react'

type EmptyStateProps = {
  title: string
  description?: string
  icon?: ReactNode
  action?: ReactNode
}

function EmptyState({ title, description, icon, action }: EmptyStateProps) {
  return (
    <div className="flex min-h-60 flex-col items-center justify-center rounded-card border border-dashed border-line-strong bg-surface px-6 py-12 text-center">
      {icon && (
        <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-card bg-canvas text-subtle">
          {icon}
        </div>
      )}

      <h3 className="text-subheading text-ink">{title}</h3>

      {description && (
        <p className="mt-2 max-w-md text-supporting text-muted">{description}</p>
      )}

      {action && <div className="mt-6">{action}</div>}
    </div>
  )
}

export default EmptyState
