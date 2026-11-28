import type {
  TextareaHTMLAttributes,
} from 'react'

type TextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement> & {
  label?: string
  error?: string
  hint?: string
}

function Textarea({
  label,
  error,
  hint,
  className = '',
  id,
  name,
  ...props
}: TextareaProps) {
  const textareaId = id ?? name

  return (
    <div className="w-full">
      {label && (
        <label
          htmlFor={textareaId}
          className="mb-2 block text-sm font-semibold text-ink"
        >
          {label}
        </label>
      )}

      <textarea
        id={textareaId}
        name={name}
        aria-invalid={Boolean(error)}
        aria-describedby={
          error
            ? `${textareaId}-error`
            : hint
              ? `${textareaId}-hint`
              : undefined
        }
        className={[
          'min-h-32 w-full resize-y rounded-xl border bg-white px-4 py-3',
          'text-sm leading-6 text-ink',
          'placeholder:text-subtle',
          'transition-[border-color,box-shadow] duration-150',
          'focus:border-brand-600 focus:ring-4 focus:ring-brand-600/10',
          'disabled:cursor-not-allowed disabled:bg-canvas disabled:opacity-70',
          error
            ? 'border-danger-600 focus:border-danger-600 focus:ring-danger-600/10'
            : 'border-control-border',
          className,
        ]
          .filter(Boolean)
          .join(' ')}
        {...props}
      />

      {error && (
        <p
          id={`${textareaId}-error`}
          className="mt-2 text-sm text-danger-700"
        >
          {error}
        </p>
      )}

      {!error && hint && (
        <p
          id={`${textareaId}-hint`}
          className="mt-2 text-sm text-muted"
        >
          {hint}
        </p>
      )}
    </div>
  )
}

export default Textarea