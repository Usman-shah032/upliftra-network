import type { ButtonHTMLAttributes, ReactNode } from 'react'

type IconButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  icon: ReactNode
  label: string
  size?: 'sm' | 'md' | 'lg'
  variant?: 'default' | 'ghost' | 'danger'
}

/* 36px compact, 40px default, 44px touch-first. */
const sizeClasses = {
  sm: 'h-9 w-9',
  md: 'h-10 w-10',
  lg: 'h-11 w-11',
}

const variantClasses = {
  default:
    'border border-control-border bg-surface text-ink hover:border-brand-600 hover:text-brand-600 active:bg-brand-50',
  ghost: 'border border-transparent bg-transparent text-muted hover:bg-canvas hover:text-ink',
  danger: 'border border-transparent bg-danger-50 text-danger-700 hover:bg-danger-600/15',
}

function IconButton({
  icon,
  label,
  size = 'md',
  variant = 'default',
  className = '',
  type = 'button',
  ...props
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={[
        'inline-flex shrink-0 items-center justify-center rounded-control',
        'transition-[background-color,border-color,color] duration-150',
        'focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30',
        'disabled:cursor-not-allowed disabled:border-line disabled:bg-canvas disabled:text-muted',
        sizeClasses[size],
        variantClasses[variant],
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...props}
    >
      {icon}
    </button>
  )
}

export default IconButton
