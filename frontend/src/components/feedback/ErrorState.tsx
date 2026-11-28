import type { ReactNode } from 'react'
import { AlertTriangle } from 'lucide-react'

type ErrorStateProps = {
  title?: string
  description?: string
  icon?: ReactNode
  action?: ReactNode
}

function ErrorState({
  title = 'Something went wrong',
  description = 'We could not load this content. Please try again.',
  icon,
  action,
}: ErrorStateProps) {
  return (
    <div className="flex min-h-60 flex-col items-center justify-center rounded-card border border-danger-600/20 bg-surface px-6 py-12 text-center">
      <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-card bg-danger-50 text-danger-600">
        {icon ?? <AlertTriangle className="h-6 w-6" aria-hidden="true" />}
      </div>

      <h3 className="text-subheading text-ink">{title}</h3>

      <p className="mt-2 max-w-md text-supporting text-muted">{description}</p>

      {action && <div className="mt-6">{action}</div>}
    </div>
  )
}

export default ErrorState
