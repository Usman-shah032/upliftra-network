import { ArrowRight, MapPin } from 'lucide-react'
import { Link } from 'react-router-dom'

import type { Opportunity } from '../../types/content'
import { opportunities, opportunityCategories } from '../../data/opportunities'
import { buildSearchUrl } from '../../lib/search'
import ButtonLink from '../ui/ButtonLink'
import SectionHeading from './SectionHeading'

/**
 * One pathway per category, the first listed in the shared data for each,
 * so the selection is deterministic and covers every category without any
 * invented popularity or ranking signal.
 */
const featured: Opportunity[] = opportunityCategories
  .map((category) => opportunities.find((item) => item.category === category))
  .filter((item): item is Opportunity => item !== undefined)

function FeaturedOpportunitiesSection() {
  return (
    <section className="bg-white" aria-labelledby="featured-pathways-heading">
      <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 sm:py-16 lg:px-8 lg:py-20">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <SectionHeading
            eyebrow="Career pathways"
            title="Explore career pathways."
            description="Informational pathways across jobs, internships, scholarships, fellowships, workshops and competitions: what each path involves, who it suits and the skills that help. They are not live vacancies or open applications."
          />
          <ButtonLink to="/opportunities" variant="outline" className="shrink-0">
            Browse all {opportunities.length} pathways
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </ButtonLink>
        </div>

        <h2 id="featured-pathways-heading" className="sr-only">
          Featured career pathways
        </h2>

        <ul className="mt-10 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {featured.map((item) => (
            <li key={item.id}>
              <Link
                to={buildSearchUrl('/opportunities', { item: item.id })}
                className="flex h-full flex-col rounded-2xl border border-line bg-white p-6 shadow-card transition hover:border-brand-200 hover:shadow-float focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-600/20"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="rounded-full bg-brand-50 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-brand-700">
                    {item.category}
                  </span>
                  <span className="text-xs font-medium text-subtle">{item.level}</span>
                </div>

                <h3 className="mt-4 text-lg font-bold leading-snug text-navy-900">
                  {item.title}
                </h3>
                <p className="mt-1 text-sm font-semibold text-brand-600">{item.field}</p>
                <p className="mt-3 flex-1 text-sm leading-6 text-muted">{item.summary}</p>

                <ul className="mt-4 flex flex-wrap gap-2" aria-label="Relevant skills">
                  {item.skills.slice(0, 3).map((skill) => (
                    <li
                      key={skill}
                      className="rounded-lg border border-line bg-canvas px-2.5 py-1 text-xs font-medium text-muted"
                    >
                      {skill}
                    </li>
                  ))}
                </ul>

                <p className="mt-5 flex items-center gap-2 border-t border-line pt-4 text-xs text-subtle">
                  <MapPin className="h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
                  <span>
                    {item.location} · {item.format}
                  </span>
                </p>
                <span className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-brand-600">
                  View pathway
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

export default FeaturedOpportunitiesSection
