import { ArrowRight, CalendarDays, Clock } from 'lucide-react'

import {
  events,
  formatEventDate,
  formatEventTime,
  getEventStatus,
  sortEventsByDate,
} from '../../data/events'
import { useNow } from '../../hooks/useNow'
import { site } from '../../config/site'
import Badge from '../ui/Badge'
import ButtonLink from '../ui/ButtonLink'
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
    <section className="bg-surface" aria-labelledby="sessions-heading">
      <div className="container-page section-y">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <SectionHeading
            id="sessions-heading"
            eyebrow="Events & workshops"
            title="Learn from people doing the work."
            description="Practical sessions led by industry speakers. Upcoming sessions link to the organiser's registration form where one is available; completed ones stay listed for reference."
          />
          <ButtonLink to="/events" variant="outline" className="shrink-0">
            View all events
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </ButtonLink>
        </div>

        {latest.length === 0 ? (
          <div className="mt-10 rounded-card border border-dashed border-line-strong bg-canvas px-6 py-12 text-center">
            <p className="text-subheading text-navy-900">No sessions published yet.</p>
            <p className="mt-2 text-supporting text-muted">
              New workshops and expert talks will appear here as soon as they
              are scheduled.
            </p>
          </div>
        ) : (
          <ul className="mt-10 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {latest.map((event) => {
              const status = getEventStatus(event, now)
              const upcoming = status === 'Upcoming'

              return (
                <li key={event.id} className="h-full">
                  <article className="flex h-full flex-col rounded-card border border-line bg-surface card-pad">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={upcoming ? 'success' : 'default'}>{status}</Badge>
                      <Badge variant="info">{event.category}</Badge>
                    </div>

                    <h3 className="mt-4 text-subheading text-navy-900">{event.title}</h3>
                    <p className="mt-2 flex-1 text-supporting text-muted">{event.description}</p>

                    <dl className="mt-5 grid gap-2 border-t border-line pt-4 text-supporting text-ink sm:grid-cols-2 lg:grid-cols-1">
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

                    <p className="mt-4 text-supporting">
                      <span className="font-semibold text-ink">{event.speaker}</span>
                      <span className="text-muted"> · {event.speakerRole}</span>
                    </p>
                  </article>
                </li>
              )
            })}
          </ul>
        )}

        {latest.length > 0 && !hasUpcoming && (
          <p className="mt-6 rounded-card border border-line bg-canvas px-5 py-4 text-supporting text-muted">
            <span className="font-semibold text-ink">No upcoming sessions are scheduled right now.</span>{' '}
            Completed sessions stay listed for reference. New sessions are announced in the{' '}
            <a
              href={site.links.whatsappCommunity}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-brand-600 transition-colors duration-150 hover:text-brand-700 focus-visible:outline-none focus-visible:rounded-sm focus-visible:ring-4 focus-visible:ring-focus/30"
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
