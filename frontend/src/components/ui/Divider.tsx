import type { HTMLAttributes, ReactNode } from 'react'

type DividerProps = HTMLAttributes<HTMLDivElement> & {
  label?: ReactNode
  orientation?: 'horizontal' | 'vertical'
}

function Divider({
  label,
  orientation = 'horizontal',
  className = '',
  ...props
}: DividerProps) {
  if (orientation === 'vertical') {
    return (
      <div
        role="separator"
        aria-orientation="vertical"
        className={[
          'h-full w-px bg-line',
          className,
        ]
          .filter(Boolean)
          .join(' ')}
        {...props}
      />
    )
  }

  if (!label) {
    return (
      <div
        role="separator"
        aria-orientation="horizontal"
        className={[
          'h-px w-full bg-line',
          className,
        ]
          .filter(Boolean)
          .join(' ')}
        {...props}
      />
    )
  }

  return (
    <div
      role="separator"
      aria-orientation="horizontal"
      className={[
        'flex w-full items-center gap-4',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...props}
    >
      <span className="h-px flex-1 bg-line" />

      <span className="shrink-0 text-xs font-medium text-subtle">
        {label}
      </span>

      <span className="h-px flex-1 bg-line" />
    </div>
  )
}

export default Divider