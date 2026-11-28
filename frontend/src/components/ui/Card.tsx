import type { HTMLAttributes, ReactNode } from 'react'

type CardProps = HTMLAttributes<HTMLDivElement> & {
  children: ReactNode
  /** Interactive card: border and shadow respond to hover. Informational cards stay still. */
  hover?: boolean
  padding?: 'none' | 'sm' | 'md' | 'lg'
}

const paddingClasses = {
  none: 'p-0',
  sm: 'p-4',
  md: 'card-pad',
  lg: 'p-6 sm:p-8',
}

function Card({ children, hover = false, padding = 'md', className = '', ...props }: CardProps) {
  return (
    <div
      className={[
        'rounded-card border border-line bg-surface shadow-card',
        paddingClasses[padding],
        hover
          ? 'transition-[border-color,box-shadow] duration-200 hover:border-brand-200 hover:shadow-float'
          : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...props}
    >
      {children}
    </div>
  )
}

export default Card
