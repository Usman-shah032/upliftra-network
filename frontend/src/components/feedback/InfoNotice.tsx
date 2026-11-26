import type { ReactNode } from 'react'
import { Info } from 'lucide-react'

type InfoNoticeProps = {
  title: string
  children: ReactNode
  className?: string
}

/**
 * Highlighted note for page-level status information, such as a draft
 * warning on the legal pages or the contact page's availability note.
 * Announced as a note, not an alert, because it is static information.
 */
function InfoNotice({ title, children, className = '' }: InfoNoticeProps) {
  return (
    <div
      role="note"
      className={[
        'flex gap-3 rounded-2xl border border-brand-200 bg-brand-50 p-4 sm:p-5',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <span
        aria-hidden="true"
        className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white text-brand-600"
      >
        <Info className="h-4 w-4" />
      </span>
      <div className="min-w-0 text-sm leading-6 text-navy-900">
        <p className="font-semibold">{title}</p>
        <div className="mt-1 text-muted">{children}</div>
      </div>
    </div>
  )
}

export default InfoNotice
