import type { ProfileAggregate } from './types.js'

/**
 * Profile completion: a pure, deterministic function of what is persisted.
 *
 * Nothing is stored. Each section is either complete or not, and the
 * percentage is the sum of the weights of the complete sections, so it is
 * always an integer from 0 to 100. The weights (approved for Phase 7G
 * step C) are the same for every account category and never depend on a
 * role approval, a profile picture (deferred) or the mere existence of a
 * `profiles` row: an empty row scores exactly like no row. The display
 * name is not a section because registration already requires it.
 *
 * | Section      | Weight | Complete when                               |
 * |--------------|--------|---------------------------------------------|
 * | headline     |   15   | `headline` is set                           |
 * | about        |   20   | `about` is set                              |
 * | location     |   10   | `location` is set                           |
 * | education    |   15   | at least one education record               |
 * | experience   |   15   | at least one experience record              |
 * | skills       |   15   | at least three skills                       |
 * | achievements |   10   | at least one achievement                    |
 */

export const COMPLETION_SECTION_KEYS = ['headline', 'about', 'location', 'education', 'experience', 'skills', 'achievements'] as const
export type CompletionSectionKey = (typeof COMPLETION_SECTION_KEYS)[number]

export const COMPLETION_WEIGHTS: Readonly<Record<CompletionSectionKey, number>> = {
  headline: 15,
  about: 20,
  location: 10,
  education: 15,
  experience: 15,
  skills: 15,
  achievements: 10,
}

/** Skills count as a complete section from this many entries. */
export const COMPLETION_SKILLS_THRESHOLD = 3

export interface CompletionSection {
  readonly key: CompletionSectionKey
  readonly weight: number
  readonly complete: boolean
}

export interface ProfileCompletion {
  /** Integer, 0 to 100. */
  readonly percent: number
  readonly sections: readonly CompletionSection[]
  readonly completed: readonly CompletionSectionKey[]
  readonly missing: readonly CompletionSectionKey[]
}

function isComplete(key: CompletionSectionKey, aggregate: ProfileAggregate): boolean {
  switch (key) {
    case 'headline':
      return aggregate.profile?.headline !== null && aggregate.profile?.headline !== undefined
    case 'about':
      return aggregate.profile?.about !== null && aggregate.profile?.about !== undefined
    case 'location':
      return aggregate.profile?.location !== null && aggregate.profile?.location !== undefined
    case 'education':
      return aggregate.education.length > 0
    case 'experience':
      return aggregate.experience.length > 0
    case 'skills':
      return aggregate.skills.length >= COMPLETION_SKILLS_THRESHOLD
    case 'achievements':
      return aggregate.achievements.length > 0
  }
}

export function computeCompletion(aggregate: ProfileAggregate): ProfileCompletion {
  const sections = COMPLETION_SECTION_KEYS.map((key) => ({ key, weight: COMPLETION_WEIGHTS[key], complete: isComplete(key, aggregate) }))
  const percent = sections.reduce((total, section) => total + (section.complete ? section.weight : 0), 0)
  return {
    percent,
    sections,
    completed: sections.filter((section) => section.complete).map((section) => section.key),
    missing: sections.filter((section) => !section.complete).map((section) => section.key),
  }
}
