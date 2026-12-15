import { CircleCheck, Circle } from 'lucide-react'
import { Link } from 'react-router-dom'

import ProgressBar from '../ui/ProgressBar'
import { SECTION_LABELS } from '../../lib/profile/display.ts'
import { SECTION_TABS } from '../../lib/profile/dashboard.ts'
import type { ProfileCompletion } from '../../lib/profile/types.ts'

type CompletionCardProps = {
  completion: ProfileCompletion
  /** Link each missing section to its editor tab (the dashboard does; the editor's own overview switches tabs instead). */
  onSelectSection?: (tab: string) => void
  linkToEditor?: boolean
  /** The completion may lag behind the records after a failed refresh. */
  stale?: boolean
  className?: string
}

/**
 * The completion summary exactly as the backend computed it: the
 * percentage, and each weighted section marked complete or missing.
 * Nothing is recalculated here.
 */
function CompletionCard({ completion, onSelectSection, linkToEditor = false, stale = false, className = '' }: CompletionCardProps) {
  return (
    <div className={['rounded-card border border-line bg-surface p-5 sm:p-6', className].filter(Boolean).join(' ')}>
      <ProgressBar value={completion.percent} label="Profile completion" showValue size="md" />
      {stale && <p className="mt-2 text-caption text-warning-700">The summary could not be refreshed and may be out of date.</p>}
      <ul className="mt-5 grid gap-2 sm:grid-cols-2">
        {completion.sections.map((section) => {
          const label = SECTION_LABELS[section.key]
          const content = (
            <>
              {section.complete ? (
                <CircleCheck className="h-4 w-4 shrink-0 text-success-600" aria-hidden="true" />
              ) : (
                <Circle className="h-4 w-4 shrink-0 text-subtle" aria-hidden="true" />
              )}
              <span className={section.complete ? 'text-ink' : 'text-muted'}>{label}</span>
              <span className="ml-auto text-meta text-subtle">{section.weight}%</span>
              <span className="sr-only">{section.complete ? ', complete' : ', missing'}</span>
            </>
          )
          const classes = 'flex min-h-10 items-center gap-2 rounded-control px-2 text-supporting'
          if (section.complete) {
            return (
              <li key={section.key} className={classes}>
                {content}
              </li>
            )
          }
          if (linkToEditor) {
            return (
              <li key={section.key}>
                <Link
                  to={`/portal/profile?tab=${SECTION_TABS[section.key]}`}
                  className={`${classes} w-full hover:bg-canvas focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30`}
                >
                  {content}
                </Link>
              </li>
            )
          }
          if (onSelectSection) {
            return (
              <li key={section.key}>
                <button
                  type="button"
                  onClick={() => onSelectSection(SECTION_TABS[section.key])}
                  className={`${classes} w-full text-left hover:bg-canvas focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30`}
                >
                  {content}
                </button>
              </li>
            )
          }
          return (
            <li key={section.key} className={classes}>
              {content}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

export default CompletionCard
