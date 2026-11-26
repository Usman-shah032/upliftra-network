import { useState } from 'react'
import { Minus, Plus } from 'lucide-react'

import SectionHeading from './SectionHeading'

const faqs = [
  {
    question: 'What is Upliftra Network?',
    answer:
      'Upliftra Network is a career development and professional networking platform. It connects students, graduates and professionals with opportunities, mentors, practical learning and events, and gives companies, universities and organizations a structured way to reach talent.',
  },
  {
    question: 'Who can join?',
    answer:
      'Students, graduates, working professionals, mentors, trainers, recruiters, companies, universities and organizations. You choose your role when you register, and your dashboard is built around it.',
  },
  {
    question: 'Is Upliftra free to use?',
    answer:
      'Core services for students and job seekers, such as browsing opportunities, registering for events and requesting mentorship, are planned to stay accessible. Any paid services for organizations or premium programs will be clearly labelled.',
  },
  {
    question: 'What kinds of opportunities are listed?',
    answer:
      'Jobs, internships, scholarships, fellowships, training programs, competitions and graduate programs. Listings are reviewed before they are published, and each one links to its official application route.',
  },
  {
    question: 'How does mentorship work?',
    answer:
      'You browse verified mentor profiles, send a request that explains your goal, and the mentor accepts, reschedules or declines. Sessions are then held on the platform or through an agreed tool, and both sides can leave feedback.',
  },
  {
    question: 'How can companies and universities collaborate?',
    answer:
      'Organizations can publish opportunities, run recruitment drives, sponsor workshops and bootcamps, nominate speakers and mentors, or set up campus programs. Register as a company or recruiter, or reach the team through the About page.',
  },
]

function FaqSection() {
  const [openIndex, setOpenIndex] = useState<number | null>(0)

  return (
    <section id="faq" className="scroll-mt-24 bg-white">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:px-6 sm:py-16 lg:grid-cols-[0.8fr_1.2fr] lg:gap-16 lg:px-8 lg:py-20">
        <SectionHeading
          eyebrow="FAQs"
          title="Questions people ask before joining."
          description="Short answers about the platform, opportunities, mentorship and collaboration."
        />

        <div className="space-y-3">
          {faqs.map((faq, index) => {
            const open = openIndex === index
            const panelId = `faq-panel-${index}`

            return (
              <div
                key={faq.question}
                className="overflow-hidden rounded-xl border border-line bg-white"
              >
                <button
                  type="button"
                  aria-expanded={open}
                  aria-controls={panelId}
                  onClick={() => setOpenIndex(open ? null : index)}
                  className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left transition hover:bg-canvas"
                >
                  <span className="text-sm font-semibold leading-6 text-ink sm:text-base">
                    {faq.question}
                  </span>
                  <span
                    aria-hidden="true"
                    className={[
                      'flex h-7 w-7 shrink-0 items-center justify-center rounded-full',
                      open ? 'bg-brand-600 text-white' : 'bg-brand-50 text-brand-600',
                    ].join(' ')}
                  >
                    {open ? <Minus className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                  </span>
                </button>
                <div id={panelId} hidden={!open} className="border-t border-line px-5 py-4">
                  <p className="text-sm leading-7 text-muted">{faq.answer}</p>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}

export default FaqSection
