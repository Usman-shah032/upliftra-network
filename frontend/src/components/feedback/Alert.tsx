import type { HTMLAttributes, ReactNode } from 'react'
import { AlertTriangle, CircleCheck, CircleX, Info } from 'lucide-react'

type AlertVariant = 'info' | 'success' | 'warning' | 'danger'

type AlertProps = HTMLAttributes<HTMLDivElement> & {
  variant?: AlertVariant
  title?: string
  children: ReactNode
}

/* Surface, border and 700-shade text per status; icons carry the 600 shade. */
const variantClasses: Record<AlertVariant, string> = {
  info: 'border-brand-200 bg-brand-50 text-brand-700',
  success: 'border-success-600/20 bg-success-50 text-success-700',
  warning: 'border-warning-600/20 bg-warning-50 text-warning-700',
  danger: 'border-danger-600/20 bg-danger-50 text-danger-700',
}

const icons: Record<AlertVariant, typeof Info> = {
  info: Info,
  success: CircleCheck,
  warning: AlertTriangle,
  danger: CircleX,
}

function Alert({ variant = 'info', title, children, className = '', ...props }: AlertProps) {
  const Icon = icons[variant]

  return (
    <div
      role={variant === 'danger' ? 'alert' : 'status'}
      className={['flex gap-3 rounded-card border p-4', variantClasses[variant], className]
        .filter(Boolean)
        .join(' ')}
      {...props}
    >
      <Icon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />

      <div className="min-w-0">
        {title && <p className="text-label">{title}</p>}

        <div className={title ? 'mt-1 text-supporting' : 'text-supporting'}>{children}</div>
      </div>
    </div>
  )
}

export default Alert
