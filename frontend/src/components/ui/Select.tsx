import type { SelectHTMLAttributes, ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'

import { fieldClasses, fieldErrorClasses } from './fieldStyles'

type SelectOption = {
  value: string
  label: string
  disabled?: boolean
}

type SelectProps = SelectHTMLAttributes<HTMLSelectElement> & {
  label?: string
  error?: string
  hint?: string
  options: SelectOption[]
  placeholder?: string
  startIcon?: ReactNode
}

function Select({
  label,
  error,
  hint,
  options,
  placeholder,
  startIcon,
  className = '',
  id,
  name,
  ...props
}: SelectProps) {
  const selectId = id ?? name

  return (
    <div className="w-full">
      {label && (
        <label htmlFor={selectId} className="mb-2 block text-label text-ink">
          {label}
        </label>
      )}

      <div className="relative">
        {startIcon && (
          <div className="pointer-events-none absolute inset-y-0 left-0 z-10 flex items-center pl-4 text-subtle">
            {startIcon}
          </div>
        )}

        <select
          id={selectId}
          name={name}
          aria-invalid={Boolean(error)}
          aria-describedby={
            error ? `${selectId}-error` : hint ? `${selectId}-hint` : undefined
          }
          className={[
            fieldClasses,
            'appearance-none px-4 pr-11',
            error ? fieldErrorClasses : 'border-control-border',
            startIcon ? 'pl-11' : '',
            className,
          ]
            .filter(Boolean)
            .join(' ')}
          {...props}
        >
          {placeholder && (
            <option value="" disabled>
              {placeholder}
            </option>
          )}

          {options.map((option) => (
            <option key={option.value} value={option.value} disabled={option.disabled}>
              {option.label}
            </option>
          ))}
        </select>

        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-4 text-subtle"
        >
          <ChevronDown className="h-4 w-4" />
        </div>
      </div>

      {error && (
        <p id={`${selectId}-error`} className="mt-2 text-supporting text-danger-700">
          {error}
        </p>
      )}

      {!error && hint && (
        <p id={`${selectId}-hint`} className="mt-2 text-supporting text-muted">
          {hint}
        </p>
      )}
    </div>
  )
}

export default Select
