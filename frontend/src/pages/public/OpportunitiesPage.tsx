import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, Check, MapPin } from "lucide-react";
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
import EmptyState from "../../components/feedback/EmptyState";
import InfoNotice from "../../components/feedback/InfoNotice";
import Badge from "../../components/ui/Badge";
import Button from "../../components/ui/Button";
import PageHeader from "../../components/ui/PageHeader";
import SearchInput from "../../components/ui/SearchInput";
import Select from "../../components/ui/Select";

type Category = "All" | OpportunityCategory;

const categories: Category[] = ["All", ...opportunityCategories];

const levelOptions = [
  "All levels",
  ...Array.from(new Set(opportunities.map((item) => item.level))),
].map((value) => ({ value, label: value }));

const formatOptions = [
  "All formats",
  "Online",
  "Remote",
  "Hybrid",
  "On-site",
  "Application-Based",
].map((value) => ({ value, label: value }));

// Normalization and matching live in lib/search.ts, shared with the
// homepage search: every typed word (or its alias spelling) must start a
// word somewhere in the pathway text.
const normalize = normalizeSearchText;

const chipClass = (active: boolean) =>
  [
    "inline-flex h-11 items-center rounded-full border px-4 text-sm font-semibold",
    "transition-colors duration-150",
    "focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30",
    active
      ? "border-brand-600 bg-brand-600 text-white"
      : "border-line bg-surface text-muted hover:border-brand-600 hover:text-brand-700",
  ].join(" ");

function SkillList({ items, label }: { items: string[]; label: string }) {
  return (
    <ul className="flex flex-wrap gap-2" aria-label={label}>
      {items.map((skill) => (
        <li
          key={skill}
          className="rounded-lg border border-line bg-canvas px-2.5 py-1 text-meta text-muted"
        >
          {skill}
        </li>
      ))}
    </ul>
  );
}

export default function OpportunitiesPage() {
  usePageMeta(
    "Opportunities",
    "Explore career pathways on Upliftra Network: jobs, internships, scholarships, fellowships, workshops and competitions, with filters by category, level and format.",
  );

  // URL parameters (?q=, ?category=, ?item=) seed the page so links from
  // the homepage search and featured sections land on the right view.
  // Typing and filter changes stay local; only opening or closing a
  // detail view and "Clear filters" write back to the URL.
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
  const resultsHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const detailHeadingRef = useRef<HTMLHeadingElement | null>(null);

  // Opening or closing a detail swaps the whole view, so move keyboard
  // focus to the new view's heading instead of letting it fall to <body>.
  const selectedId = selected?.id ?? null;
  const pendingFocus = useRef<"none" | "detail" | "list">("none");
  useEffect(() => {
    if (pendingFocus.current === "detail" && selectedId !== null) {
      detailHeadingRef.current?.focus();
    } else if (pendingFocus.current === "list" && selectedId === null) {
      resultsHeadingRef.current?.focus();
    }
    pendingFocus.current = "none";
  }, [selectedId]);

  const openItem = (item: Opportunity | null) => {
    pendingFocus.current = item ? "detail" : "list";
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

  const hasActiveFilters =
    searchInput !== "" ||
    category !== "All" ||
    level !== "All levels" ||
    format !== "All formats";

  if (selected) {
    const details: [string, string][] = [
      ["Category", selected.category],
      ["Opportunity level", selected.level],
      ["Location", selected.location],
      ["Format", selected.format],
      ["Deadline", selected.deadline],
    ];

    return (
      <>
        <section className="border-b border-line bg-surface">
          <div className="container-page section-y-sm">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => openItem(null)}
              className="-ml-3"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to pathways
            </Button>

            <div className="mt-6 max-w-3xl">
              <div className="flex flex-wrap items-center gap-2">
                <Badge>{selected.category}</Badge>
                <span className="text-meta text-subtle">{selected.level}</span>
              </div>
              <h1
                ref={detailHeadingRef}
                tabIndex={-1}
                className="mt-3 text-title text-navy-900 focus-visible:outline-none"
              >
                {selected.title}
              </h1>
              <p className="mt-2 text-base font-semibold text-brand-700">{selected.field}</p>
              <p className="mt-4 container-reading text-body-lg text-muted">
                {selected.summary}
              </p>
            </div>
          </div>
        </section>

        <section className="bg-canvas">
          <div className="container-page section-y-sm grid gap-10 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,0.8fr)] lg:gap-16">
            <article className="container-reading">
              <h2 className="text-subheading text-navy-900">Overview</h2>
              <p className="mt-3 text-body text-muted">{selected.description}</p>

              <h2 className="mt-8 border-t border-line pt-8 text-subheading text-navy-900">
                Eligibility and requirements
              </h2>
              <p className="mt-3 text-body text-muted">{selected.eligibility}</p>

              <h2 className="mt-8 border-t border-line pt-8 text-subheading text-navy-900">
                Potential benefits
              </h2>
              <ul className="mt-3 space-y-2">
                {selected.benefits.map((benefit) => (
                  <li key={benefit} className="flex gap-3 text-body text-muted">
                    <Check className="mt-1 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
                    <span>{benefit}</span>
                  </li>
                ))}
              </ul>

              <InfoNotice title="Informational pathway" className="mt-8">
                This is an informational pathway, not a verified live vacancy.
                Confirm availability and requirements with the relevant
                provider.
              </InfoNotice>
            </article>

            <aside className="h-fit space-y-4 lg:sticky lg:top-24">
              <div className="rounded-card border border-line bg-surface card-pad">
                <h2 className="text-subheading text-navy-900">Pathway details</h2>
                <dl className="mt-4 divide-y divide-line">
                  {details.map(([label, value]) => (
                    <div key={label} className="flex justify-between gap-4 py-3 text-supporting">
                      <dt className="text-muted">{label}</dt>
                      <dd className="text-right font-semibold text-ink">{value}</dd>
                    </div>
                  ))}
                </dl>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => openItem(null)}
                  className="mt-5 w-full"
                >
                  Explore other pathways
                </Button>
              </div>

              <div className="rounded-card border border-line bg-surface card-pad">
                <h2 className="text-subheading text-navy-900">Relevant skills</h2>
                <div className="mt-4">
                  <SkillList items={selected.skills} label="Relevant skills" />
                </div>
              </div>
            </aside>
          </div>
        </section>
      </>
    );
  }

  return (
    <>
      <PageHeader
        eyebrow="Opportunities"
        title="Explore career pathways."
        description="Jobs, internships, scholarships, fellowships, workshops and competitions: what each path involves, who it suits and the skills that help."
      />

      <section className="bg-canvas" aria-labelledby="pathway-controls-heading">
        <div className="container-page section-y-sm">
          <InfoNotice title="Informational pathways, not live vacancies.">
            These entries describe career pathways rather than verified open
            applications. Confirm availability, requirements and deadlines with
            the relevant provider.
          </InfoNotice>

          <h2 id="pathway-controls-heading" className="sr-only">
            Search and filter pathways
          </h2>

          <form onSubmit={handleSearch} className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="min-w-0 flex-1">
              <label htmlFor="pathway-search" className="mb-2 block text-label text-ink">
                Search pathways
              </label>
              <SearchInput
                id="pathway-search"
                value={searchInput}
                onChange={setSearchInput}
                placeholder="Search jobs, internships, scholarships, AI, cloud..."
                autoComplete="off"
                maxLength={200}
              />
            </div>
            <Button type="submit" className="sm:px-6">
              Search
            </Button>
          </form>

          <div className="mt-6" role="group" aria-labelledby="pathway-category-label">
            <p id="pathway-category-label" className="mb-2 text-label text-ink">
              Category
            </p>
            <div className="flex flex-wrap gap-2">
              {categories.map((item) => (
                <button
                  key={item}
                  type="button"
                  aria-pressed={category === item}
                  onClick={() => setCategory(item)}
                  className={chipClass(category === item)}
                >
                  {item === "All" ? "All categories" : item}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:max-w-2xl">
            <Select
              id="pathway-level"
              label="Opportunity level"
              options={levelOptions}
              value={level}
              onChange={(event) => setLevel(event.target.value)}
            />
            <Select
              id="pathway-format"
              label="Format"
              options={formatOptions}
              value={format}
              onChange={(event) => setFormat(event.target.value)}
            />
          </div>

          <div
            ref={resultsRef}
            className="mt-10 flex scroll-mt-24 flex-wrap items-end justify-between gap-3 border-t border-line pt-8"
          >
            <div>
              <h2
                ref={resultsHeadingRef}
                tabIndex={-1}
                className="text-heading text-navy-900 focus-visible:outline-none"
              >
                Pathways
              </h2>
              <p role="status" aria-live="polite" className="mt-1 text-supporting text-muted">
                {filtered.length === opportunities.length
                  ? `All ${opportunities.length} pathways`
                  : `${filtered.length} of ${opportunities.length} pathways match`}
              </p>
            </div>

            {hasActiveFilters && (
              <Button type="button" variant="ghost" size="sm" onClick={clearFilters}>
                Clear filters
              </Button>
            )}
          </div>

          {filtered.length > 0 ? (
            <ul className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {filtered.map((item) => (
                <li key={item.id} className="h-full">
                  <article className="flex h-full flex-col rounded-card border border-line bg-surface card-pad">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Badge>{item.category}</Badge>
                      <span className="text-meta text-subtle">{item.level}</span>
                    </div>

                    <h3 className="mt-4 text-subheading text-navy-900">{item.title}</h3>
                    <p className="mt-1 text-sm font-semibold text-brand-700">{item.field}</p>
                    <p className="mt-3 flex-1 text-supporting text-muted">{item.summary}</p>

                    <div className="mt-4">
                      <SkillList items={item.skills.slice(0, 3)} label="Relevant skills" />
                    </div>

                    <p className="mt-5 flex items-center gap-2 border-t border-line pt-4 text-meta text-subtle">
                      <MapPin className="h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
                      <span>
                        {item.location} · {item.format}
                      </span>
                    </p>

                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        openItem(item);
                        window.scrollTo({ top: 0, behavior: "smooth" });
                      }}
                      aria-label={`View details: ${item.title}`}
                      className="mt-5 w-full"
                    >
                      View details
                    </Button>
                  </article>
                </li>
              ))}
            </ul>
          ) : (
            <div className="mt-6">
              <EmptyState
                title="No matching pathways"
                description="Try a different keyword or adjust the selected filters."
                action={
                  <Button type="button" onClick={clearFilters}>
                    Reset filters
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
