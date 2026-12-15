import type { ReactNode } from 'react'
import { Pencil, Trash2 } from 'lucide-react'

import IconButton from '../ui/IconButton'

type RecordCardProps = {
  title: string
  subtitle?: string
  meta?: string
  badge?: ReactNode
  description?: string | null
  onEdit: () => void
  onDelete: () => void
  /** Disables both actions while another change in the section is in flight. */
  disabled?: boolean
  editLabel: string
  deleteLabel: string
}

/** One stored record in a section list, with its edit and delete actions. */
function RecordCard({ title, subtitle, meta, badge, description, onEdit, onDelete, disabled = false, editLabel, deleteLabel }: RecordCardProps) {
  return (
    <li className="rounded-card border border-line bg-surface p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-subheading text-ink">{title}</h3>
            {badge}
          </div>
          {subtitle && <p className="mt-0.5 text-supporting text-ink">{subtitle}</p>}
          {meta && <p className="mt-1 text-meta text-subtle">{meta}</p>}
          {description && <p className="mt-3 whitespace-pre-line text-supporting text-muted">{description}</p>}
        </div>
        <div className="flex shrink-0 gap-2">
          <IconButton icon={<Pencil className="h-4 w-4" aria-hidden="true" />} label={editLabel} size="sm" onClick={onEdit} disabled={disabled} />
          <IconButton
            icon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
            label={deleteLabel}
            size="sm"
            variant="danger"
            onClick={onDelete}
            disabled={disabled}
          />
        </div>
      </div>
    </li>
  )
}

export default RecordCard
