import { ArrowUpRight, CalendarDays, Clock } from 'lucide-react'
import { Link } from 'react-router-dom'

import EmptyState from '../../components/feedback/EmptyState'
import InfoNotice from '../../components/feedback/InfoNotice'
import Badge from '../../components/ui/Badge'
import ButtonLink from '../../components/ui/ButtonLink'
import { formatEventDate, formatEventTime } from '../../data/events'
import { useNow } from '../../hooks/useNow'
import { usePageMeta } from '../../hooks/usePageMeta'
import { useAuth } from '../../lib/auth'
import { countLabel, sessionSummary } from '../../lib/portal/resources.ts'

const breadcrumbLink = 'rounded-sm font-semibold text-brand-600 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30'

/**
 * Events for a signed-in member: the sessions that are actually scheduled,
 * from the same data as the public page, with their external registration
 * link when one exists; an honest empty state when none is scheduled.
 * Registration through the platform does not exist yet.
 */
function PortalEventsPage() {
  const { account } = useAuth()
  const now = useNow()
  const summary = sessionSummary(now)
  usePageMeta('Events', 'Upcoming Upliftra Network sessions, and what is not available yet.')
  if (!account) return null

  return (
    <section className="container-page section-y" aria-labelledby="events-heading">
      <div className="mx-auto max-w-4xl">
        <nav aria-label="Breadcrumb" className="text-supporting text-muted">
          <Link to="/portal" className={breadcrumbLink}>
            Portal
          </Link>
          <span aria-hidden="true"> / </span>
          <span>Events</span>
        </nav>
        <p className="mt-4 text-eyebrow text-brand-600">Events</p>
        <h1 id="events-heading" className="mt-3 text-title text-navy-900">
          Sessions
        </h1>
        <p className="mt-4 text-body text-muted">
          Live sessions Upliftra Network runs with invited speakers. {countLabel(summary.completed, 'session has been held', 'sessions have been held')}.
          Registration happens through the link a session gives; there is no registration or attendance record on the platform yet.
        </p>

        <h2 className="mt-8 text-heading text-ink">Upcoming</h2>
        {summary.upcoming.length === 0 ? (
          <div className="mt-3">
            <EmptyState
              icon={<CalendarDays className="h-6 w-6" aria-hidden="true" />}
              title="No upcoming sessions are scheduled"
              description="New sessions are announced here and on the public Events page as soon as they are confirmed. Nothing is listed that has not been scheduled."
            />
          </div>
        ) : (
          <ul className="mt-3 space-y-3">
            {summary.upcoming.map((event) => (
              <li key={event.id} className="rounded-card border border-line bg-surface p-5">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-subheading text-ink">{event.title}</h3>
                  <Badge variant="primary">{event.category}</Badge>
                </div>
                <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-supporting text-muted">
                  <span className="inline-flex items-center gap-1">
                    <CalendarDays className="h-4 w-4" aria-hidden="true" />
                    {formatEventDate(event.dateTime)}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-4 w-4" aria-hidden="true" />
                    {formatEventTime(event.dateTime)} · {event.durationHours} {event.durationHours === 1 ? 'hour' : 'hours'}
                  </span>
                </p>
                <p className="mt-2 text-supporting text-ink">
                  {event.speaker}, {event.speakerRole}
                </p>
                <p className="mt-2 text-supporting text-muted">{event.description}</p>
                <div className="mt-4 flex flex-wrap gap-3">
                  {event.registrationUrl ? (
                    <ButtonLink to={event.registrationUrl} external size="sm">
                      Register with the organiser
                      <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                    </ButtonLink>
                  ) : (
                    <Badge>Registration details to follow</Badge>
                  )}
                  <ButtonLink to="/events" variant="outline" size="sm">
                    Session details
                  </ButtonLink>
                </div>
              </li>
            ))}
          </ul>
        )}

        <InfoNotice title="Past sessions" className="mt-8">
          {summary.completed === 0
            ? 'No session has been held yet.'
            : `${countLabel(summary.completed, 'session')} ${summary.completed === 1 ? 'has' : 'have'} been held. The public Events page keeps their outlines and speakers.`}
        </InfoNotice>

        <div className="mt-8 flex flex-wrap gap-3">
          <ButtonLink to="/events" variant="outline">
            All sessions
          </ButtonLink>
          <ButtonLink to="/portal" variant="ghost">
            Back to your portal
          </ButtonLink>
        </div>
      </div>
    </section>
  )
}

export default PortalEventsPage
