import { ArrowRight, CalendarDays, Clock } from 'lucide-react'
import { Link } from 'react-router-dom'

import {
  events,
  formatEventDate,
  formatEventTime,
  getEventStatus,
  sortEventsByDate,
} from '../../data/events'
import { useNow } from '../../hooks/useNow'
import { site } from '../../config/site'
import SectionHeading from './SectionHeading'

/**
 * Shows the latest real sessions from the shared events data. Nothing here
 * is invented: if there are no events, the section renders an honest empty
 * state instead of placeholder cards.
 */
function SessionsSection() {
  const now = useNow()
  const latest = sortEventsByDate(events).slice(0, 3)
  const hasUpcoming = events.some((event) => getEventStatus(event, now) === 'Upcoming')

  return (
    <section className="bg-white">
      <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 sm:py-16 lg:px-8 lg:py-20">
        <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
          <SectionHeading
            eyebrow="Events & workshops"
            title="Learn from people doing the work."
            description="Practical sessions led by industry speakers. Upcoming sessions open for registration; completed ones stay listed for reference."
          />
          <Link
            to="/events"
            className="inline-flex shrink-0 items-center gap-2 text-sm font-semibold text-brand-600 transition hover:text-brand-700"
          >
            View all events
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>

        {latest.length === 0 ? (
          <div className="mt-10 rounded-2xl border border-dashed border-line-strong bg-canvas px-6 py-12 text-center">
            <p className="text-base font-semibold text-navy-900">
              No sessions published yet.
            </p>
            <p className="mt-2 text-sm text-muted">
              New workshops and expert talks will appear here as soon as they
              are scheduled.
            </p>
          </div>
        ) : (
          <div className="mt-10 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {latest.map((event) => {
              const status = getEventStatus(event, now)
              const upcoming = status === 'Upcoming'

              return (
                <article
                  key={event.id}
                  className="flex h-full flex-col rounded-2xl border border-line bg-white p-6 shadow-card"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className={[
                        'rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider',
                        upcoming
                          ? 'bg-success-50 text-success-600'
                          : 'bg-canvas text-subtle',
                      ].join(' ')}
                    >
                      {status}
                    </span>
                    <span className="rounded-full bg-brand-50 px-2.5 py-1 text-[11px] font-semibold text-brand-700">
                      {event.category}
                    </span>
                  </div>

                  <h3 className="mt-4 text-lg font-bold leading-snug text-navy-900">
                    {event.title}
                  </h3>
                  <p className="mt-2 flex-1 text-sm leading-6 text-muted">
                    {event.description}
                  </p>

                  <dl className="mt-5 space-y-2 text-sm text-ink">
                    <div className="flex items-center gap-2">
                      <CalendarDays className="h-4 w-4 text-brand-600" aria-hidden="true" />
                      <dt className="sr-only">Date</dt>
                      <dd>{formatEventDate(event.dateTime)}</dd>
                    </div>
                    <div className="flex items-center gap-2">
                      <Clock className="h-4 w-4 text-brand-600" aria-hidden="true" />
                      <dt className="sr-only">Time</dt>
                      <dd>{formatEventTime(event.dateTime)}</dd>
                    </div>
                  </dl>

                  <p className="mt-4 border-t border-line pt-4 text-sm">
                    <span className="font-semibold text-ink">{event.speaker}</span>
                    <span className="text-muted"> · {event.speakerRole}</span>
                  </p>
                </article>
              )
            })}
          </div>
        )}

        {latest.length > 0 && !hasUpcoming && (
          <p className="mt-6 rounded-2xl border border-line bg-canvas px-5 py-4 text-sm leading-6 text-muted">
            <span className="font-semibold text-ink">No upcoming sessions are scheduled right now.</span>{' '}
            Completed sessions stay listed for reference. New sessions are announced in the{' '}
            <a
              href={site.links.whatsappCommunity}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-brand-600 transition hover:text-brand-700"
            >
              Upliftra WhatsApp community
            </a>
            .
          </p>
        )}
      </div>
    </section>
  )
}

export default SessionsSection
