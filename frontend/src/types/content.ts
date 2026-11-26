/**
 * Shared content types for the static data modules in `src/data/` and the
 * pages that render them.
 *
 * These describe the shapes that exist in the data today. They are not API
 * models; once a backend exists they can be adjusted to match it.
 */

/** Listing categories offered in the Opportunities page filter. */
export type OpportunityCategory =
  | 'Jobs'
  | 'Internships'
  | 'Scholarships'
  | 'Fellowships'
  | 'Workshops'
  | 'Competitions'

export type Opportunity = {
  id: number
  title: string
  category: OpportunityCategory
  field: string
  level: string
  location: string
  format: string
  summary: string
  description: string
  eligibility: string
  skills: string[]
  benefits: string[]
  deadline: string
}

export type CourseLevel = 'Beginner' | 'Intermediate' | 'Advanced'

/**
 * Categories offered in the Learning page filter. A course's category is
 * derived from its content by `getCourseCategory` in `data/courses.ts`.
 */
export type CourseCategory =
  | 'Information Technology'
  | 'Software Engineering'
  | 'Networking'
  | 'Cybersecurity'
  | 'Cloud & DevOps'
  | 'AI & Data'
  | 'Business & Entrepreneurship'
  | 'Healthcare'
  | 'Design & Creativity'
  | 'Finance & Accounting'
  | 'Career Development'
  | 'Project Management'
  | 'IoT & Embedded Systems'
  | 'Blockchain & Emerging Tech'

/**
 * Broad grouping stored on each course seed. It is not shown in the UI; the
 * displayed category is a `CourseCategory`.
 */
export type CourseSeedCategory =
  | 'Technology'
  | 'AI & Data'
  | 'Business & Economics'
  | 'Health & Medical'
  | 'Design & Creativity'
  | 'Career & Personal'
  | 'Finance & Accounting'

export type CourseModule = {
  title: string
  description: string
}

/** Hand-written part of a course. Modules and outcomes are generated from it. */
export type CourseSeed = {
  id: number
  title: string
  category: CourseSeedCategory
  subjectArea: string
  level: CourseLevel
  description: string
  skills: string[]
  tools: string[]
  careers: string[]
}

export type Course = CourseSeed & {
  modules: CourseModule[]
  outcomes: string[]
}

export type Faq = {
  question: string
  answer: string
}

/**
 * One section of a long-form information page such as the privacy or terms
 * draft. `id` is used as the anchor for the on-page navigation.
 */
export type LegalSection = {
  id: string
  title: string
  paragraphs: string[]
  items?: string[]
}
