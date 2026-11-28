import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'

import type { Course, CourseCategory } from '../../types/content'
import { courses, getCourseCategory } from '../../data/courses'
import { buildSearchUrl } from '../../lib/search'
import ButtonLink from '../ui/ButtonLink'
import SectionHeading from './SectionHeading'

/**
 * Six of the fourteen Learning Hub categories, in a fixed order. Each shows
 * the first course listed under it in the shared data, so the selection is
 * deterministic and varied without any invented ratings or enrolment data.
 */
const featuredCategories: CourseCategory[] = [
  'Software Engineering',
  'AI & Data',
  'Cybersecurity',
  'Cloud & DevOps',
  'Finance & Accounting',
  'Career Development',
]

const featured: { course: Course; category: CourseCategory }[] = featuredCategories.flatMap(
  (category) => {
    const course = courses.find((item) => getCourseCategory(item) === category)
    return course ? [{ course, category }] : []
  },
)

function FeaturedCoursesSection() {
  return (
    <section className="bg-canvas" aria-labelledby="featured-courses-heading">
      <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 sm:py-16 lg:px-8 lg:py-20">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <SectionHeading
            eyebrow="Learning Hub"
            title="Start with a course outline."
            description="Course outlines are free to browse: each one lists its level, the skills and tools it covers, learning modules and related career paths. Enrolment, progress tracking and certificates are not available yet and will arrive with accounts."
          />
          <ButtonLink to="/learning" variant="outline" className="shrink-0">
            Browse all {courses.length} courses
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </ButtonLink>
        </div>

        <h2 id="featured-courses-heading" className="sr-only">
          Featured courses
        </h2>

        <ul className="mt-10 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {featured.map(({ course, category }) => (
            <li key={course.id}>
              <Link
                to={buildSearchUrl('/learning', { item: course.id })}
                className="flex h-full flex-col rounded-2xl border border-line bg-white p-6 shadow-card transition hover:border-brand-200 hover:shadow-float focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-600/20"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="rounded-full bg-brand-50 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-brand-700">
                    {category}
                  </span>
                  <span className="rounded-full border border-line bg-white px-2.5 py-1 text-[11px] font-semibold text-muted">
                    {course.level}
                  </span>
                </div>

                <h3 className="mt-4 text-lg font-bold leading-snug text-navy-900">
                  {course.title}
                </h3>
                <p className="mt-1 text-xs font-medium text-subtle">{course.subjectArea}</p>
                <p className="mt-3 line-clamp-3 flex-1 text-sm leading-6 text-muted">
                  {course.description}
                </p>

                <ul className="mt-4 flex flex-wrap gap-2" aria-label="Tools covered">
                  {course.tools.slice(0, 3).map((tool) => (
                    <li
                      key={tool}
                      className="rounded-lg bg-canvas px-2.5 py-1 text-xs font-medium text-muted"
                    >
                      {tool}
                    </li>
                  ))}
                  {course.tools.length > 3 && (
                    <li className="rounded-lg bg-canvas px-2.5 py-1 text-xs font-medium text-subtle">
                      +{course.tools.length - 3} more
                    </li>
                  )}
                </ul>

                <p className="mt-5 border-t border-line pt-4 text-xs text-subtle">
                  {course.modules.length} learning modules · {course.careers[0]}
                </p>
                <span className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-brand-600">
                  View course outline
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

export default FeaturedCoursesSection
