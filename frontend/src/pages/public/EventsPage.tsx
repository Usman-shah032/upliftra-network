
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";

import {
  events,
  formatEventDate,
  formatEventTime,
  type EventStatus,
} from "../../data/events";
import { useNow } from "../../hooks/useNow";
import { usePageMeta } from "../../hooks/usePageMeta";
import { parseCategoryParam, readQueryParam } from "../../lib/search";

const eventCategories = Array.from(new Set(events.map((event) => event.category)));

const FLIPKART_BLUE = "#2874F0";

function SpeakerAvatar({
  name,
  image,
}: {
  name: string;
  image?: string;
}) {
  const [imageFailed, setImageFailed] = useState(false);

  const initials = name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();

  return (
    <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-blue-50 text-sm font-bold text-[#2874F0] ring-1 ring-blue-100">
      {image && !imageFailed ? (
        <img
          src={image}
          alt={name}
          className="h-full w-full object-cover"
          onError={() => setImageFailed(true)}
        />
      ) : (
        initials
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

  const [activeFilter, setActiveFilter] = useState<
    "All" | EventStatus
  >("All");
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
    "Upcoming and past Upliftra Network sessions and workshops with industry speakers, with topics, dates and registration links.",
  );

  const categories = useMemo(
    () => ["All categories", ...eventCategories],
    []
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
  }, [
    activeFilter,
    searchQuery,
    selectedCategory,
    currentTime,
  ]);

  const counts = useMemo(() => {
    const statuses = events.map((event) => {
      const endTime =
        new Date(event.dateTime).getTime() +
        event.durationHours * 60 * 60 * 1000;

      return currentTime < endTime ? "Upcoming" : "Completed";
    });

    return {
      all: events.length,
      upcoming: statuses.filter((status) => status === "Upcoming").length,
      completed: statuses.filter((status) => status === "Completed").length,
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

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900">
      {/* Page header */}
      <section className="border-b border-slate-200 bg-white">
        <div className="mx-auto max-w-7xl px-4 py-9 sm:px-6 sm:py-12 lg:px-8">
          <div className="max-w-3xl">
            <p
              className="mb-3 text-sm font-bold uppercase tracking-[0.14em]"
              style={{ color: FLIPKART_BLUE }}
            >
              Upliftra Network
            </p>

            <h1 className="text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl lg:text-5xl">
              Events & Practical Sessions
            </h1>

            <p className="mt-4 max-w-2xl text-base leading-7 text-slate-600 sm:text-lg">
              Learn from industry speakers, explore practical skills, and
              discover sessions designed to support your professional growth.
            </p>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-3">
            {[
              { label: "All Events", value: counts.all },
              { label: "Upcoming", value: counts.upcoming },
              { label: "Completed", value: counts.completed },
            ].map((item) => (
              <div
                key={item.label}
                className="rounded-xl border border-slate-200 bg-slate-50 px-5 py-4"
              >
                <p className="text-sm font-medium text-slate-500">
                  {item.label}
                </p>
                <p className="mt-1 text-2xl font-bold text-slate-950">
                  {item.value}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Event listing */}
      <section className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
        <div className="mb-6">
          <h2 className="text-xl font-bold text-slate-950 sm:text-2xl">
            Explore Events
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Search sessions and filter events by status or category.
          </p>
        </div>

        {/* Search and category filter */}
        <div className="mb-5 grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1fr)_240px]">
          <div className="relative">
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400"
            >
              <circle cx="10.8" cy="10.8" r="6.8" />
              <path d="m16 16 4.2 4.2" />
            </svg>

            <input
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Search by event, speaker, or skill..."
              aria-label="Search events"
              className="h-12 w-full rounded-lg border border-slate-300 bg-white pl-11 pr-4 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-[#2874F0] focus:ring-2 focus:ring-blue-100"
            />
          </div>

          <select
            value={selectedCategory}
            onChange={(event) => setSelectedCategory(event.target.value)}
            aria-label="Filter by category"
            className="h-12 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 outline-none focus:border-[#2874F0] focus:ring-2 focus:ring-blue-100"
          >
            {categories.map((category) => (
              <option key={category} value={category}>
                {category}
              </option>
            ))}
          </select>
        </div>

        {/* Status tabs */}
        <div className="mb-7 flex flex-wrap items-center gap-2">
          {(
            [
              { label: "All Events", value: "All" },
              { label: "Upcoming", value: "Upcoming" },
              { label: "Completed", value: "Completed" },
            ] as const
          ).map((filter) => {
            const isActive = activeFilter === filter.value;

            return (
              <button
                key={filter.value}
                type="button"
                onClick={() => setActiveFilter(filter.value)}
                aria-pressed={isActive}
                className={`rounded-lg border px-4 py-2.5 text-sm font-semibold transition focus:outline-none focus:ring-2 focus:ring-blue-200 ${
                  isActive
                    ? "border-[#2874F0] bg-[#2874F0] text-white"
                    : "border-slate-200 bg-white text-slate-600 hover:border-blue-300 hover:text-[#2874F0]"
                }`}
              >
                {filter.label}
              </button>
            );
          })}

          {(searchQuery ||
            selectedCategory !== "All categories" ||
            activeFilter !== "All") && (
            <button
              type="button"
              onClick={clearFilters}
              className="ml-auto rounded-lg px-3 py-2.5 text-sm font-semibold text-slate-600 underline-offset-4 hover:text-[#2874F0] hover:underline"
            >
              Clear filters
            </button>
          )}
        </div>

        {/* Event cards */}
        {eventList.length > 0 ? (
          <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
            {eventList.map((event) => {
              const isExpanded = expandedEvents.includes(event.id);
              const isUpcoming = event.status === "Upcoming";

              return (
                <article
                  key={event.id}
                  className="flex h-full min-w-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm transition hover:border-blue-200 hover:shadow-md"
                >
                  <div className="h-1.5 w-full bg-[#2874F0]" />

                  <div className="flex flex-1 flex-col p-5 sm:p-6">
                    {/* Status and category */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center rounded-md px-2.5 py-1 text-xs font-bold ${
                          isUpcoming
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {event.status}
                      </span>

                      <span className="max-w-full rounded-md bg-blue-50 px-2.5 py-1 text-xs font-semibold text-[#1D5FC7]">
                        {event.category}
                      </span>
                    </div>

                    {/* Title and description */}
                    <h3 className="mt-4 break-words text-xl font-bold leading-snug text-slate-950 sm:text-2xl">
                      {event.title}
                    </h3>

                    <p className="mt-3 text-sm leading-6 text-slate-600">
                      {event.description}
                    </p>

                    {/* Date and time */}
                    <div className="mt-5 grid grid-cols-1 gap-3 rounded-lg bg-slate-50 p-4 sm:grid-cols-2">
                      <div className="flex min-w-0 items-start gap-3">
                        <span className="mt-0.5 text-[#2874F0]" aria-hidden="true">
                          <svg
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.8"
                            className="h-5 w-5"
                          >
                            <rect x="3.5" y="5" width="17" height="15" rx="2" />
                            <path d="M7.5 3v4M16.5 3v4M3.5 9h17" />
                          </svg>
                        </span>
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-slate-500">
                            Date
                          </p>
                          <p className="mt-1 break-words text-sm font-semibold text-slate-800">
                            {formatEventDate(event.dateTime)}
                          </p>
                        </div>
                      </div>

                      <div className="flex min-w-0 items-start gap-3">
                        <span className="mt-0.5 text-[#2874F0]" aria-hidden="true">
                          <svg
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.8"
                            className="h-5 w-5"
                          >
                            <circle cx="12" cy="12" r="9" />
                            <path d="M12 7v5l3.5 2" />
                          </svg>
                        </span>
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-slate-500">
                            Start time
                          </p>
                          <p className="mt-1 break-words text-sm font-semibold text-slate-800">
                            {formatEventTime(event.dateTime)}
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Speaker */}
                    <div className="mt-5 flex min-w-0 items-center gap-3">
                      <SpeakerAvatar
                        name={event.speaker}
                        image={event.speakerImage}
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-slate-500">
                          Session speaker
                        </p>
                        <p className="mt-0.5 break-words text-sm font-bold text-slate-900">
                          {event.speaker}
                        </p>
                        <p className="mt-0.5 break-words text-xs leading-5 text-slate-600">
                          {event.speakerRole}
                        </p>
                      </div>
                    </div>

                    {/* Expandable details */}
                    {isExpanded && (
                      <div className="mt-5 rounded-lg border border-slate-200 p-4">
                        <h4 className="text-sm font-bold text-slate-900">
                          What the session covered
                        </h4>

                        <ul className="mt-3 space-y-2">
                          {event.topics.map((topic) => (
                            <li
                              key={topic}
                              className="flex items-start gap-2 text-sm leading-5 text-slate-600"
                            >
                              <span
                                className="mt-1 font-bold text-[#2874F0]"
                                aria-hidden="true"
                              >
                                ✓
                              </span>
                              <span className="min-w-0">{topic}</span>
                            </li>
                          ))}
                        </ul>

                        <p className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-500">
                          Duration: {event.durationHours} hours
                        </p>
                      </div>
                    )}

                    {/* Actions */}
                    <div className="mt-auto flex flex-wrap gap-3 pt-6">
                      <button
                        type="button"
                        onClick={() => toggleDetails(event.id)}
                        aria-expanded={isExpanded}
                        className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:border-[#2874F0] hover:text-[#2874F0] focus:outline-none focus:ring-2 focus:ring-blue-200"
                      >
                        {isExpanded ? "Hide details" : "View details"}
                        <span aria-hidden="true">
                          {isExpanded ? "−" : "+"}
                        </span>
                      </button>

                      {isUpcoming && event.registrationUrl ? (
                        <a
                          href={event.registrationUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-11 flex-1 items-center justify-center rounded-lg bg-[#2874F0] px-4 py-2.5 text-center text-sm font-semibold text-white transition hover:bg-[#1D5FC7] focus:outline-none focus:ring-2 focus:ring-blue-300 focus:ring-offset-2"
                        >
                          Register now
                          <span className="ml-2" aria-hidden="true">
                            ↗
                          </span>
                        </a>
                      ) : (
                        <span className="inline-flex min-h-11 flex-1 items-center justify-center rounded-lg bg-slate-100 px-4 py-2.5 text-center text-sm font-semibold text-slate-500">
                          {isUpcoming ? "Registration unavailable" : "Session completed"}
                        </span>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white px-5 py-12 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-blue-50 text-[#2874F0]">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                className="h-6 w-6"
                aria-hidden="true"
              >
                <circle cx="10.8" cy="10.8" r="6.8" />
                <path d="m16 16 4.2 4.2" />
              </svg>
            </div>

            <h3 className="mt-4 text-lg font-bold text-slate-900">
              No events found
            </h3>

            <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-600">
              Try another search term or change your filters to see available
              events.
            </p>

            <button
              type="button"
              onClick={clearFilters}
              className="mt-5 inline-flex min-h-11 items-center justify-center rounded-lg bg-[#2874F0] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#1D5FC7] focus:outline-none focus:ring-2 focus:ring-blue-300 focus:ring-offset-2"
            >
              Clear filters
            </button>
          </div>
        )}
      </section>
    </main>
  );
}
