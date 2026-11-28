import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, Check } from "lucide-react";
import { useSearchParams } from "react-router-dom";

import type { Course } from "../../types/content";
import { courseCategories, courses, getCourseCategory } from "../../data/courses";
import { usePageMeta } from "../../hooks/usePageMeta";
import {
  findCourseByParam,
  parseCategoryParam,
  readQueryParam,
} from "../../lib/search";
import EmptyState from "../../components/feedback/EmptyState";
import InfoNotice from "../../components/feedback/InfoNotice";
import Badge from "../../components/ui/Badge";
import Button from "../../components/ui/Button";
import PageHeader from "../../components/ui/PageHeader";
import SearchInput from "../../components/ui/SearchInput";
import Select from "../../components/ui/Select";

const categoryOptions = [
  { value: "All", label: "All categories" },
  ...courseCategories.map((category) => ({ value: category, label: category })),
];

function Chips({ items, label }: { items: string[]; label: string }) {
  return (
    <ul className="flex flex-wrap gap-2" aria-label={label}>
      {items.map((item) => (
        <li
          key={item}
          className="rounded-lg border border-line bg-canvas px-2.5 py-1 text-meta text-muted"
        >
          {item}
        </li>
      ))}
    </ul>
  );
}

export default function LearningPage() {
  usePageMeta(
    "Learning",
    "Browse Upliftra Network courses and learning paths across technology, AI and data, business, healthcare, design, finance and career development.",
  );

  // URL parameters (?q=, ?category=, ?item=) seed the page so links from
  // the homepage search and featured sections land on the right view.
  // Typing and filter changes stay local; only opening or closing a
  // course and "Clear search and filters" write back to the URL.
  const [searchParams, setSearchParams] = useSearchParams();
  const urlQuery = readQueryParam(searchParams);
  const urlCategory: string =
    parseCategoryParam(searchParams.get("category"), courseCategories) ?? "All";
  const selectedCourse = findCourseByParam(searchParams.get("item"));

  const resultsRef = useRef<HTMLDivElement | null>(null);
  const resultsHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const detailHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const [search, setSearch] = useState(urlQuery);
  const [appliedSearch, setAppliedSearch] = useState(urlQuery);
  const [selectedCategory, setSelectedCategory] = useState(urlCategory);

  // Follow the URL when it changes (a new link, back/forward) without
  // touching manual edits made for the current URL.
  const [syncedUrl, setSyncedUrl] = useState({ q: urlQuery, category: urlCategory });
  if (syncedUrl.q !== urlQuery || syncedUrl.category !== urlCategory) {
    setSyncedUrl({ q: urlQuery, category: urlCategory });
    setSearch(urlQuery);
    setAppliedSearch(urlQuery);
    setSelectedCategory(urlCategory);
  }

  // Opening or closing a course swaps the whole view, so move keyboard
  // focus to the new view's heading instead of letting it fall to <body>.
  const selectedId = selectedCourse?.id ?? null;
  const pendingFocus = useRef<"none" | "detail" | "list">("none");
  useEffect(() => {
    if (pendingFocus.current === "detail" && selectedId !== null) {
      detailHeadingRef.current?.focus();
    } else if (pendingFocus.current === "list" && selectedId === null) {
      resultsHeadingRef.current?.focus();
    }
    pendingFocus.current = "none";
  }, [selectedId]);

  const openCourse = (course: Course | null) => {
    pendingFocus.current = course ? "detail" : "list";
    setSearchParams(
      (params) => {
        const next = new URLSearchParams(params);
        if (course) {
          next.set("item", String(course.id));
        } else {
          next.delete("item");
        }
        return next;
      },
      { replace: course === null },
    );
  };

  const filteredCourses = useMemo(() => {
    const query = appliedSearch.trim().toLowerCase();

    return courses.filter((course) => {
      const matchesSearch =
        !query ||
        course.title.toLowerCase().includes(query) ||
        course.description.toLowerCase().includes(query) ||
        course.subjectArea.toLowerCase().includes(query) ||
        course.skills.some((skill) => skill.toLowerCase().includes(query)) ||
        course.tools.some((tool) => tool.toLowerCase().includes(query)) ||
        course.careers.some((career) => career.toLowerCase().includes(query));

      const matchesCategory =
        selectedCategory === "All" ||
        getCourseCategory(course) === selectedCategory;

      return matchesSearch && matchesCategory;
    });
  }, [appliedSearch, selectedCategory]);

  useEffect(() => {
    if (appliedSearch.trim() || selectedCategory !== "All") {
      requestAnimationFrame(() => {
        resultsRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
      });
    }
  }, [appliedSearch, selectedCategory, filteredCourses.length]);

  const resetFilters = () => {
    setSearch("");
    setAppliedSearch("");
    setSelectedCategory("All");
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

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAppliedSearch(search.trim());
  };

  const hasActiveFilters = search !== "" || appliedSearch !== "" || selectedCategory !== "All";

  if (selectedCourse) {
    const category = getCourseCategory(selectedCourse);

    return (
      <>
        <section className="border-b border-line bg-surface">
          <div className="container-page section-y-sm">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => openCourse(null)}
              className="-ml-3"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to courses
            </Button>

            <div className="mt-6 max-w-3xl">
              <div className="flex flex-wrap items-center gap-2">
                <Badge>{category}</Badge>
                <span className="text-meta text-subtle">{selectedCourse.level}</span>
              </div>
              <h1
                ref={detailHeadingRef}
                tabIndex={-1}
                className="mt-3 text-title text-navy-900 focus-visible:outline-none"
              >
                {selectedCourse.title}
              </h1>
              <p className="mt-2 text-base font-semibold text-brand-700">
                {selectedCourse.subjectArea}
              </p>
              <p className="mt-4 container-reading text-body-lg text-muted">
                {selectedCourse.description}
              </p>
            </div>
          </div>
        </section>

        <section className="bg-canvas">
          <div className="container-page section-y-sm grid gap-10 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,0.8fr)] lg:gap-16">
            <article className="container-reading">
              <h2 className="text-subheading text-navy-900">Learning modules</h2>
              <ol className="mt-4 space-y-3">
                {selectedCourse.modules.map((module, index) => {
                  // Generated outlines already number their module titles
                  // ("1. Foundations …"); only hand-written ones need a marker.
                  const titleIsNumbered = /^\d+\./.test(module.title);
                  return (
                  <li
                    key={module.title}
                    className="flex gap-4 rounded-card border border-line bg-surface p-4 sm:p-5"
                  >
                    <span
                      aria-hidden="true"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-bold text-brand-700"
                    >
                      {titleIsNumbered ? <Check className="h-4 w-4" /> : index + 1}
                    </span>
                    <div className="min-w-0">
                      <h3 className="text-label text-ink sm:text-base">
                        {!titleIsNumbered && <span className="sr-only">Module {index + 1}: </span>}
                        {module.title}
                      </h3>
                      <p className="mt-1 text-supporting text-muted">{module.description}</p>
                    </div>
                  </li>
                  );
                })}
              </ol>

              <h2 className="mt-8 border-t border-line pt-8 text-subheading text-navy-900">
                Learning outcomes
              </h2>
              <ul className="mt-3 space-y-2">
                {selectedCourse.outcomes.map((outcome) => (
                  <li key={outcome} className="flex gap-3 text-body text-muted">
                    <Check className="mt-1 h-4 w-4 shrink-0 text-success-600" aria-hidden="true" />
                    <span>{outcome}</span>
                  </li>
                ))}
              </ul>

              <InfoNotice title="Course outlines are free to browse." className="mt-8">
                Enrolment, progress tracking and certificates are not available
                yet and will arrive with accounts.
              </InfoNotice>
            </article>

            <aside className="h-fit space-y-4 lg:sticky lg:top-24">
              <div className="rounded-card border border-line bg-surface card-pad">
                <h2 className="text-subheading text-navy-900">Course details</h2>
                <dl className="mt-4 divide-y divide-line">
                  <div className="flex justify-between gap-4 py-3 text-supporting">
                    <dt className="text-muted">Level</dt>
                    <dd className="text-right font-semibold text-ink">{selectedCourse.level}</dd>
                  </div>
                  <div className="flex justify-between gap-4 py-3 text-supporting">
                    <dt className="text-muted">Subject area</dt>
                    <dd className="text-right font-semibold text-ink">{selectedCourse.subjectArea}</dd>
                  </div>
                  <div className="flex justify-between gap-4 py-3 text-supporting">
                    <dt className="text-muted">Modules</dt>
                    <dd className="text-right font-semibold text-ink">{selectedCourse.modules.length}</dd>
                  </div>
                </dl>
              </div>

              <div className="rounded-card border border-line bg-surface card-pad">
                <h2 className="text-subheading text-navy-900">Skills covered</h2>
                <div className="mt-4">
                  <Chips items={selectedCourse.skills} label="Skills covered" />
                </div>
                <h2 className="mt-6 text-subheading text-navy-900">Tools and technologies</h2>
                <div className="mt-4">
                  <Chips items={selectedCourse.tools} label="Tools and technologies" />
                </div>
              </div>

              <div className="rounded-card border border-line bg-surface card-pad">
                <h2 className="text-subheading text-navy-900">Related career paths</h2>
                <ul className="mt-3 space-y-2">
                  {selectedCourse.careers.map((career) => (
                    <li key={career} className="flex gap-2 text-supporting text-ink">
                      <Check className="mt-1 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
                      <span>{career}</span>
                    </li>
                  ))}
                </ul>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    openCourse(null);
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                  className="mt-5 w-full"
                >
                  Explore more courses
                </Button>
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
        eyebrow="Learning Hub"
        title="Explore learning opportunities."
        description="Discover courses, develop practical skills and explore learning paths for your academic and professional growth. Course outlines are free to browse; enrolment, progress tracking and certificates arrive with accounts."
      />

      <section className="bg-canvas" aria-labelledby="course-controls-heading">
        <div className="container-page section-y-sm">
          <h2 id="course-controls-heading" className="sr-only">
            Search and filter courses
          </h2>

          <form
            onSubmit={handleSubmit}
            className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem] lg:items-end"
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="min-w-0 flex-1">
                <label htmlFor="course-search" className="mb-2 block text-label text-ink">
                  Search learning opportunities
                </label>
                <SearchInput
                  id="course-search"
                  value={search}
                  onChange={setSearch}
                  placeholder="Search courses, skills, tools..."
                  autoComplete="off"
                  maxLength={200}
                />
              </div>
              <Button type="submit" className="sm:px-6">
                Search
              </Button>
            </div>

            <Select
              id="course-category"
              label="Category"
              options={categoryOptions}
              value={selectedCategory}
              onChange={(event) => setSelectedCategory(event.target.value)}
            />
          </form>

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
                Courses
              </h2>
              <p role="status" aria-live="polite" className="mt-1 text-supporting text-muted">
                {filteredCourses.length === courses.length
                  ? `All ${courses.length} courses`
                  : `${filteredCourses.length} of ${courses.length} courses match`}
              </p>
            </div>

            {hasActiveFilters && (
              <Button type="button" variant="ghost" size="sm" onClick={resetFilters}>
                Clear search and filters
              </Button>
            )}
          </div>

          {filteredCourses.length > 0 ? (
            <ul className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {filteredCourses.map((course) => (
                <li key={course.id} className="h-full">
                  <article className="flex h-full flex-col rounded-card border border-line bg-surface card-pad">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Badge>{getCourseCategory(course)}</Badge>
                      <span className="text-meta text-subtle">{course.level}</span>
                    </div>

                    <h3 className="mt-4 text-subheading text-navy-900">{course.title}</h3>
                    <p className="mt-1 text-meta text-subtle">{course.subjectArea}</p>
                    <p className="mt-3 flex-1 text-supporting text-muted">{course.description}</p>

                    <div className="mt-4">
                      <Chips items={course.skills.slice(0, 3)} label="Key skills" />
                      {course.skills.length > 3 && (
                        <p className="mt-2 text-meta text-subtle">
                          +{course.skills.length - 3} more skills in the outline
                        </p>
                      )}
                    </div>

                    <p className="mt-5 border-t border-line pt-4 text-meta text-subtle">
                      {course.modules.length} modules · {course.careers[0]}
                    </p>

                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        openCourse(course);
                        window.scrollTo({ top: 0, behavior: "smooth" });
                      }}
                      aria-label={`View course outline: ${course.title}`}
                      className="mt-5 w-full"
                    >
                      View course outline
                    </Button>
                  </article>
                </li>
              ))}
            </ul>
          ) : (
            <div className="mt-6">
              <EmptyState
                title="No courses found"
                description="Try a different search term or change the selected category."
                action={
                  <Button type="button" onClick={resetFilters}>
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
