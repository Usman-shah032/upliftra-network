import type { ReactNode } from 'react'

type FormFieldProps = {
  label: string
  htmlFor?: string
  required?: boolean
  error?: string
  hint?: string
  children: ReactNode
  className?: string
}

function FormField({
  label,
  htmlFor,
  required = false,
  error,
  hint,
  children,
  className = '',
}: FormFieldProps) {
  return (
    <div className={['space-y-2', className].filter(Boolean).join(' ')}>
      <label htmlFor={htmlFor} className="block text-label text-ink">
        {label}
        {required && (
          <span className="ml-1 text-danger-600" aria-hidden="true">
            *
          </span>
        )}
      </label>

      {children}

      {error ? (
        <p className="text-supporting text-danger-700" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="text-supporting text-muted">{hint}</p>
      ) : null}
    </div>
  )
}

export default FormField
