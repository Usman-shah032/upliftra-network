import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'

import type { Course, CourseCategory } from '../../types/content'
import { courses, getCourseCategory } from '../../data/courses'
import { buildSearchUrl } from '../../lib/search'
import Badge from '../ui/Badge'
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

/**
 * Presented as a bordered list of rows rather than a card grid, so it reads
 * differently from the pathway cards directly above it.
 */
function FeaturedCoursesSection() {
  return (
    <section className="bg-canvas" aria-labelledby="featured-courses-heading">
      <div className="container-page section-y">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <SectionHeading
            id="featured-courses-heading"
            eyebrow="Learning Hub"
            title="Start with a course outline."
            description="Course outlines are free to browse: each one lists its level, the skills and tools it covers, learning modules and related career paths. Enrolment, progress tracking and certificates are not available yet and will arrive with accounts."
          />
          <ButtonLink to="/learning" variant="outline" className="shrink-0">
            Browse all {courses.length} courses
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </ButtonLink>
        </div>

        <ul className="mt-10 grid overflow-hidden rounded-card border border-line bg-surface md:grid-cols-2">
          {featured.map(({ course, category }, index) => (
            <li
              key={course.id}
              className={[
                'border-line',
                index > 0 ? 'border-t' : '',
                index > 1 ? 'md:border-t' : 'md:border-t-0',
                index % 2 === 1 ? 'md:border-l' : '',
              ].join(' ')}
            >
              <Link
                to={buildSearchUrl('/learning', { item: course.id })}
                className="focus-outline-inset group flex h-full flex-col gap-4 p-5 transition-colors duration-150 hover:bg-canvas focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-focus/30 sm:flex-row sm:items-start sm:justify-between sm:p-6"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge>{category}</Badge>
                    <span className="text-meta text-subtle">{course.level}</span>
                  </div>
                  <h3 className="mt-3 text-subheading text-navy-900">{course.title}</h3>
                  <p className="mt-1 text-meta text-subtle">{course.subjectArea}</p>
                  <p className="mt-3 line-clamp-2 text-supporting text-muted">
                    {course.description}
                  </p>
                  <p className="mt-3 text-meta text-muted">
                    <span className="font-semibold text-ink">Tools:</span>{' '}
                    {course.tools.slice(0, 4).join(', ')}
                    {course.tools.length > 4 ? ` and ${course.tools.length - 4} more` : ''}
                    <span aria-hidden="true"> · </span>
                    {course.modules.length} modules
                  </p>
                </div>
                <span className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-brand-600 transition-colors duration-150 group-hover:text-brand-700">
                  View outline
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
