import { ArrowRight, Check } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'

import InfoNotice from '../../components/feedback/InfoNotice'
import Badge from '../../components/ui/Badge'
import ButtonLink from '../../components/ui/ButtonLink'
import SectionHeading from '../../components/landing/SectionHeading'
import { site } from '../../config/site'
import { usePageMeta } from '../../hooks/usePageMeta'

type GuidanceOption = {
  id: string
  label: string
  title: string
  description: string
  points: string[]
  helpTitle: string
  helpItems: string[]
  actionLabel: string
}

type Benefit = {
  id: string
  number: string
  title: string
  description: string
  detailTitle: string
  detailDescription: string
  detailPoints: string[]
}

const guidanceOptions: GuidanceOption[] = [
  {
    id: 'one-to-one-mentorship',
    label: 'One-to-One Mentorship',
    title: 'Get personalized guidance from experienced professionals',
    description:
      'Connect with experienced professionals who can understand your goals, answer your questions, and guide you through your personal career journey.',
    points: [
      'Discuss your goals, challenges, and career direction',
      'Get personalized advice based on your current situation',
      'Learn directly from someone with relevant professional experience',
    ],
    helpTitle: 'Make mentorship work for you',
    helpItems: [
      'Share your goals and challenges with an experienced professional',
      'Get practical feedback and guidance based on your situation',
      'Build a clearer and more confident path toward your goals',
    ],
    actionLabel: 'Join Upliftra',
  },
  {
    id: 'build-skills',
    label: 'Build Skills',
    title: 'Build the skills your target career needs',
    description:
      'Get practical direction from people who have already worked in your target field and understand which skills matter in the real industry.',
    points: [
      'Identify the most valuable skills for your field',
      'Create a practical learning roadmap',
      'Understand how to move from learning to real projects',
    ],
    helpTitle: 'Build the right skills',
    helpItems: [
      'Identify the technical and professional skills you need',
      'Prioritize learning instead of trying to learn everything',
      'Turn your knowledge into practical portfolio projects',
    ],
    actionLabel: 'Join Upliftra',
  },
  {
    id: 'career-guidance',
    label: 'Career Guidance',
    title: 'Make clearer career decisions',
    description:
      'When you are unsure about your next step, experienced guidance can help you evaluate your options and move forward with greater confidence.',
    points: [
      'Explore career paths based on your interests',
      'Understand the next realistic step in your journey',
      'Learn from someone who has already navigated the field',
    ],
    helpTitle: 'Get clearer career direction',
    helpItems: [
      'Discuss your current goals and challenges',
      'Explore possible career directions',
      'Create practical next steps instead of staying stuck',
    ],
    actionLabel: 'Join Upliftra',
  },
  {
    id: 'industry-insights',
    label: 'Industry Insights',
    title: 'Learn how the industry actually works',
    description:
      'Go beyond classroom knowledge and learn about workplace expectations, industry trends, professional practices, and real-world experiences.',
    points: [
      'Understand real workplace expectations',
      'Learn from practical industry experiences',
      'Discover how professionals grow in their careers',
    ],
    helpTitle: 'Learn from industry experience',
    helpItems: [
      'Understand how your target industry operates',
      'Learn about real workplace challenges and expectations',
      'Gain perspective from professionals with practical experience',
    ],
    actionLabel: 'Join Upliftra',
  },
]

const benefits: Benefit[] = [
  {
    id: 'personal-guidance',
    number: '01',
    title: 'Personal guidance',
    description:
      'Get direction based on your goals, interests, current skills, and career stage instead of following a one-size-fits-all path.',
    detailTitle: 'Get guidance that is relevant to your journey',
    detailDescription:
      'A mentor can first understand where you are, where you want to go, and what challenges are holding you back. From there, they can help you make your next steps clearer and more practical.',
    detailPoints: [
      'Discuss your goals, interests, strengths, and current challenges.',
      'Get a clearer direction based on your individual career situation.',
      'Identify realistic next steps instead of trying to figure everything out alone.',
    ],
  },
  {
    id: 'career-growth',
    number: '02',
    title: 'Career growth',
    description:
      'Learn how to make stronger career decisions, prepare for opportunities, and continuously improve your professional profile.',
    detailTitle: 'Turn career goals into practical progress',
    detailDescription:
      'Mentorship can help you understand what you need to improve at each stage of your career. Instead of only focusing on getting the next opportunity, you can build a stronger foundation for long-term professional growth.',
    detailPoints: [
      'Understand which skills and experiences can strengthen your career profile.',
      'Get practical feedback on your CV, LinkedIn profile, projects, or applications.',
      'Learn how to prepare yourself for better opportunities and responsibilities.',
    ],
  },
  {
    id: 'real-industry',
    number: '03',
    title: 'Real industry perspective',
    description:
      'Understand what actually happens inside the industry through practical experiences, insights, and lessons from professionals.',
    detailTitle: 'Learn what the industry really expects',
    detailDescription:
      'Academic knowledge gives you a foundation, but industry experience shows you how that knowledge is actually used. A mentor can share practical experiences, workplace expectations, common challenges, and lessons learned from real situations.',
    detailPoints: [
      'Understand the difference between academic learning and real workplace expectations.',
      'Learn how professionals solve problems and handle practical challenges.',
      'Discover which skills, habits, and professional practices matter in your target industry.',
    ],
  },
  {
    id: 'professional-network',
    number: '04',
    title: 'Professional connections',
    description:
      'Build meaningful professional relationships with people who can share knowledge, experience, and valuable perspectives.',
    detailTitle: 'Build meaningful professional relationships',
    detailDescription:
      'Mentorship is not only about receiving advice. It is also about building genuine professional relationships over time. Meaningful connections can expose you to new perspectives, industry conversations, opportunities, and people who understand your field.',
    detailPoints: [
      'Connect with professionals who have relevant industry experience.',
      'Learn how to communicate and build relationships professionally.',
      'Grow a network that can support your learning and career journey over time.',
    ],
  },
]

const selectableClass = (active: boolean) =>
  [
    'w-full rounded-card border p-4 text-left',
    'transition-[border-color,background-color,box-shadow] duration-200',
    'focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30',
    active
      ? 'border-brand-600 bg-brand-50'
      : 'border-line bg-surface hover:border-brand-200 hover:shadow-card',
  ].join(' ')

function MentorsPage() {
  const [searchParams, setSearchParams] = useSearchParams()

  usePageMeta(
    'Mentors',
    'What mentorship on Upliftra Network is planned to offer: one-to-one guidance, skill building, career direction and industry insights from experienced professionals.',
  )

  const selectedGuidanceId =
    searchParams.get('guidance') ?? 'one-to-one-mentorship'

  const selectedGuidance =
    guidanceOptions.find(
      (option) => option.id === selectedGuidanceId,
    ) ?? guidanceOptions[0]

  const selectedBenefitId = searchParams.get('benefit')

  const selectedBenefit =
    benefits.find((benefit) => benefit.id === selectedBenefitId) ?? null

  const selectGuidance = (id: string) => {
    setSearchParams({ guidance: id })

    setTimeout(() => {
      document
        .getElementById('guidance-details')
        ?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        })
    }, 50)
  }

  const selectBenefit = (id: string) => {
    setSearchParams({
      guidance: selectedGuidance.id,
      benefit: id,
    })

    setTimeout(() => {
      document
        .getElementById('benefit-details')
        ?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        })
    }, 50)
  }

  return (
    <>
      {/* Introduction and focus selector */}
      <section className="border-b border-line bg-surface" aria-labelledby="mentors-heading">
        <div className="container-page section-y grid gap-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:items-center lg:gap-16">
          <div>
            <p className="text-eyebrow text-brand-600">Mentor network</p>
            <h1 id="mentors-heading" className="mt-3 text-title text-navy-900">
              Learn from experience.
              <span className="block text-brand-600">Move forward with purpose.</span>
            </h1>
            <p className="mt-5 container-reading text-body-lg text-muted">
              Mentorship on Upliftra Network is planned to connect you with
              experienced professionals who can help you build skills, make
              better career decisions and understand the industry with greater
              clarity. Signed-in members can browse approved mentors in the
              mentor directory; mentorship requests are not available yet.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <ButtonLink to="/register" size="lg">
                Join Upliftra
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </ButtonLink>
              <ButtonLink to="/portal/mentors" variant="outline" size="lg">
                Browse the mentor directory
              </ButtonLink>
              <ButtonLink to="#guidance-details" variant="ghost" size="lg">
                Explore mentorship
              </ButtonLink>
            </div>
          </div>

          <div
            className="rounded-card border border-line bg-canvas card-pad"
            role="group"
            aria-labelledby="focus-heading"
          >
            <p className="text-eyebrow text-subtle">What do you need help with?</p>
            <h2 id="focus-heading" className="mt-2 text-subheading text-navy-900">
              Choose your focus
            </h2>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {guidanceOptions.map((option) => {
                const active = option.id === selectedGuidance.id

                return (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => selectGuidance(option.id)}
                    className={selectableClass(active)}
                  >
                    <span className="flex items-start justify-between gap-3">
                      <span
                        className={[
                          'text-label',
                          active ? 'text-brand-700' : 'text-ink',
                        ].join(' ')}
                      >
                        {option.label}
                      </span>
                      <ArrowRight
                        className={[
                          'mt-0.5 h-4 w-4 shrink-0',
                          active ? 'text-brand-700' : 'text-subtle',
                        ].join(' ')}
                        aria-hidden="true"
                      />
                    </span>
                    <span className="mt-2 block text-caption text-muted">
                      {option.description.split('.')[0]}.
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Honest search status */}
      <section className="bg-canvas" aria-label="Mentor search status">
        <div className="container-page py-8 sm:py-10">
          <InfoNotice title="Mentor search is not available yet.">
            Searching for mentors by expertise, industry or career area is
            planned and not available yet. Until then, choose a focus
            above to see how mentorship can help, or{' '}
            <a
              href={site.links.whatsappCommunity}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-brand-600 transition-colors duration-150 hover:text-brand-700 focus-visible:outline-none focus-visible:rounded-sm focus-visible:ring-4 focus-visible:ring-focus/30"
            >
              join the WhatsApp community
            </a>{' '}
            to connect with people now.
          </InfoNotice>
        </div>
      </section>

      {/* Guidance details for the selected focus */}
      <section
        id="guidance-details"
        className="scroll-mt-24 bg-canvas"
        aria-labelledby="guidance-heading"
      >
        <div className="container-page section-y-sm grid gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:gap-12">
          <div className="container-reading">
            <Badge variant="primary">{selectedGuidance.label}</Badge>
            <h2 id="guidance-heading" className="mt-4 text-heading text-navy-900">
              {selectedGuidance.title}
            </h2>
            <p className="mt-4 text-body text-muted">{selectedGuidance.description}</p>

            <ul className="mt-6 space-y-3">
              {selectedGuidance.points.map((point) => (
                <li key={point} className="flex items-start gap-3 text-body text-ink">
                  <Check className="mt-1 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
                  <span>{point}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-card border border-line bg-surface card-pad">
            <p className="text-eyebrow text-brand-600">Mentor support</p>
            <h3 className="mt-2 text-subheading text-navy-900">{selectedGuidance.helpTitle}</h3>

            <ol className="mt-5 space-y-4">
              {selectedGuidance.helpItems.map((item, index) => (
                <li key={item} className="flex items-start gap-3">
                  <span
                    aria-hidden="true"
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-50 text-xs font-bold text-brand-700"
                  >
                    {index + 1}
                  </span>
                  <p className="text-supporting text-muted">{item}</p>
                </li>
              ))}
            </ol>

            <div className="mt-7">
              <ButtonLink to="/register">{selectedGuidance.actionLabel}</ButtonLink>
            </div>
          </div>
        </div>
      </section>

      {/* Why mentorship matters */}
      <section className="border-t border-line bg-surface" aria-labelledby="benefits-heading">
        <div className="container-page section-y">
          <SectionHeading
            id="benefits-heading"
            eyebrow="Why mentorship matters"
            title="Guidance can make the journey clearer."
            description="The right mentor can help you understand your options, learn from real experience, and move forward with greater confidence."
          />

          <div className="mt-10 grid gap-4 md:grid-cols-2 lg:grid-cols-4" role="group" aria-label="Mentorship benefits">
            {benefits.map((benefit) => {
              const active = benefit.id === selectedBenefitId

              return (
                <button
                  key={benefit.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => selectBenefit(benefit.id)}
                  className={`${selectableClass(active)} flex h-full flex-col card-pad`}
                >
                  <span className="flex w-full items-center justify-between">
                    <span className="text-meta text-brand-700">{benefit.number}</span>
                    <ArrowRight
                      className={['h-4 w-4', active ? 'text-brand-700' : 'text-subtle'].join(' ')}
                      aria-hidden="true"
                    />
                  </span>
                  <span className="mt-6 block text-subheading text-navy-900">{benefit.title}</span>
                  <span className="mt-2 block text-supporting text-muted">{benefit.description}</span>
                </button>
              )
            })}
          </div>
        </div>
      </section>

      {/* Selected benefit detail */}
      {selectedBenefit && (
        <section
          id="benefit-details"
          className="scroll-mt-24 border-t border-line bg-canvas"
          aria-labelledby="benefit-detail-heading"
        >
          <div className="container-page section-y-sm grid gap-8 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-12">
            <div className="container-reading">
              <div className="flex items-center gap-3">
                <span
                  aria-hidden="true"
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-50 text-xs font-bold text-brand-700"
                >
                  {selectedBenefit.number}
                </span>
                <p className="text-eyebrow text-brand-600">Mentorship benefit</p>
              </div>
              <h2 id="benefit-detail-heading" className="mt-5 text-heading text-navy-900">
                {selectedBenefit.detailTitle}
              </h2>
              <p className="mt-4 text-body text-muted">{selectedBenefit.detailDescription}</p>
            </div>

            <div className="rounded-card border border-line bg-surface card-pad">
              <p className="text-eyebrow text-subtle">How it helps you</p>
              <ol className="mt-4 space-y-4">
                {selectedBenefit.detailPoints.map((point, index) => (
                  <li key={point} className="flex items-start gap-3">
                    <span
                      aria-hidden="true"
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-600 text-xs font-bold text-white"
                    >
                      {index + 1}
                    </span>
                    <p className="text-supporting text-muted">{point}</p>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </section>
      )}

      {/* Closing */}
      <section className="border-t border-line bg-surface" aria-labelledby="mentors-cta-heading">
        <div className="container-page section-y">
          <div className="rounded-card bg-navy-900 px-6 py-10 text-white sm:px-10 sm:py-12 lg:px-14">
            <div className="flex flex-col gap-8 lg:flex-row lg:items-center lg:justify-between">
              <div className="max-w-2xl">
                <p className="text-eyebrow text-brand-200">Start your journey</p>
                <h2 id="mentors-cta-heading" className="mt-3 text-heading text-white">
                  The right guidance can change what comes next.
                </h2>
                <p className="mt-4 text-body text-white/75">
                  Upliftra is designed to bring learners and professionals closer
                  together through meaningful conversations, practical knowledge
                  and long-term professional connections. Join as a student now;
                  mentor registration opens in a later phase.
                </p>
              </div>
              <div className="flex shrink-0 flex-col gap-3 sm:flex-row">
                <ButtonLink to="/register" variant="inverse" size="lg">
                  Join Upliftra
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </ButtonLink>
                <ButtonLink
                  to="/contact#mentorship"
                  variant="ghost"
                  size="lg"
                  className="border border-white/25 text-white hover:bg-white/10 hover:text-white focus-visible:ring-white/40"
                >
                  Contact us about mentoring
                </ButtonLink>
              </div>
            </div>
          </div>
        </div>
      </section>
    </>
  )
}

export default MentorsPage
