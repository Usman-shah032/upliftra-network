import type { InputHTMLAttributes, ReactNode } from 'react'

type CheckboxProps = InputHTMLAttributes<HTMLInputElement> & {
  label?: ReactNode
  description?: ReactNode
  error?: string
}

function Checkbox({
  label,
  description,
  error,
  className = '',
  id,
  ...props
}: CheckboxProps) {
  const checkboxId = id ?? props.name

  return (
    <div>
      <label
        htmlFor={checkboxId}
        className="flex cursor-pointer items-start gap-3"
      >
        <input
          id={checkboxId}
          type="checkbox"
          aria-invalid={Boolean(error)}
          className={[
            'mt-0.5 h-4 w-4 shrink-0 appearance-none rounded border',
            'border-control-border bg-white',
            'checked:border-brand-600 checked:bg-brand-600',
            'focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30',
            'transition-[background-color,border-color] duration-150',
            'checked:after:block',
            'checked:after:ml-[5px] checked:after:mt-[2px]',
            'checked:after:h-[7px] checked:after:w-[4px]',
            'checked:after:rotate-45',
            'checked:after:border-b-2 checked:after:border-r-2',
            'checked:after:border-white',
            'disabled:cursor-not-allowed disabled:opacity-60',
            className,
          ]
            .filter(Boolean)
            .join(' ')}
          {...props}
        />

        <span className="min-w-0">
          {label && (
            <span className="block text-supporting font-medium text-ink">
              {label}
            </span>
          )}

          {description && (
            <span className="mt-1 block text-supporting text-muted">
              {description}
            </span>
          )}
        </span>
      </label>

      {error && (
        <p className="mt-2 text-sm text-danger-700">
          {error}
        </p>
      )}
    </div>
  )
}

export default Checkbox