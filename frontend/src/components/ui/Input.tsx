import type { InputHTMLAttributes, ReactNode } from 'react'

import { fieldClasses, fieldErrorClasses } from './fieldStyles'

type InputProps = InputHTMLAttributes<HTMLInputElement> & {
  label?: string
  error?: string
  hint?: string
  startIcon?: ReactNode
  endIcon?: ReactNode
  /** Interactive control at the end of the field, such as a password visibility toggle. */
  endAction?: ReactNode
}

function Input({
  label,
  error,
  hint,
  startIcon,
  endIcon,
  endAction,
  className = '',
  id,
  ...props
}: InputProps) {
  const inputId = id ?? props.name

  return (
    <div className="w-full">
      {label && (
        <label htmlFor={inputId} className="mb-2 block text-label text-ink">
          {label}
        </label>
      )}

      <div className="relative">
        {startIcon && (
          <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-4 text-subtle">
            {startIcon}
          </div>
        )}

        <input
          id={inputId}
          aria-invalid={Boolean(error)}
          aria-describedby={
            error ? `${inputId}-error` : hint ? `${inputId}-hint` : undefined
          }
          className={[
            fieldClasses,
            'px-4',
            error ? fieldErrorClasses : 'border-control-border',
            startIcon ? 'pl-11' : '',
            endIcon ? 'pr-11' : '',
            endAction ? 'pr-14' : '',
            className,
          ]
            .filter(Boolean)
            .join(' ')}
          {...props}
        />

        {endIcon && (
          <div className="absolute inset-y-0 right-0 flex items-center pr-4 text-subtle">
            {endIcon}
          </div>
        )}

        {endAction && (
          <div className="absolute inset-y-0 right-0.5 flex items-center">{endAction}</div>
        )}
      </div>

      {error && (
        <p id={`${inputId}-error`} className="mt-2 text-supporting text-danger-700">
          {error}
        </p>
      )}

      {!error && hint && (
        <p id={`${inputId}-hint`} className="mt-2 text-supporting text-muted">
          {hint}
        </p>
      )}
    </div>
  )
}

export default Input
