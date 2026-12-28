import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'

import Badge from '../ui/Badge'
import type { CategoryModule } from '../../lib/profile/dashboard.ts'

type ModuleCardsProps = {
  modules: readonly CategoryModule[]
}

/** The modules of a member category: a link for what exists, a dashed "Planned" card for what does not; never a count or activity. */
function ModuleCards({ modules }: ModuleCardsProps) {
  return (
    <ul className="space-y-3">
      {modules.map((module) =>
        module.status === 'available' ? (
          <li key={module.title}>
            <Link
              to={module.to}
              className="flex items-center gap-4 rounded-card border border-line bg-surface p-4 transition-[border-color,box-shadow] duration-200 hover:border-brand-200 hover:shadow-float focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-label text-ink">{module.title}</p>
                  <Badge variant="success">Available</Badge>
                </div>
                <p className="mt-1 text-supporting text-muted">{module.description}</p>
              </div>
              <ArrowRight className="h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
            </Link>
          </li>
        ) : (
          <li key={module.title} className="rounded-card border border-dashed border-line-strong bg-surface p-4">
            <div className="flex items-start justify-between gap-3">
              <p className="text-label text-ink">{module.title}</p>
              <Badge>Planned</Badge>
            </div>
            <p className="mt-1 text-supporting text-muted">{module.description}</p>
          </li>
        ),
      )}
    </ul>
  )
}

export default ModuleCards
