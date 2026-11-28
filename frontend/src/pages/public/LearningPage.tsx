"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";

import type { Course, CourseCategory, CourseLevel } from "../../types/content";
import { courseCategories, courses, getCourseCategory } from "../../data/courses";
import { usePageMeta } from "../../hooks/usePageMeta";
import {
findCourseByParam,
parseCategoryParam,
readQueryParam,
} from "../../lib/search";

const categoryStyles: Record<CourseCategory, string> = {
"Information Technology": "bg-blue-50 text-blue-700",
"Software Engineering": "bg-indigo-50 text-indigo-700",
Networking: "bg-cyan-50 text-cyan-800",
Cybersecurity: "bg-rose-50 text-rose-700",
"Cloud & DevOps": "bg-sky-50 text-sky-700",
"AI & Data": "bg-violet-50 text-violet-700",
"Business & Entrepreneurship": "bg-amber-50 text-amber-800",
Healthcare: "bg-pink-50 text-pink-700",
"Design & Creativity": "bg-fuchsia-50 text-fuchsia-700",
"Finance & Accounting": "bg-teal-50 text-teal-800",
"Career Development": "bg-purple-50 text-purple-700",
"Project Management": "bg-orange-50 text-orange-800",
"IoT & Embedded Systems": "bg-lime-50 text-lime-800",
"Blockchain & Emerging Tech": "bg-slate-100 text-slate-700",
};

const levelStyles: Record<CourseLevel, string> = {
Beginner: "bg-emerald-50 text-emerald-700",
Intermediate: "bg-amber-50 text-amber-800",
Advanced: "bg-red-50 text-red-700",
};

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

const openCourse = (course: Course | null) => {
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

if (selectedCourse) {
return (
<main className="min-h-screen bg-slate-50 px-4 py-8 sm:px-6 lg:px-10">
<div className="mx-auto max-w-5xl">
<button
type="button"
onClick={() => openCourse(null)}
className="mb-6 inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:border-blue-300 hover:text-blue-700"
>
<span aria-hidden="true">←</span> Back to courses
</button>

<section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
<div className="bg-gradient-to-r from-blue-950 via-blue-800 to-blue-600 px-6 py-10 text-white sm:px-10">
<span className="inline-flex rounded-full bg-white/15 px-3 py-1 text-xs font-semibold">
{getCourseCategory(selectedCourse)}
</span>

<h1 className="mt-4 max-w-3xl text-3xl font-bold leading-tight sm:text-4xl">
{selectedCourse.title}
</h1>

<p className="mt-4 max-w-3xl leading-7 text-blue-50">
{selectedCourse.description}
</p>

<div className="mt-5 flex flex-wrap gap-2">
<span
className={`rounded-full px-3 py-1 text-xs font-semibold ${levelStyles[selectedCourse.level]}`}
>
{selectedCourse.level}
</span>

<span className="rounded-full bg-white/15 px-3 py-1 text-xs font-medium">
Subject area: {selectedCourse.subjectArea}
</span>
</div>
</div>

<div className="grid gap-8 p-6 sm:p-10 lg:grid-cols-[1.5fr_1fr]">
<div>
<h2 className="text-xl font-bold text-slate-900">
Course overview
</h2>

<p className="mt-3 leading-7 text-slate-600">
{selectedCourse.description}
</p>

<h2 className="mt-8 text-xl font-bold text-slate-900">
Learning modules
</h2>

<div className="mt-4 space-y-3">
{selectedCourse.modules.map((module, index) => (
<article
key={module.title}
className="rounded-xl border border-slate-200 p-4"
>
<div className="flex items-start gap-3">
<span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-sm font-bold text-blue-700">
{index + 1}
</span>

<div>
<h3 className="font-semibold text-slate-900">
{module.title}
</h3>

<p className="mt-1 text-sm leading-6 text-slate-600">
{module.description}
</p>
</div>
</div>
</article>
))}
</div>

<h2 className="mt-8 text-xl font-bold text-slate-900">
Learning outcomes
</h2>

<ul className="mt-3 space-y-3">
{selectedCourse.outcomes.map((outcome) => (
<li
key={outcome}
className="flex items-start gap-3 text-sm leading-6 text-slate-600"
>
<span className="mt-0.5 text-emerald-600">✓</span>
<span>{outcome}</span>
</li>
))}
</ul>
</div>

<aside className="h-fit rounded-xl border border-slate-200 bg-slate-50 p-5">
<h2 className="text-lg font-bold text-slate-900">
Course details
</h2>

<div className="mt-5 space-y-5">
<div>
<p className="text-xs font-medium uppercase tracking-wide text-slate-500">
Course level
</p>

<p className="mt-1 font-semibold text-slate-800">
{selectedCourse.level}
</p>
</div>

<div>
<p className="text-xs font-medium uppercase tracking-wide text-slate-500">
Subject area
</p>

<p className="mt-1 font-semibold text-slate-800">
{selectedCourse.subjectArea}
</p>
</div>

<div>
<p className="text-xs font-medium uppercase tracking-wide text-slate-500">
Skills covered
</p>

<div className="mt-2 flex flex-wrap gap-2">
{selectedCourse.skills.map((skill) => (
<span
key={skill}
className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-700"
>
{skill}
</span>
))}
</div>
</div>

<div>
<p className="text-xs font-medium uppercase tracking-wide text-slate-500">
Tools & technologies
</p>

<div className="mt-2 flex flex-wrap gap-2">
{selectedCourse.tools.map((tool) => (
<span
key={tool}
className="rounded-md bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700"
>
{tool}
</span>
))}
</div>
</div>

<div>
<p className="text-xs font-medium uppercase tracking-wide text-slate-500">
Related career paths
</p>

<ul className="mt-2 space-y-2">
{selectedCourse.careers.map((career) => (
<li key={career} className="text-sm text-slate-700">
• {career}
</li>
))}
</ul>
</div>
</div>

<button
type="button"
onClick={() => {
openCourse(null);
window.scrollTo({ top: 0, behavior: "smooth" });
}}
className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm font-semibold text-blue-800 transition hover:border-blue-700 hover:bg-blue-700 hover:text-white"
>
<span>Explore more courses</span>
<span aria-hidden="true">→</span>
</button>
</aside>
</div>
</section>
</div>
</main>
);
}

return (
<main className="min-h-screen bg-slate-50">
<section className="bg-gradient-to-r from-blue-950 via-blue-800 to-blue-600 px-4 py-12 text-white sm:px-6 sm:py-16 lg:px-10">
<div className="mx-auto max-w-7xl">
<p className="text-sm font-semibold uppercase tracking-[0.18em] text-blue-200">
Upliftra Network
</p>

<h1 className="mt-3 text-3xl font-bold sm:text-4xl lg:text-5xl">
Explore Learning Opportunities
</h1>

<p className="mt-4 max-w-2xl text-sm leading-7 text-blue-100 sm:text-base">
Discover courses, develop practical skills, and explore learning
paths for your academic and professional growth.
</p>
</div>
</section>

<section className="px-4 py-8 sm:px-6 lg:px-10">
<div className="mx-auto max-w-7xl">
<div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
<form
onSubmit={(event) => {
event.preventDefault();
setAppliedSearch(search.trim());
}}
className="flex flex-col gap-4 lg:flex-row lg:items-end"
>
<div className="relative min-w-0 flex-1">
<label
htmlFor="course-search"
className="mb-2 block text-sm font-semibold text-slate-700"
>
Search learning opportunities
</label>

<div className="flex flex-col gap-2 sm:flex-row">
<div className="relative min-w-0 flex-1">
<span
className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
aria-hidden="true"
>
<svg
viewBox="0 0 24 24"
fill="none"
className="h-5 w-5"
stroke="currentColor"
strokeWidth="2"
strokeLinecap="round"
strokeLinejoin="round"
>
<circle cx="11" cy="11" r="7" />
<path d="m20 20-4-4" />
</svg>
</span>

<input
id="course-search"
type="search"
value={search}
onChange={(event) => setSearch(event.target.value)}
placeholder="Search courses, skills, tools..."
className="w-full rounded-xl border border-slate-200 bg-slate-50 py-3.5 pl-12 pr-4 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-100"
/>
</div>

<button
type="submit"
className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-blue-700 px-6 py-3.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-800 focus:outline-none focus:ring-4 focus:ring-blue-200"
>
<svg
viewBox="0 0 24 24"
fill="none"
className="h-4 w-4"
stroke="currentColor"
strokeWidth="2"
strokeLinecap="round"
strokeLinejoin="round"
aria-hidden="true"
>
<circle cx="11" cy="11" r="7" />
<path d="m20 20-4-4" />
</svg>
Search
</button>
</div>
</div>

<div className="w-full lg:w-72">
<label
htmlFor="course-category"
className="mb-2 block text-sm font-semibold text-slate-700"
>
Category
</label>

<select
id="course-category"
value={selectedCategory}
onChange={(event) => setSelectedCategory(event.target.value)}
className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3.5 text-sm text-slate-700 outline-none transition focus:border-blue-500 focus:ring-4 focus:ring-blue-100"
>
<option value="All">All categories</option>
{courseCategories.map((category) => (
<option key={category} value={category}>
{category}
</option>
))}
</select>
</div>
</form>

{(search || appliedSearch || selectedCategory !== "All") && (
<div className="mt-3 flex justify-end">
<button
type="button"
onClick={resetFilters}
className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold text-blue-700 transition hover:bg-blue-50"
>
<span aria-hidden="true">×</span>
Clear search and filters
</button>
</div>
)}
</div>

<div ref={resultsRef} className="scroll-mt-24">
{filteredCourses.length > 0 ? (
<div className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3">
{filteredCourses.map((course) => (
<article
key={course.id}
className="group flex h-full flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition duration-200 hover:-translate-y-1 hover:border-blue-200 hover:shadow-md sm:p-6"
>
<div className="flex flex-wrap items-center justify-between gap-2">
<span
className={`rounded-full px-3 py-1 text-xs font-semibold ${categoryStyles[getCourseCategory(course)]}`}
>
{getCourseCategory(course)}
</span>

<span
className={`rounded-full px-3 py-1 text-xs font-semibold ${levelStyles[course.level]}`}
>
{course.level}
</span>
</div>

<h2 className="mt-5 text-lg font-bold leading-7 text-slate-900 transition group-hover:text-blue-700">
{course.title}
</h2>

<p className="mt-2 text-xs font-medium text-slate-500">
{course.subjectArea}
</p>

<p className="mt-3 flex-1 text-sm leading-6 text-slate-600">
{course.description}
</p>

<div className="mt-5">
<p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
Key skills
</p>

<div className="mt-2 flex flex-wrap gap-2">
{course.skills.slice(0, 3).map((skill) => (
<span
key={skill}
className="rounded-md bg-slate-100 px-2.5 py-1 text-xs text-slate-700"
>
{skill}
</span>
))}

{course.skills.length > 3 && (
<span className="rounded-md bg-slate-100 px-2.5 py-1 text-xs text-slate-500">
+{course.skills.length - 3} more
</span>
)}
</div>
</div>

<button
type="button"
onClick={() => {
openCourse(course);
window.scrollTo({ top: 0, behavior: "smooth" });
}}
className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-blue-200 px-4 py-3 text-sm font-semibold text-blue-700 transition hover:border-blue-700 hover:bg-blue-700 hover:text-white"
>
View course details <span aria-hidden="true">→</span>
</button>
</article>
))}
</div>
) : (
<div className="mt-6 rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
<div className="text-3xl text-slate-400" aria-hidden="true">
⌕
</div>

<h2 className="mt-4 text-lg font-bold text-slate-900">
No courses found
</h2>

<p className="mt-2 text-sm text-slate-600">
Try a different search term or change your selected filters.
</p>

<button
type="button"
onClick={resetFilters}
className="mt-5 rounded-xl bg-blue-700 px-5 py-3 text-sm font-semibold text-white transition hover:bg-blue-800"
>
Reset filters
</button>
</div>
)}
</div>
</div>
</section>
</main>
);
}