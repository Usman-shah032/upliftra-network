import SectionHeading from './SectionHeading'

const steps = [
  {
    number: '01',
    title: 'Create your account',
    text: 'Join as a student, professional, mentor, or recruiter and company. Your role is recorded now; mentor and recruiter access is confirmed separately, and role-specific tools are planned.',
  },
  {
    number: '02',
    title: 'Complete your profile',
    text: 'Add your education, skills, experience and achievements to your private profile, ready for member discovery and mentor matching when they open.',
  },
  {
    number: '03',
    title: 'Explore and learn',
    text: 'Browse career pathways, read course outlines and see upcoming sessions. Mentor discovery and in-platform event registration are planned.',
  },
  {
    number: '04',
    title: 'Connect and take action',
    text: 'Confirm pathways with their providers, attend sessions and join the community; mentor connections on the platform are planned.',
  },
]

/**
 * Numbered steps on a connecting rule: a vertical rule down the left on
 * small screens, a horizontal rule across the top from the lg breakpoint.
 */
function HowItWorksSection() {
  return (
    <section className="bg-canvas" aria-labelledby="how-it-works-heading">
      <div className="container-page section-y">
        <SectionHeading
          id="how-it-works-heading"
          eyebrow="How it works"
          title="From first step to real progress."
          description="A simple journey that works the same whether you are starting out or already well into your career."
          align="center"
        />

        <ol className="mt-12 grid gap-0 lg:grid-cols-4 lg:gap-8">
          {steps.map((step, index) => (
            <li
              key={step.number}
              className={[
                'relative border-l-2 border-line pb-10 pl-8 last:pb-0',
                'lg:border-l-0 lg:border-t-2 lg:pb-0 lg:pl-0 lg:pt-8',
                index === steps.length - 1 ? 'lg:border-t-2' : '',
              ].join(' ')}
            >
              <span
                aria-hidden="true"
                className="absolute -left-[17px] top-0 flex h-8 w-8 items-center justify-center rounded-full border-2 border-line bg-surface text-xs font-bold text-brand-700 lg:-top-[17px] lg:left-0"
              >
                {step.number}
              </span>
              <h3 className="text-subheading text-navy-900 lg:mt-1">
                <span className="sr-only">Step {index + 1}: </span>
                {step.title}
              </h3>
              <p className="mt-2 max-w-sm text-supporting text-muted">{step.text}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}

export default HowItWorksSection
