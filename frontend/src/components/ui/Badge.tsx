import type { HTMLAttributes, ReactNode } from 'react'

type BadgeVariant = 'default' | 'primary' | 'success' | 'warning' | 'danger' | 'info'

type BadgeProps = HTMLAttributes<HTMLSpanElement> & {
  children: ReactNode
  variant?: BadgeVariant
}

/**
 * Text colours are the 700 shades so a 12px label stays above 4.5:1 on its
 * tinted surface. `default` is the neutral category badge; the others are
 * for status, never for categories.
 */
const variantClasses: Record<BadgeVariant, string> = {
  default: 'border-line bg-canvas text-muted',
  primary: 'border-brand-200 bg-brand-50 text-brand-700',
  success: 'border-success-600/20 bg-success-50 text-success-700',
  warning: 'border-warning-600/20 bg-warning-50 text-warning-700',
  danger: 'border-danger-600/20 bg-danger-50 text-danger-700',
  info: 'border-line bg-surface text-brand-700',
}

function Badge({ children, variant = 'default', className = '', ...props }: BadgeProps) {
  return (
    <span
      className={[
        'inline-flex items-center rounded-full border px-2.5 py-1',
        'text-xs font-semibold leading-none',
        variantClasses[variant],
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...props}
    >
      {children}
    </span>
  )
}

export default Badge
