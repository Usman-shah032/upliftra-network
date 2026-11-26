import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

type Variant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'inverse'
type Size = 'md' | 'lg'

type ButtonLinkProps = {
  to: string
  children: ReactNode
  variant?: Variant
  size?: Size
  external?: boolean
  className?: string
}

const variantClasses: Record<Variant, string> = {
  primary:
    'bg-brand-600 text-white shadow-[0_8px_20px_rgba(23,105,224,0.22)] hover:bg-brand-700 focus-visible:ring-brand-600/30',
  secondary:
    'bg-navy-900 text-white hover:bg-navy-800 focus-visible:ring-navy-900/30',
  outline:
    'border border-line bg-surface text-ink hover:border-brand-600 hover:text-brand-600 focus-visible:ring-brand-600/20',
  ghost:
    'bg-transparent text-ink hover:bg-canvas hover:text-brand-600 focus-visible:ring-brand-600/20',
  inverse:
    'bg-white text-navy-900 hover:bg-brand-50 focus-visible:ring-white/40',
}

const sizeClasses: Record<Size, string> = {
  md: 'h-11 px-5 text-sm',
  lg: 'h-12 px-6 text-sm sm:text-base',
}

/**
 * Link styled like the Button component. Use for navigation actions so the
 * whole site shares one button language.
 */
function ButtonLink({
  to,
  children,
  variant = 'primary',
  size = 'md',
  external = false,
  className = '',
}: ButtonLinkProps) {
  const classes = [
    'inline-flex items-center justify-center gap-2 rounded-xl font-semibold',
    'transition-all duration-200 hover:-translate-y-0.5 active:translate-y-0',
    'focus-visible:outline-none focus-visible:ring-4',
    variantClasses[variant],
    sizeClasses[size],
    className,
  ]
    .filter(Boolean)
    .join(' ')

  if (external) {
    return (
      <a href={to} target="_blank" rel="noopener noreferrer" className={classes}>
        {children}
      </a>
    )
  }

  return (
    <Link to={to} className={classes}>
      {children}
    </Link>
  )
}

export default ButtonLink
