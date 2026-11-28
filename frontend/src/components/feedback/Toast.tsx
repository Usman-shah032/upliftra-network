import type { ReactNode } from 'react'

type ToastVariant = 'info' | 'success' | 'warning' | 'danger'

type ToastProps = {
  variant?: ToastVariant
  title?: string
  message: ReactNode
  onClose?: () => void
}

const variantClasses: Record<ToastVariant, string> = {
  info: 'border-brand-600/20 bg-white text-brand-600',
  success: 'border-success-600/20 bg-white text-success-700',
  warning: 'border-warning-600/20 bg-white text-warning-700',
  danger: 'border-danger-600/20 bg-white text-danger-700',
}

const iconClasses: Record<ToastVariant, string> = {
  info: 'bg-brand-50 text-brand-600',
  success: 'bg-success-50 text-success-700',
  warning: 'bg-warning-50 text-warning-700',
  danger: 'bg-danger-50 text-danger-700',
}

const icons: Record<ToastVariant, string> = {
  info: 'i',
  success: '✓',
  warning: '!',
  danger: '×',
}

function Toast({
  variant = 'info',
  title,
  message,
  onClose,
}: ToastProps) {
  return (
    <div
      role="status"
      className={[
        'flex w-full max-w-sm items-start gap-3 rounded-xl border p-4',
        'shadow-[0_8px_24px_rgba(23,32,51,0.08)]',
        variantClasses[variant],
      ].join(' ')}
    >
      <span
        aria-hidden="true"
        className={[
          'flex h-8 w-8 shrink-0 items-center justify-center rounded-full',
          'text-sm font-bold',
          iconClasses[variant],
        ].join(' ')}
      >
        {icons[variant]}
      </span>

      <div className="min-w-0 flex-1">
        {title && (
          <p className="text-sm font-semibold text-ink">
            {title}
          </p>
        )}

        <div className="mt-1 text-sm leading-5 text-muted">
          {message}
        </div>
      </div>

      {onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label="Close notification"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-lg leading-none text-subtle transition hover:bg-canvas hover:text-ink"
        >
          ×
        </button>
      )}
    </div>
  )
}

export default Toast