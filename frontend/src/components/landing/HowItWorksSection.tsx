import SectionHeading from './SectionHeading'

const steps = [
  {
    number: '01',
    title: 'Create your account',
    text: 'Join as a student, professional, mentor, or recruiter and company. Your role shapes what you see once accounts launch.',
  },
  {
    number: '02',
    title: 'Complete your profile',
    text: 'Add your education, skills, experience and goals so opportunities and mentors can find you.',
  },
  {
    number: '03',
    title: 'Explore and learn',
    text: 'Browse opportunities, follow learning paths, register for events and discover mentors in your field.',
  },
  {
    number: '04',
    title: 'Connect and take action',
    text: 'Apply through official routes, connect with mentors, attend sessions and build the connections that move your career forward.',
  },
]

function HowItWorksSection() {
  return (
    <section className="bg-white">
      <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 sm:py-16 lg:px-8 lg:py-20">
        <SectionHeading
          eyebrow="How it works"
          title="From first step to real progress."
          description="A simple journey that works the same whether you are starting out or already well into your career."
          align="center"
        />

        <ol className="mt-10 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {steps.map((step) => (
            <li
              key={step.number}
              className="relative rounded-2xl border border-line bg-canvas p-6"
            >
              <span className="text-sm font-extrabold tracking-[0.2em] text-brand-600">
                {step.number}
              </span>
              <h3 className="mt-4 text-lg font-bold text-navy-900">{step.title}</h3>
              <p className="mt-2 text-sm leading-6 text-muted">{step.text}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}

export default HowItWorksSection
