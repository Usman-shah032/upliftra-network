import { useMemo, useState } from "react";
import { ArrowUpRight, CalendarDays, Check, Clock } from "lucide-react";
import { useSearchParams } from "react-router-dom";

import {
  events,
  formatEventDate,
  formatEventTime,
  type EventStatus,
} from "../../data/events";
import { site } from "../../config/site";
import { useNow } from "../../hooks/useNow";
import { usePageMeta } from "../../hooks/usePageMeta";
import { parseCategoryParam, readQueryParam } from "../../lib/search";
import EmptyState from "../../components/feedback/EmptyState";
import InfoNotice from "../../components/feedback/InfoNotice";
import Badge from "../../components/ui/Badge";
import Button from "../../components/ui/Button";
import ButtonLink from "../../components/ui/ButtonLink";
import PageHeader from "../../components/ui/PageHeader";
import SearchInput from "../../components/ui/SearchInput";
import Select from "../../components/ui/Select";

const eventCategories = Array.from(new Set(events.map((event) => event.category)));

const categoryOptions = [
  { value: "All categories", label: "All categories" },
  ...eventCategories.map((category) => ({ value: category, label: category })),
];

const statusFilters = [
  { label: "All sessions", value: "All" },
  { label: "Upcoming", value: "Upcoming" },
  { label: "Completed", value: "Completed" },
] as const;

const chipClass = (active: boolean) =>
  [
    "inline-flex h-11 items-center gap-2 rounded-full border px-4 text-sm font-semibold",
    "transition-colors duration-150",
    "focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30",
    active
      ? "border-brand-600 bg-brand-600 text-white"
      : "border-line bg-surface text-muted hover:border-brand-600 hover:text-brand-700",
  ].join(" ");

function SpeakerAvatar({ name, image }: { name: string; image?: string }) {
  const [imageFailed, setImageFailed] = useState(false);

  const initials = name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();

  return (
    <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-50 text-sm font-bold text-brand-700 ring-1 ring-brand-200">
      {image && !imageFailed ? (
        <img
          src={image}
          alt=""
          className="h-full w-full object-cover"
          onError={() => setImageFailed(true)}
        />
      ) : (
        <span aria-hidden="true">{initials}</span>
      )}
    </div>
  );
}

export default function EventsPage() {
  // URL parameters (?q=, ?category=) seed the page so links from the
  // homepage search land on the right list. Typing and filter changes
  // stay local; only "Clear filters" writes back to the URL.
  const [searchParams, setSearchParams] = useSearchParams();
  const urlQuery = readQueryParam(searchParams);
  const urlCategory =
    parseCategoryParam(searchParams.get("category"), eventCategories) ??
    "All categories";

  const [activeFilter, setActiveFilter] = useState<"All" | EventStatus>("All");
  const [searchQuery, setSearchQuery] = useState(urlQuery);
  const [selectedCategory, setSelectedCategory] = useState(urlCategory);
  const [expandedEvents, setExpandedEvents] = useState<string[]>([]);
  const currentTime = useNow();

  // Follow the URL when it changes (a new link, back/forward) without
  // touching manual edits made for the current URL.
  const [syncedUrl, setSyncedUrl] = useState({ q: urlQuery, category: urlCategory });
  if (syncedUrl.q !== urlQuery || syncedUrl.category !== urlCategory) {
    setSyncedUrl({ q: urlQuery, category: urlCategory });
    setSearchQuery(urlQuery);
    setSelectedCategory(urlCategory);
  }

  usePageMeta(
    "Events",
    "Upcoming and past Upliftra Network sessions and workshops with industry speakers, with topics, dates and speakers.",
  );

  const eventList = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    return events
      .map((event) => {
        const endTime =
          new Date(event.dateTime).getTime() +
          event.durationHours * 60 * 60 * 1000;

        const status: EventStatus =
          currentTime < endTime ? "Upcoming" : "Completed";

        return { ...event, status };
      })
      .filter((event) => {
        const matchesStatus =
          activeFilter === "All" || event.status === activeFilter;

        const matchesCategory =
          selectedCategory === "All categories" ||
          event.category === selectedCategory;

        const searchableText = [
          event.title,
          event.category,
          event.speaker,
          event.speakerRole,
          event.description,
          ...event.topics,
        ]
          .join(" ")
          .toLowerCase();

        const matchesSearch =
          query.length === 0 || searchableText.includes(query);

        return matchesStatus && matchesCategory && matchesSearch;
      })
      .sort(
        (a, b) =>
          new Date(b.dateTime).getTime() -
          new Date(a.dateTime).getTime()
      );
  }, [activeFilter, searchQuery, selectedCategory, currentTime]);

  const counts = useMemo(() => {
    const statuses = events.map((event) => {
      const endTime =
        new Date(event.dateTime).getTime() +
        event.durationHours * 60 * 60 * 1000;

      return currentTime < endTime ? "Upcoming" : "Completed";
    });

    return {
      All: events.length,
      Upcoming: statuses.filter((status) => status === "Upcoming").length,
      Completed: statuses.filter((status) => status === "Completed").length,
    };
  }, [currentTime]);

  function toggleDetails(eventId: string) {
    setExpandedEvents((current) =>
      current.includes(eventId)
        ? current.filter((id) => id !== eventId)
        : [...current, eventId]
    );
  }

  function clearFilters() {
    setSearchQuery("");
    setSelectedCategory("All categories");
    setActiveFilter("All");
    setSearchParams(
      (params) => {
        const next = new URLSearchParams(params);
        next.delete("q");
        next.delete("category");
        return next;
      },
      { replace: true }
    );
  }

  const hasActiveFilters =
    searchQuery !== "" || selectedCategory !== "All categories" || activeFilter !== "All";

  return (
    <>
      <PageHeader
        eyebrow="Events"
        title="Events and practical sessions."
        description="Learn from industry speakers, explore practical skills and discover sessions designed to support your professional growth. Upcoming sessions link to the organiser's registration form where one is available; completed ones stay listed for reference."
      />

      <section className="bg-canvas" aria-labelledby="event-controls-heading">
        <div className="container-page section-y-sm">
          {counts.Upcoming === 0 && (
            <InfoNotice title="No upcoming sessions are scheduled right now.">
              Completed sessions stay listed below for reference. New sessions
              are announced in the{" "}
              <a
                href={site.links.whatsappCommunity}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-brand-600 transition-colors duration-150 hover:text-brand-700 focus-visible:outline-none focus-visible:rounded-sm focus-visible:ring-4 focus-visible:ring-focus/30"
              >
                Upliftra WhatsApp community
              </a>
              .
            </InfoNotice>
          )}

          <h2 id="event-controls-heading" className="sr-only">
            Search and filter sessions
          </h2>

          <div className="mt-8 grid gap-4 lg:grid-cols-[minmax(0,1fr)_16rem] lg:items-end">
            <div>
              <label htmlFor="event-search" className="mb-2 block text-label text-ink">
                Search sessions
              </label>
              <SearchInput
                id="event-search"
                value={searchQuery}
                onChange={setSearchQuery}
                placeholder="Search by session, speaker or topic..."
                autoComplete="off"
                maxLength={200}
              />
            </div>

            <Select
              id="event-category"
              label="Category"
              options={categoryOptions}
              value={selectedCategory}
              onChange={(event) => setSelectedCategory(event.target.value)}
            />
          </div>

          <div className="mt-6" role="group" aria-labelledby="event-status-label">
            <p id="event-status-label" className="mb-2 text-label text-ink">
              Status
            </p>
            <div className="flex flex-wrap gap-2">
              {statusFilters.map((filter) => {
                const isActive = activeFilter === filter.value;
                return (
                  <button
                    key={filter.value}
                    type="button"
                    onClick={() => setActiveFilter(filter.value)}
                    aria-pressed={isActive}
                    className={chipClass(isActive)}
                  >
                    {filter.label}
                    <span
                      className={[
                        "rounded-full px-1.5 py-0.5 text-xs font-bold",
                        isActive ? "bg-white/20 text-white" : "bg-canvas text-muted",
                      ].join(" ")}
                    >
                      {counts[filter.value]}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-10 flex flex-wrap items-end justify-between gap-3 border-t border-line pt-8">
            <div>
              <h2 className="text-heading text-navy-900">Sessions</h2>
              <p role="status" aria-live="polite" className="mt-1 text-supporting text-muted">
                {eventList.length === events.length
                  ? `All ${events.length} sessions`
                  : `${eventList.length} of ${events.length} sessions match`}
              </p>
            </div>

            {hasActiveFilters && (
              <Button type="button" variant="ghost" size="sm" onClick={clearFilters}>
                Clear filters
              </Button>
            )}
          </div>

          {eventList.length > 0 ? (
            <ul className="mt-6 grid gap-4 lg:grid-cols-2">
              {eventList.map((event) => {
                const isExpanded = expandedEvents.includes(event.id);
                const isUpcoming = event.status === "Upcoming";
                const panelId = `event-${event.id}-details`;

                return (
                  <li key={event.id}>
                    <article className="flex h-full flex-col rounded-card border border-line bg-surface card-pad">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={isUpcoming ? "success" : "default"}>{event.status}</Badge>
                        <Badge variant="info">{event.category}</Badge>
                      </div>

                      <h3 className="mt-4 text-subheading text-navy-900">{event.title}</h3>
                      <p className="mt-2 text-supporting text-muted">{event.description}</p>

                      <dl className="mt-5 grid gap-2 rounded-card border border-line bg-canvas p-4 text-supporting text-ink sm:grid-cols-2">
                        <div className="flex items-center gap-2">
                          <CalendarDays className="h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
                          <dt className="sr-only">Date</dt>
                          <dd>{formatEventDate(event.dateTime)}</dd>
                        </div>
                        <div className="flex items-center gap-2">
                          <Clock className="h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
                          <dt className="sr-only">Start time</dt>
                          <dd>{formatEventTime(event.dateTime)}</dd>
                        </div>
                      </dl>

                      <div className="mt-5 flex min-w-0 items-center gap-3">
                        <SpeakerAvatar name={event.speaker} image={event.speakerImage} />
                        <div className="min-w-0">
                          <p className="text-meta text-subtle">Session speaker</p>
                          <p className="mt-0.5 break-words text-label text-ink">{event.speaker}</p>
                          <p className="mt-0.5 break-words text-supporting text-muted">
                            {event.speakerRole}
                          </p>
                        </div>
                      </div>

                      <div
                        id={panelId}
                        hidden={!isExpanded}
                        className="mt-5 border-t border-line pt-5"
                      >
                        <div className="animate-reveal motion-reduce:animate-none">
                          <h4 className="text-label text-ink">What the session covered</h4>
                          <ul className="mt-3 space-y-2">
                            {event.topics.map((topic) => (
                              <li key={topic} className="flex items-start gap-2 text-supporting text-muted">
                                <Check className="mt-1 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
                                <span className="min-w-0">{topic}</span>
                              </li>
                            ))}
                          </ul>
                          <p className="mt-4 text-meta text-subtle">
                            Duration: {event.durationHours} hours
                          </p>
                        </div>
                      </div>

                      <div className="mt-auto flex flex-col gap-3 pt-6 sm:flex-row">
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => toggleDetails(event.id)}
                          aria-expanded={isExpanded}
                          aria-controls={panelId}
                          className="sm:flex-1"
                        >
                          {isExpanded ? "Hide details" : "View details"}
                        </Button>

                        {isUpcoming && event.registrationUrl ? (
                          <ButtonLink to={event.registrationUrl} external className="sm:flex-1">
                            Register now
                            <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                          </ButtonLink>
                        ) : (
                          <p className="inline-flex h-11 items-center justify-center rounded-control bg-canvas px-4 text-sm font-semibold text-muted sm:flex-1">
                            {isUpcoming ? "Registration unavailable" : "Session completed"}
                          </p>
                        )}
                      </div>
                    </article>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="mt-6">
              <EmptyState
                title="No sessions found"
                description="Try another search term or change your filters to see available sessions."
                action={
                  <Button type="button" onClick={clearFilters}>
                    Clear filters
                  </Button>
                }
              />
            </div>
          )}
        </div>
      </section>
    </>
  );
}
