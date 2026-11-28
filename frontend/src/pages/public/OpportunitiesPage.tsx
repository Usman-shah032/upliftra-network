import { useMemo, useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";

import type { Opportunity, OpportunityCategory } from "../../types/content";
import { opportunities, opportunityCategories } from "../../data/opportunities";
import { usePageMeta } from "../../hooks/usePageMeta";
import {
  findOpportunityByParam,
  matchesTerms,
  normalizeSearchText,
  parseCategoryParam,
  readQueryParam,
  tokenizeQuery,
} from "../../lib/search";

type Category = "All" | OpportunityCategory;

const categories: Category[] = ["All", ...opportunityCategories];

const styles: Record<OpportunityCategory, string> = {
  Jobs: "bg-blue-50 text-blue-700",
  Internships: "bg-violet-50 text-violet-700",
  Scholarships: "bg-emerald-50 text-emerald-700",
  Fellowships: "bg-amber-50 text-amber-800",
  Workshops: "bg-indigo-50 text-indigo-700",
  Competitions: "bg-rose-50 text-rose-700",
};

// Normalization and matching live in lib/search.ts, shared with the
// homepage search: every typed word (or its alias spelling) must start a
// word somewhere in the pathway text.
const normalize = normalizeSearchText;

export default function OpportunitiesPage() {
  usePageMeta(
    "Opportunities",
    "Explore career pathways on Upliftra Network: jobs, internships, scholarships, fellowships, workshops and competitions, with filters by category, level and format.",
  );

  // URL parameters (?q=, ?category=, ?item=) seed the page so links from
  // the homepage search and featured sections land on the right view.
  // Typing and filter changes stay local; only opening or closing a
  // detail view and "Clear Filters" write back to the URL.
  const [searchParams, setSearchParams] = useSearchParams();
  const urlQuery = readQueryParam(searchParams);
  const urlCategory: Category =
    parseCategoryParam(searchParams.get("category"), opportunityCategories) ??
    "All";
  const selected = findOpportunityByParam(searchParams.get("item"));

  const [searchInput, setSearchInput] = useState(urlQuery);
  const [category, setCategory] = useState<Category>(urlCategory);
  const [level, setLevel] = useState("All levels");
  const [format, setFormat] = useState("All formats");

  // Follow the URL when it changes (a new link, back/forward) without
  // touching manual edits made for the current URL.
  const [syncedUrl, setSyncedUrl] = useState({ q: urlQuery, category: urlCategory });
  if (syncedUrl.q !== urlQuery || syncedUrl.category !== urlCategory) {
    setSyncedUrl({ q: urlQuery, category: urlCategory });
    setSearchInput(urlQuery);
    setCategory(urlCategory);
  }

  const resultsRef = useRef<HTMLDivElement | null>(null);

  const openItem = (item: Opportunity | null) => {
    setSearchParams(
      (params) => {
        const next = new URLSearchParams(params);
        if (item) {
          next.set("item", String(item.id));
        } else {
          next.delete("item");
        }
        return next;
      },
      { replace: item === null },
    );
  };

  const clearFilters = () => {
    setSearchInput("");
    setCategory("All");
    setLevel("All levels");
    setFormat("All formats");
    setSearchParams(
      (params) => {
        const next = new URLSearchParams(params);
        next.delete("q");
        next.delete("category");
        return next;
      },
      { replace: true },
    );
  };

  const handleSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    requestAnimationFrame(() => {
      resultsRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    });
  };

  const filtered = useMemo(() => {
    const terms = tokenizeQuery(searchInput);

    return opportunities.filter((item) => {
      const text = normalize(
        [
          item.title,
          item.category,
          item.field,
          item.level,
          item.location,
          item.format,
          item.summary,
          item.description,
          item.eligibility,
          item.deadline,
          ...item.skills,
          ...item.benefits,
        ].join(" "),
      );

      const matchesSearch = matchesTerms(text, terms);

      const matchesCategory =
        category === "All" || item.category === category;

      const matchesLevel = level === "All levels" || item.level === level;

      const matchesFormat =
        format === "All formats" ||
        item.format.toLowerCase().includes(format.toLowerCase());

      return (
        matchesSearch &&
        matchesCategory &&
        matchesLevel &&
        matchesFormat
      );
    });
  }, [searchInput, category, level, format]);

  const renderSkills = (items: string[]) => (
    <div className="flex flex-wrap gap-2">
      {items.map((skill) => (
        <span
          key={skill}
          className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-600"
        >
          {skill}
        </span>
      ))}
    </div>
  );

  if (selected) {
    return (
      <main className="min-h-screen bg-slate-50">
        <section className="bg-gradient-to-r from-blue-950 via-blue-800 to-blue-600 px-4 py-10 text-white sm:px-8">
          <div className="mx-auto max-w-7xl">
            <button
              type="button"
              onClick={() => openItem(null)}
              className="mb-6 rounded-lg border border-white/30 px-4 py-2 text-sm hover:bg-white/10"
            >
              ← Back to Opportunities
            </button>

            <span className="rounded-full bg-white/15 px-3 py-1 text-sm">
              {selected.category}
            </span>

            <h1 className="mt-4 text-3xl font-bold sm:text-4xl">
              {selected.title}
            </h1>

            <p className="mt-2 text-blue-100">{selected.field}</p>

            <p className="mt-4 max-w-3xl leading-7 text-blue-50">
              {selected.summary}
            </p>
          </div>
        </section>

        <section className="px-4 py-8 sm:px-8">
          <div className="mx-auto grid max-w-7xl gap-6 lg:grid-cols-[1.6fr_0.8fr]">
            <div className="space-y-5">
              {[
                ["Opportunity Overview", selected.description],
                ["Eligibility and Requirements", selected.eligibility],
              ].map(([heading, content]) => (
                <article
                  key={heading}
                  className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
                >
                  <h2 className="text-xl font-bold text-slate-900">
                    {heading}
                  </h2>
                  <p className="mt-3 text-sm leading-7 text-slate-600">
                    {content}
                  </p>
                </article>
              ))}

              <article className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                <h2 className="text-xl font-bold text-slate-900">
                  Potential Benefits
                </h2>

                <ul className="mt-4 space-y-3">
                  {selected.benefits.map((benefit) => (
                    <li
                      key={benefit}
                      className="flex gap-3 text-sm text-slate-600"
                    >
                      <span className="font-bold text-blue-700">✓</span>
                      {benefit}
                    </li>
                  ))}
                </ul>
              </article>

              <p className="rounded-xl border border-blue-100 bg-blue-50 p-4 text-sm leading-6 text-slate-600">
                This is an informational pathway, not a verified live vacancy.
                Confirm availability and requirements with the relevant
                provider.
              </p>
            </div>

            <aside className="h-fit space-y-5 lg:sticky lg:top-6">
              <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                <h2 className="text-lg font-bold text-slate-900">
                  Opportunity Details
                </h2>

                {[
                  ["Category", selected.category],
                  ["Opportunity Level", selected.level],
                  ["Location", selected.location],
                  ["Format", selected.format],
                  ["Deadline", selected.deadline],
                ].map(([label, value]) => (
                  <div key={label} className="mt-4">
                    <p className="text-xs font-semibold uppercase text-slate-400">
                      {label}
                    </p>
                    <p className="mt-1 text-sm font-medium text-slate-700">
                      {value}
                    </p>
                  </div>
                ))}

                <button
                  type="button"
                  onClick={() => openItem(null)}
                  className="mt-6 w-full rounded-xl border border-slate-200 px-4 py-3 text-sm font-semibold hover:bg-blue-50"
                >
                  Explore Other Opportunities
                </button>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                <h2 className="mb-4 text-lg font-bold text-slate-900">
                  Relevant Skills
                </h2>
                {renderSkills(selected.skills)}
              </div>
            </aside>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-50">
      <section className="bg-gradient-to-r from-blue-950 via-blue-800 to-blue-600 px-4 py-10 text-white sm:px-8 lg:px-10">
        <div className="mx-auto max-w-7xl">
          <span className="rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-semibold">
            EXPLORE YOUR NEXT STEP
          </span>

          <h1 className="mt-5 text-3xl font-bold sm:text-4xl lg:text-5xl">
            Explore Opportunities
          </h1>

          <p className="mt-4 max-w-2xl text-sm leading-7 text-blue-100 sm:text-base">
            Explore career opportunities, internships, scholarships,
            fellowships, workshops and competitions.
          </p>
        </div>
      </section>

      <section className="px-4 py-8 sm:px-8 lg:px-10">
        <div className="mx-auto max-w-7xl">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
            <form
              onSubmit={handleSearch}
              className="rounded-2xl border border-blue-100 p-2 shadow-sm focus-within:border-blue-400"
            >
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="search"
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                  placeholder="Search jobs, internships, scholarships, AI, cloud..."
                  aria-label="Search opportunities"
                  className="h-12 min-w-0 flex-1 rounded-xl px-3 text-sm text-slate-800 outline-none placeholder:text-slate-400"
                />

                <button
                  type="submit"
                  className="rounded-xl bg-blue-700 px-7 py-3 text-sm font-semibold text-white transition hover:bg-blue-800"
                >
                  Search →
                </button>
              </div>
            </form>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="text-sm font-semibold text-slate-700">
                Opportunity Category
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as Category)}
                  className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 font-normal"
                >
                  {categories.map((item) => (
                    <option key={item} value={item}>
                      {item === "All" ? "All Categories" : item}
                    </option>
                  ))}
                </select>
              </label>

              <label className="text-sm font-semibold text-slate-700">
                Opportunity Level
                <select
                  value={level}
                  onChange={(e) => setLevel(e.target.value)}
                  className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 font-normal"
                >
                  {[
                    "All levels",
                    ...Array.from(new Set(opportunities.map((item) => item.level))),
                  ].map((item) => (
                    <option key={item}>{item}</option>
                  ))}
                </select>
              </label>

              <label className="text-sm font-semibold text-slate-700">
                Format
                <select
                  value={format}
                  onChange={(e) => setFormat(e.target.value)}
                  className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 font-normal"
                >
                  {[
                    "All formats",
                    "Online",
                    "Remote",
                    "Hybrid",
                    "On-site",
                    "Application-Based",
                  ].map((item) => (
                    <option key={item}>{item}</option>
                  ))}
                </select>
              </label>
            </div>

            <div className="mt-5 border-t border-slate-100 pt-4">
              <p className="mb-3 text-xs font-bold uppercase tracking-wide text-slate-400">
                Browse by Category
              </p>

              <div className="flex gap-2 overflow-x-auto pb-1">
                {categories.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setCategory(item)}
                    className={`shrink-0 rounded-full px-4 py-2 text-sm font-semibold transition ${
                      category === item
                        ? "bg-blue-700 text-white"
                        : "border border-slate-200 text-slate-600 hover:bg-blue-50"
                    }`}
                  >
                    {item === "All" ? "All Opportunities" : item}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div
            ref={resultsRef}
            className="mb-5 mt-8 scroll-mt-6 flex flex-wrap items-center justify-between gap-3"
          >
            <div>
              <h2 className="text-2xl font-bold text-slate-900">
                Discover Opportunities
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Explore options that match your interests and career goals.
              </p>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={clearFilters}
                className="text-sm font-semibold text-slate-500 hover:text-blue-700"
              >
                Clear Filters
              </button>
            </div>
          </div>

          {filtered.length > 0 ? (
            <div className="grid items-stretch gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {filtered.map((item) => (
                <article
                  key={item.id}
                  className="group flex h-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white transition hover:-translate-y-1 hover:border-blue-200 hover:shadow-lg"
                >
                  <div className="h-1.5 bg-gradient-to-r from-blue-950 via-blue-700 to-blue-400" />

                  <div className="flex flex-1 flex-col p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${styles[item.category]}`}
                      >
                        {item.category}
                      </span>

                      <span className="text-xs font-medium text-slate-500">
                        {item.level}
                      </span>
                    </div>

                    <h3 className="mt-4 text-lg font-bold leading-snug text-slate-900 group-hover:text-blue-800">
                      {item.title}
                    </h3>

                    <p className="mt-1 text-sm font-semibold text-blue-700">
                      {item.field}
                    </p>

                    <p className="mt-3 line-clamp-3 text-sm leading-6 text-slate-600">
                      {item.summary}
                    </p>

                    <div className="mt-4">
                      <p className="mb-2 text-xs font-bold uppercase text-slate-400">
                        Relevant Skills
                      </p>
                      {renderSkills(item.skills.slice(0, 3))}
                    </div>

                    <div className="mt-5 grid grid-cols-2 gap-3 border-t border-slate-100 pt-4">
                      <div>
                        <p className="text-xs text-slate-400">Location</p>
                        <p className="mt-1 text-sm text-slate-700">
                          {item.location}
                        </p>
                      </div>

                      <div>
                        <p className="text-xs text-slate-400">Format</p>
                        <p className="mt-1 text-sm text-slate-700">
                          {item.format}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        openItem(item);
                        window.scrollTo({ top: 0, behavior: "smooth" });
                      }}
                      className="mt-5 w-full rounded-xl bg-blue-700 px-4 py-3 text-sm font-semibold text-white transition hover:bg-blue-800 focus:outline-none focus:ring-4 focus:ring-blue-200"
                    >
                      View Details →
                    </button>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-5 py-14 text-center">
              <h3 className="text-lg font-bold text-slate-900">
                No Matching Opportunities
              </h3>
              <p className="mt-2 text-sm text-slate-500">
                Try a different keyword or adjust the selected filters.
              </p>
              <button
                type="button"
                onClick={clearFilters}
                className="mt-5 rounded-xl bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-800"
              >
                Reset Filters
              </button>
            </div>
          )}

          <p className="mt-6 rounded-xl border border-slate-200 bg-white p-4 text-xs leading-5 text-slate-500 sm:text-sm">
            <strong className="text-slate-700">Please note:</strong> These are
            informational opportunity pathways, not verified live vacancies
            or open applications. Confirm availability and deadlines with the
            relevant provider.
          </p>
        </div>
      </section>
    </main>
  );
}