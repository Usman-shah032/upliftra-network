import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

import { buttonClassName, type ButtonSize, type ButtonVariant } from './buttonStyles'

type ButtonLinkProps = {
  to: string
  children: ReactNode
  variant?: ButtonVariant
  size?: ButtonSize
  external?: boolean
  className?: string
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
  const classes = buttonClassName(variant, size, className)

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
