# Upliftra Network — Phase 0: Codebase Analysis & Technical Implementation Plan

Date: 24 November 2026
Scope: analysis only. No source file was modified, created, deleted or installed for this report. This document is the only file added.

Everything below was verified by reading the files in the repository and running the existing `lint` and `tsc` commands. Where something could not be verified from the codebase it is marked **Cannot verify**.

---

## 1. Project Technology Stack

| Area | Finding | Source |
|---|---|---|
| Frontend framework | React 19.2 | `frontend/package.json` |
| Language | TypeScript 6.0 (frontend), TypeScript 7.0 (backend), strict mode, `verbatimModuleSyntax`, `noUnusedLocals` | `tsconfig.app.json`, `backend/tsconfig.json` |
| Build tool | Vite 8.3 (rolldown-based) with `@vitejs/plugin-react` 6 | `vite.config.ts` |
| Styling | Tailwind CSS 4.3 via `@tailwindcss/vite`; design tokens in `@theme` in `src/styles/index.css` | `styles/index.css` |
| UI component library | None external. An in-house set of 28 components in `components/ui`, 6 in `components/feedback`, 2 in `components/navigation` | folder listing |
| Icons | lucide-react 1.55 | `package.json` |
| Font | Inter Variable, self-hosted via `@fontsource-variable/inter`, imported in `main.tsx` | `main.tsx` |
| Routing | react-router-dom 7.18, `createBrowserRouter` + `RouterProvider` (data router) | `app/router.tsx` |
| State management | None. Only local `useState` in pages. `src/context`, `src/lib`, `src/services`, `src/types` are empty folders | folder listing |
| API layer / HTTP client | None. No `fetch`, `axios` or service module anywhere in `frontend/src` (grep confirmed) | grep |
| Backend | Express 5.2, helmet, cors, dotenv, zod (installed, unused). One file, one route: `GET /health` | `backend/src/index.ts` |
| Database | None. No ORM, no schema, no connection code | grep for prisma/mongoose/pg/sqlite: no hits |
| Authentication provider | None. No auth library, no session, no token handling | grep |
| AI integrations | None in the current codebase. (The deleted `upliftra-network/` folder had a Gemini integration; it is gone from disk and pending removal from git) | `git status` |
| Deployment configuration | None. No Dockerfile, vercel/netlify config, CI workflow or `.env` files. `.env.example` does not exist for either app | find |
| Lint | ESLint 10 with `typescript-eslint`, `react-hooks` 7, `react-refresh`. Passes with 0 errors | `npm run lint` |
| Typecheck | `tsc -b` passes | run today |
| Node | Machine has 22.11.0; root `package.json` engines says ≥ 22.12 (Vite 8 requirement). Vite prints a warning but builds | `node -v` |
| Monorepo tooling | Root `package.json` with `concurrently` scripts (`dev`, `build`, `lint`). No workspaces; each app has its own lockfile | root `package.json` |

Version control state: the last commit is `b4b8edf` (October). All restructure work from 12 November, plus the deletion of the old `upliftra-network/` folder, is **uncommitted**. This is the single biggest operational risk (see §8).

---

## 2. Complete Folder Structure Overview

```
upliftra-network-new/
├── .claude/launch.json         Dev-server launch config for the Claude desktop app (tooling only)
├── .gitignore                  node_modules, .env*, dist, build, coverage
├── package.json                Root scripts (concurrently); no workspaces
├── docs/                       Audit (12 Nov), change log (12 Nov), original logo, this report
├── backend/
│   ├── src/index.ts            Express app: helmet, cors(), json, GET /health, listen
│   ├── package.json            dev = tsx watch; build = tsc; typecheck
│   └── tsconfig.json           NodeNext, strict
└── frontend/
    ├── index.html              Title, meta description, OG tags, theme-color, favicon
    ├── vite.config.ts          react + tailwind plugins only (no aliases, no proxy)
    ├── eslint.config.js
    ├── public/                 favicon.svg, icons.svg (unreferenced), hero-background.mp4 (647 KB)
    └── src/
        ├── main.tsx            Mounts RouterProvider; imports font + styles
        ├── app/router.tsx      All routes (see §4)
        ├── assets/             upliftra-logo.png (438×240, 51 KB)
        ├── styles/index.css    @theme tokens (brand, navy, ink, muted, line, canvas, success, danger, shadows, font) + @layer base
        ├── config/site.ts      Brand name/tagline/description/region, WhatsApp link, primaryNav, footerNav
        ├── data/events.ts      EventItem type, 2 real events, status/date helpers
        ├── hooks/
        │   ├── usePageMeta.ts  document.title + meta description per page
        │   └── useNow.ts       Render-safe clock (useSyncExternalStore, 1-minute tick)
        ├── layouts/
        │   ├── RootLayout.tsx  ScrollToTop + Outlet
        │   ├── PublicLayout.tsx  Navbar + Outlet + Footer
        │   ├── AuthLayout.tsx  Split brand panel + form column (raw hex styling)
        │   ├── PortalLayout.tsx  Bare wrapper (no sidebar, no auth)
        │   └── ErrorLayout.tsx Navbar + NotFoundPage + Footer (router errorElement)
        ├── components/
        │   ├── layout/         Navbar (desktop + mobile menu), Footer, ScrollToTop
        │   ├── landing/        10 homepage sections + SectionHeading
        │   ├── ui/             Button, ButtonLink, Card, Input, Select, Modal, Tabs, Table, … (28)
        │   ├── feedback/       Alert, EmptyState, ErrorState, LoadingOverlay, Skeleton, Toast
        │   └── navigation/     Breadcrumbs, Pagination
        ├── pages/
        │   ├── public/         HomePage, OpportunitiesPage, MentorsPage, LearningPage, EventsPage, AboutPage, NotFoundPage
        │   ├── auth/           LoginPage, RegisterPage, ForgotPasswordPage, ResetPasswordPage, VerifyEmailPage
        │   └── portal/         PortalHomePage (placeholder)
        ├── context/  lib/  services/  types/     Empty, reserved
        └── (no tests folder)
```

Purpose notes:
- `components/ui` and `components/feedback` are a ready-made design-system layer. Today only `ButtonLink` is imported outside `components/`; the other 33 components are unused by any page.
- `data/` is the intended home for static content until an API exists. Only events live there; Opportunities and Learning content is still inline in their page files.
- `pages/auth` are visual forms only (see §5).

---

## 3. Existing Homepage Analysis

File: `frontend/src/pages/public/HomePage.tsx` (39 lines). It composes ten section components from `components/landing/` and sets the meta description via `usePageMeta`. No state, no data fetching.

| # | Section (file) | What exists | How it works | What can be improved | Reusable? |
|---|---|---|---|---|---|
| 0 | Header / Navigation (`layout/Navbar.tsx`) | Logo, 6 links (Home, Opportunities, Mentors, Learning, Events, About), Sign in, Join; mobile hamburger panel | `primaryNav` from `config/site.ts`; `NavLink` active state; closes on route change and Escape; `aria-expanded/controls` | No place for a logged-in state (avatar, dashboard link, sign out) because no auth exists. No search entry point. No "For organizations" link. | Yes, as is; extend with an auth-aware right side later |
| 1 | Hero (`HeroSection.tsx`) | Eyebrow, two-line H1, paragraph, 3 CTAs (Explore opportunities → `/opportunities`, Find a mentor → `/mentors`, Join → `/register`), audience list | Background `<video>` with navy gradient overlay; `motion-reduce:hidden` on video; `ButtonLink` variants | No search box. No poster image (first paint is plain navy until video loads). Video is 647 KB and autoplays on mobile data. No role-based entry points. | Yes |
| 2 | Search functionality | **None on the homepage.** Per-page search exists in Opportunities (text + category/level/format selects), Learning (text + category), Events (text + category + status). Mentors uses `useSearchParams` only to select a guidance tab. | Each page filters its own static array in memory | A homepage search would need a shared index across the three data sets; today those data sets live in three different files with three different shapes | `ui/SearchInput.tsx` exists (debounced, clearable) and is unused |
| 3 | About / Intro (`IntroSection.tsx`) | Eyebrow, heading, paragraph, Learn/Connect/Grow pillars with icons, link to `/about` | Static `pillars` array | Copy is fine; could link each pillar to its module | Yes |
| 4 | Services / Platform (`ModulesSection.tsx`) | 6 cards: Opportunities, Mentorship, Learning Hub, Events (status `live`, link), Community, Startup Ecosystem (status `soon`, no link) | Static `modules` array; `Link` wrapper only for live modules; status badge | This is the natural place to add AI Mentor Matching and AI Career Coach as `soon` cards without inventing functionality | Yes, extend the array |
| 5 | How it works (`HowItWorksSection.tsx`) | 4 numbered steps (account → profile → explore → connect) | Static `steps` array, `<ol>` | Steps 1–2 describe features that do not work yet (registration). Acceptable as a roadmap statement, but wording should not promise a live account system | Yes |
| 6 | User roles / Who it is for (`AudienceSection.tsx`) | 6 cards (students & graduates, professionals, mentors & trainers, companies & recruiters, universities, organizations & startups) each with CTA | Static array; CTAs go to `/opportunities`, `/learning`, `/register`, `/about` | This is the best base for a "Portal Access" section: same six audiences, but it must route to real role entry points once they exist | Yes, could be upgraded into Portal Access |
| 7 | Featured / Events (`SessionsSection.tsx`) | Latest 3 events from `data/events.ts` with Upcoming/Completed badge, date, time, speaker; honest empty state | `useNow()` + `getEventStatus`; `sortEventsByDate` | Both events are past, so the section shows only "Completed". There is no featured opportunities or featured courses block because that data is not shared | Yes; pattern can be copied for opportunities/courses once their data is extracted |
| 8 | Organizations (`PartnersSection.tsx`) | Dark section, 3 partner types with bullet lists, CTAs Join as company/recruiter → `/register`, Learn more → `/about` | Static array | No partner inquiry form or contact route exists, so "Learn more" lands on About, which has no partnership content | Yes |
| 9 | Community benefits (`CommunitySection.tsx`) | Two cards: WhatsApp community (external link from `site.links`), become a mentor/speaker → `/register` | `ButtonLink external` | Uses one raw hex for WhatsApp green (3 occurrences); could become a `success`/custom token | Yes |
| 10 | Learning section | No dedicated homepage block; Learning is one module card | — | A "Featured courses" block needs Learning data extracted out of the 1,447-line page | — |
| 11 | FAQ (`FaqSection.tsx`) | 6 questions, accordion, `id="faq"`, reachable via `/#faq` | `useState` open index; `aria-expanded/controls`; `hidden` panels | Questions are hard-coded in the component; could move to `data/faqs.ts` so About/Contact can reuse them | Yes |
| 12 | Contact section | **None.** No contact page, no email address, no form anywhere | — | Needed by the vision (Contact page) and by the Partners section | — |
| 13 | Final CTA (`FinalCtaSection.tsx`) | Dark rounded panel, Create profile → `/register`, Explore → `/opportunities` | Static | Fine | Yes |
| 14 | Footer (`layout/Footer.tsx`) | Brand blurb, WhatsApp link, 3 columns from `footerNav`, copyright, note that Privacy/Terms are being prepared | Config-driven | Needs Privacy, Terms, Contact once they exist; no social links yet (vision asks for them) | Yes |

Testimonials: none exist, and no real testimonials are available in the codebase. Trust/verification: none.

Reusable building blocks already in place for a homepage enhancement: `SectionHeading` (eyebrow/title/description, light/dark tone, left/center), `ButtonLink` (5 variants, 2 sizes, internal/external), the `data/events.ts` pattern, `usePageMeta`, `useNow`, and the whole unused `ui`/`feedback` library (`Card`, `Badge`, `SearchInput`, `Tabs`, `Skeleton`, `EmptyState`).

---

## 4. Existing Routes and Navigation

Source of truth: `frontend/src/app/router.tsx`.

| Category | Route | Element | Layout | Notes |
|---|---|---|---|---|
| Public | `/` | HomePage | PublicLayout | |
| Public | `/opportunities` | OpportunitiesPage | PublicLayout | List + in-page detail panel; no `/opportunities/:id` |
| Public | `/mentors` | MentorsPage | PublicLayout | Explainer; no mentor list; no `/mentors/:id` |
| Public | `/learning` | LearningPage | PublicLayout | List + modal detail; no `/learning/:id` |
| Public | `/events` | EventsPage | PublicLayout | No `/events/:id`; registration is an external Google Form |
| Public | `/about` | AboutPage | PublicLayout | |
| Public | `*` | NotFoundPage | PublicLayout | Catch-all inside the public group; `errorElement: ErrorLayout` on the same group |
| Authentication | `/login`, `/register`, `/forgot-password`, `/reset-password`, `/verify-email` | respective pages | AuthLayout | All UI-only |
| Portal | `/portal` | PortalHomePage | PortalLayout | Placeholder card; **not protected**; reachable by anyone |
| Student / Professional / Mentor / Recruiter / Admin | — | — | — | **No routes exist** |

Findings:
- **Dashboard URLs:** only `/portal` (placeholder). No role-specific dashboards.
- **Protected routes:** none. There is no guard component, no loader-based redirect, no auth check anywhere.
- **Default / role-based redirects:** none. Nothing navigates after a form submit (Login and Register forms have no `onSubmit`).
- **Duplicate routes:** none.
- **Routing conflicts:** none. The `*` catch-all sits inside the PublicLayout group, so `/privacy` renders the 404 page with the public header/footer (not the auth layout). The auth group has no catch-all and no `errorElement`, so a render error inside an auth page would fall back to React Router's default error screen. **Verified by reading the config, not by forcing an error.**
- **Missing routes that are linked today:** `/privacy` and `/terms` (linked from `AuthLayout.tsx` footer and `RegisterPage.tsx` consent text) → 404 page. `/#faq` works via `ScrollToTop` hash handling.
- **Missing routes the vision expects:** Contact, FAQ page, Team, Terms, Privacy, Partner/Corporate page, opportunity/course/event/mentor detail pages, dashboards.
- Navigation sources: `config/site.ts` (`primaryNav`, `footerNav`). No private route is exposed in navigation; `/portal` is not linked anywhere.

---

## 5. Authentication and Role Architecture

| Question | Finding |
|---|---|
| Registration | `RegisterPage.tsx`: fields full name, email, role `<select>` (student, professional, mentor, recruiter), password, confirm, terms checkbox. **No `onSubmit`, no validation beyond browser defaults, no API call, no navigation.** |
| Login | `LoginPage.tsx`: email, password with show/hide, remember-me checkbox. **No `onSubmit`, no API call.** "Continue with Google" is a `<button type="button">` with no handler. |
| Forgot / Reset | Local `useState` flips to a success view on submit (`event.preventDefault()`); nothing is sent anywhere. |
| Verify email | Static page with a "Resend" button that has no handler. |
| Session maintenance | None. No cookie, token, localStorage or context. |
| Role storage | None. The role select value is never read. |
| Permission checks | None. |
| Dashboard redirection | None. `/portal` is a public placeholder. |
| Protected routes | Not implemented. |
| Backend auth endpoints | None. Backend has only `GET /health`. |

Security observations (current exposure is low because nothing submits data, but these matter before any wiring):
1. `backend/src/index.ts` uses `cors()` with no origin restriction and has no rate limiting or input validation (zod is installed but unused).
2. No `.env.example` exists; `PORT` is the only environment variable read.
3. Auth pages promise behaviour (Google sign-in, email verification, reset links) that does not exist. Users could submit real passwords into forms that do nothing, which is confusing and should be gated or clearly labelled until the backend exists.
4. Dependency advisories recorded on 12 Nov (zod < 4.6.6 high, qs moderate in `backend/`) were not re-run today; `backend/package.json` still pins `zod ^4.6.5`. **Cannot verify current audit state without running `npm audit`** (not run, to keep this analysis read-only on dependencies).
5. No private data or dashboard route is exposed in public navigation (good).

---

## 6. Existing Features vs Missing Features

| # | Planned feature | Classification | Evidence |
|---|---|---|---|
| 1 | Landing Page | **Partially Implemented (UI complete, static data)** | 10 sections live; no DB-backed content; no search; no portal access |
| 2 | Role-Based Portal Access | **Not Implemented** | `/portal` placeholder only; no auth, no roles, no guards |
| 3 | AI Mentor Matching | **Not Implemented** | No AI code in current codebase; previous Gemini code deleted |
| 4 | AI Career Coach | **Not Implemented** | Same |
| 5 | Opportunities | **UI Only** | 923-line page with ~20 hard-coded generic entries ("Junior Software Developer", deadline "Depends on employer"); search/filter/detail panel work in memory; no apply, bookmark, organization, detail route or API |
| 6 | Learning Hub | **UI Only** | 1,447-line page; generated course seeds; search/filter/modal; no enrolment, progress, instructor or API |
| 7 | Mentorship | **UI Only** | Explainer page with guidance tabs; no mentor profiles, request flow or sessions |
| 8 | Events & Workshops | **UI Only (with real data)** | 2 real past events in `data/events.ts`; status logic works; registration via external Google Form; speaker image files referenced but absent (initials fallback renders) |
| 9 | Community & Networking | **Not Implemented** | WhatsApp external link only; module card marked "In development" |
| 10 | Organization Partnerships | **UI Only** | Landing section with copy and CTAs; no partner page, form or contact route |
| 11 | Trust & Verification | **Not Implemented** | No verification data model, badges or process page |
| 12 | Testimonials | **Not Implemented** | None in codebase; no real testimonials available to display |
| 13 | FAQ | **UI Only** | 6 questions on the homepage; no standalone page; questions hard-coded in component |
| 13 | Contact | **Not Implemented** | No page, form, email or route |

Backend-only features: none (backend has no features).

---

## 7. Reusable Components

Ready to reuse for the enhanced homepage (verified present and type-checked):

| Component | Location | Use in homepage enhancement |
|---|---|---|
| `SectionHeading` | `components/landing` | Every new section |
| `ButtonLink` | `components/ui` | All CTAs (primary, secondary, outline, ghost, inverse) |
| `Navbar`, `Footer`, `ScrollToTop` | `components/layout` | Header/Footer; config-driven links |
| `ModulesSection` | `components/landing` | Add AI Mentor Matching / AI Career Coach as `soon` entries |
| `AudienceSection` | `components/landing` | Base for Portal Access (same six audiences) |
| `SessionsSection` | `components/landing` | Pattern for Featured Opportunities / Featured Courses |
| `FaqSection` | `components/landing` | Reuse once questions move to `data/faqs.ts` |
| `SearchInput` | `components/ui` | Homepage search box (debounce + clear built in) |
| `Card`, `Badge`, `Tabs` | `components/ui` | Feature cards, status badges, search scope tabs |
| `Skeleton`, `EmptyState`, `ErrorState` | `components/feedback` | Loading/empty/error states when data becomes async |
| `usePageMeta`, `useNow` | `hooks` | Page titles; time-based status |
| `data/events.ts` helpers | `data` | Model for `data/opportunities.ts`, `data/courses.ts`, `data/faqs.ts` |

Not reusable as-is (needs theme migration first): `AuthLayout.tsx` (61+ raw hex), auth pages, `AboutPage.tsx`, `EventsPage.tsx` (own blue `#2874F0`), `MentorsPage.tsx` (102 raw hex). These still work but do not use the tokens, so visual drift will return as pages are touched.

Duplicate / overlapping components: none found after the 12 Nov cleanup. `components/navigation/Breadcrumbs` and `Pagination` are unused but not duplicated.

---

## 8. Technical Risks (prioritized)

**Severity: Critical**
1. **Uncommitted work.** Every change since October (restructure, landing rebuild, deletion of the old codebase) is in the working tree only. A bad checkout or disk issue loses it. Mitigation: commit before any further work.
2. **No backend, database or authentication.** Every "Join", "Sign in", "Become a mentor", "Hire talent" CTA ends at a form that does nothing. Any homepage enhancement that adds Portal Access or AI sections will be promising functionality that cannot be delivered until this exists.

**Severity: High**
3. **Broken links in the auth flow.** `AuthLayout` and `RegisterPage` link to `/privacy` and `/terms`, which 404. The consent checkbox on Register references non-existent documents.
4. **Toolchain fragility.** Node 22.11 is below Vite 8's stated minimum; the `@rolldown/binding-win32-x64-msvc` package was installed with `--no-save` on 12 Nov and can be pruned by a future `npm install`, breaking the build.
5. **Static content locked inside page files.** Opportunities (923 lines) and Learning (1,447 lines) embed their data, so the homepage cannot feature them, and future API wiring means rewriting those pages. The Opportunities entries are generic career descriptions, not real listings; featuring them on the homepage would conflict with the "no fake data" rule unless labelled as example career paths.
6. **Theme inconsistency remains on secondary pages.** Mentors (102 raw hex), auth pages (40–61 each), About (32), Events (20, different blue). The homepage, navbar, footer and 404 use tokens; the rest do not.

**Severity: Medium**
7. **Performance.** Single 495 KB JS bundle (142 KB gzip) with no route-level code splitting; 647 KB hero video autoplaying on mobile with no poster; all Inter subsets shipped (only Latin is normally used; the others load on demand via unicode-range, so cost is mostly file count, not bytes).
8. **Events data is stale.** Both events are in October 2026, so the landing "Events & workshops" block and the Events page show nothing upcoming. Speaker image paths point to files that are not in `public/`.
9. **Missing page metadata.** Only Home, 404 and Portal call `usePageMeta`; Opportunities, Mentors, Learning, Events, About all keep the default title.
10. **Accessibility.** Good baseline (52 `aria-hidden`, labelled buttons, `aria-expanded` on menu and FAQ, `:focus-visible` outlines, reduced-motion handling). Gaps: auth pages show the logo twice on mobile (two identical `alt` images); form fields in auth pages lack `aria-invalid`/error regions because there is no validation; colour contrast of `text-white/70` on navy is at the edge for small text (**cannot verify numerically without a contrast tool**).
11. **No `.env.example`, no CI, no tests.** Regressions are caught only by `lint` and `tsc`.

**Severity: Low**
12. `public/icons.svg` is unreferenced. `.claude/launch.json` is committed-able but tool-specific (consider ignoring).
13. `AuthLayout` copy ("Pakistan's Professional & Career Ecosystem") differs from `site.tagline`; copy should come from `config/site.ts`.
14. `CommunitySection` uses three raw hex values for WhatsApp green.

Breaking-change watch list for the enhancement work: changing `primaryNav`/`footerNav` shape (used by Navbar and Footer); changing `EventItem` (used by EventsPage and SessionsSection); changing `ButtonLink` variants (used by 8 files); adding routes inside the public group must stay above the `*` catch-all.

---

## 9. Recommended Homepage Architecture

Principle: keep `HomePage.tsx` as a thin composer; each section is one file in `components/landing/`; all copy and lists come from `config/` or `data/`; nothing on the page claims a capability that does not exist.

| Proposed component | Status | Based on | Notes |
|---|---|---|---|
| Header / Navigation | Exists (`layout/Navbar`) | — | Later: auth-aware right side |
| Portal Access | **New** `landing/PortalAccessSection` | `AudienceSection` | Six role cards → `/register?role=student` etc. Must read the `role` query in `RegisterPage` to preselect. Becomes dashboard links only after auth exists. Replaces or merges with AudienceSection to avoid two role grids |
| Hero | Exists | — | Add search box (below) and a poster image for the video |
| Search System | **New** `landing/SearchSection` + `lib/search.ts` + `data/*.ts` | `ui/SearchInput`, `ui/Tabs` | In-memory index over opportunities, courses, events; results link to the page with `?q=`. Requires data extraction first (Phase 2) |
| Platform Overview | Exists (`ModulesSection`) | — | Add AI Mentor Matching and AI Career Coach as `soon` cards |
| AI Mentor Matching / AI Career Coach | **Not as standalone sections yet** | — | Recommendation: do not build dedicated homepage sections until a backend exists. A section describing an AI feature with no AI behind it is a fake promise. Cards inside Platform Overview with "In development" are honest |
| Opportunities (featured) | **New** `landing/FeaturedOpportunitiesSection` | `SessionsSection` pattern | Only after `data/opportunities.ts` exists; label as "Example career paths" unless real listings exist |
| Learning Hub (featured) | **New** `landing/FeaturedCoursesSection` | same | Same condition with `data/courses.ts` |
| Mentorship | Exists via Modules + Community | — | A dedicated mentor section needs mentor profiles (none) |
| Events | Exists (`SessionsSection`) | — | Add an "Upcoming first" sort and a CTA to the WhatsApp announcements until registration is internal |
| Community | Exists (`CommunitySection`) | — | |
| Organizations | Exists (`PartnersSection`) | — | Point "Learn more" at a real Partner/Contact page once created |
| Trust Section | **Defer** | — | Needs a verification process to describe; a "How we review listings and mentors" block can be written honestly once that process is defined |
| Testimonials | **Defer** | — | No real testimonials exist; do not add placeholder quotes |
| FAQ | Exists (`FaqSection`) | — | Move questions to `data/faqs.ts`; reuse on a `/faq` page |
| Contact | **New** `pages/public/ContactPage` + small `landing/ContactSection` or footer block | `ui/Input`, `Textarea`, `FormField`, `Button` | Form can post to the backend only after an endpoint exists; until then show email/WhatsApp and a mailto |
| Final CTA | Exists | — | |
| Footer | Exists | — | Add Privacy/Terms/Contact links when pages exist; add social links to `site.links` |

Target homepage order after enhancement: Hero (with search) → Portal Access → Platform Overview (8 cards incl. AI as soon) → How it works → Featured Opportunities → Featured Courses → Events → Organizations → Community → FAQ → Contact strip → Final CTA → Footer.

---

## 10. Phase-Wise Implementation Roadmap

Each phase is small, independently shippable, and leaves the site working.

### Phase 1 — Baseline and tooling
- **Objective:** make the current state safe and reproducible.
- **Features:** commit all pending work; document Node requirement; ignore `.claude/`; add `.env.example` files; re-run `npm audit` and apply non-breaking fixes; make the rolldown binding install durable.
- **Files:** `.gitignore`, root/frontend/backend `package.json` (scripts/engines only), new `backend/.env.example`, `frontend/.env.example`, `README.md` (root).
- **Dependencies:** none.
- **Risks:** `npm audit fix` could bump zod major if forced (do not use `--force`).
- **Outcome:** clean git history, build works on a fresh clone.

### Phase 2 — Shared data and types
- **Objective:** move static content out of page files so the homepage can reuse it.
- **Features:** `types/content.ts` (Opportunity, Course, EventItem, Faq), `data/opportunities.ts`, `data/courses.ts`, `data/faqs.ts`; pages import from `data/` with no visual change.
- **Files:** new `types/`, `data/`; edit `OpportunitiesPage.tsx`, `LearningPage.tsx`, `FaqSection.tsx` (imports only).
- **Dependencies:** Phase 1 (commit first).
- **Risks:** large mechanical edits to two big files; mitigated by keeping page logic untouched and verifying with `tsc` + manual check.
- **Outcome:** single source of truth per content type; API swap later is one file per type.

### Phase 3 — Missing public pages and links
- **Objective:** remove every dead link and give the vision's static pages a home.
- **Features:** `ContactPage`, `PrivacyPage`, `TermsPage`, `FaqPage` (reuses `data/faqs.ts`); routes; `footerNav`/`AuthLayout` links; `usePageMeta` on all public pages; `errorElement` on the auth group.
- **Files:** new pages in `pages/public/`; `app/router.tsx`; `config/site.ts`; `layouts/AuthLayout.tsx` (links only); five public pages (add one hook call each).
- **Dependencies:** Phase 2 for the FAQ page; otherwise independent.
- **Risks:** legal copy must come from you; pages can ship with clearly marked draft text.
- **Outcome:** zero 404s from internal links; correct tab titles.

### Phase 4 — Homepage enhancement A: Portal Access + Platform Overview
- **Objective:** turn the homepage into the gateway for roles and modules.
- **Features:** `PortalAccessSection` (six roles → `/register?role=…`); `RegisterPage` preselects role from the query; AI Mentor Matching and AI Career Coach added to `ModulesSection` as "In development"; hero poster image.
- **Files:** new `landing/PortalAccessSection.tsx`; edit `ModulesSection.tsx`, `AudienceSection.tsx` (merge or remove), `HomePage.tsx`, `RegisterPage.tsx` (read query only), `HeroSection.tsx`, `public/` (poster image).
- **Dependencies:** none beyond Phase 1.
- **Risks:** two role grids on one page if AudienceSection is kept; decide merge vs. replace.
- **Outcome:** clear role entry points; honest module roadmap visible.

### Phase 5 — Homepage enhancement B: Search + featured content
- **Objective:** let visitors find opportunities, courses and events from the homepage.
- **Features:** `lib/search.ts` (normalise + rank over the three data sets); `SearchSection` in or under the hero using `ui/SearchInput` + `ui/Tabs`; `FeaturedOpportunitiesSection`, `FeaturedCoursesSection`; target pages read `?q=` and `?category=` into their existing filters.
- **Files:** new `lib/search.ts`, two landing sections; edit `HeroSection.tsx` or `HomePage.tsx`, `OpportunitiesPage.tsx`, `LearningPage.tsx`, `EventsPage.tsx` (read URL params).
- **Dependencies:** Phase 2.
- **Risks:** featuring generic opportunity entries may read as real listings; label them. Search quality on static data is basic by design.
- **Outcome:** homepage becomes a working entry point to all content.

### Phase 6 — Theme migration of secondary pages
- **Objective:** one visual language across the site.
- **Features:** replace raw hex with tokens and `ui` components in `AuthLayout`, five auth pages, `AboutPage`, `EventsPage`, `MentorsPage`; fix duplicate mobile logo; copy from `config/site.ts`.
- **Files:** those nine files; possibly `styles/index.css` (one WhatsApp token).
- **Dependencies:** none; can run in parallel with Phases 4–5 if the files do not overlap (they do not).
- **Risks:** purely visual; verify at mobile and desktop widths.
- **Outcome:** consistent UI; future pages built only from tokens.

### Phase 7 — Backend foundation (prerequisite for anything functional)
- **Objective:** real accounts, roles and content APIs.
- **Features:** database (Prisma + PostgreSQL recommended; SQLite for local), `User`/`Role`/`Profile` models, register/login/verify/reset endpoints with hashed passwords and httpOnly-cookie sessions, zod validation, rate limiting, CORS allow-list, audit log; read endpoints for opportunities, courses, events, mentors; `services/api.ts` on the frontend; auth context; `ProtectedRoute` + role redirect; `PortalLayout` with navigation.
- **Files:** `backend/src/**` (new structure: config, routes, controllers, services, middleware, prisma), `frontend/src/services`, `context`, `app/router.tsx`, auth pages (`onSubmit`), `layouts/PortalLayout.tsx`, `pages/portal/**`.
- **Dependencies:** Phases 1–3 (data shapes and pages in place).
- **Risks:** largest phase; must be split again into auth-only and content-API sub-phases when approved.
- **Outcome:** Portal Access becomes real; homepage featured sections switch from `data/` to API with loading/empty states (`Skeleton`, `EmptyState` already exist).

### Phase 8 — AI features (after Phase 7)
- Mentor matching and career coach endpoints behind auth, with rate limits and clear "assistive, not decisive" messaging. Homepage cards move from "In development" to live. Not planned in detail here because nothing in the codebase supports it yet.

---

## 11. Files Expected to Be Modified in Each Phase

| Phase | New files | Modified files | Untouched (explicitly) |
|---|---|---|---|
| 1 | `backend/.env.example`, `frontend/.env.example`, root `README.md` | `.gitignore`, `package.json` ×3 (scripts/engines only), lockfiles via audit | all `src/` |
| 2 | `types/content.ts`, `data/opportunities.ts`, `data/courses.ts`, `data/faqs.ts` | `OpportunitiesPage.tsx`, `LearningPage.tsx`, `FaqSection.tsx` (imports) | router, layouts, auth |
| 3 | `pages/public/ContactPage.tsx`, `PrivacyPage.tsx`, `TermsPage.tsx`, `FaqPage.tsx` | `app/router.tsx`, `config/site.ts`, `layouts/AuthLayout.tsx`, `Footer.tsx` (via config), 5 public pages (`usePageMeta`) | auth pages' forms |
| 4 | `landing/PortalAccessSection.tsx`, `public/hero-poster.jpg` | `HomePage.tsx`, `ModulesSection.tsx`, `AudienceSection.tsx`, `HeroSection.tsx`, `RegisterPage.tsx` (query read only) | router |
| 5 | `lib/search.ts`, `landing/SearchSection.tsx`, `landing/FeaturedOpportunitiesSection.tsx`, `landing/FeaturedCoursesSection.tsx` | `HomePage.tsx`, `HeroSection.tsx`, `OpportunitiesPage.tsx`, `LearningPage.tsx`, `EventsPage.tsx` (URL params) | auth, backend |
| 6 | none | `AuthLayout.tsx`, 5 auth pages, `AboutPage.tsx`, `EventsPage.tsx`, `MentorsPage.tsx`, `CommunitySection.tsx`, `styles/index.css` | router, data |
| 7 | backend structure, `services/api.ts`, `context/AuthContext.tsx`, `components/auth/ProtectedRoute.tsx`, portal pages | `router.tsx`, auth pages (`onSubmit`), `PortalLayout.tsx`, `Navbar.tsx` (auth state), featured sections (fetch) | public static pages |

---

## 12. Recommended Development Order

1. **Phase 1** (hours): commit, tooling, env examples. Nothing else is safe until this is done.
2. **Phase 2** (half a day): data extraction. Unlocks the homepage featured sections and search, and makes the later API swap mechanical.
3. **Phase 3** (half a day): missing pages and dead links, page titles.
4. **Phase 4** (half a day): Portal Access + AI cards + hero poster.
5. **Phase 5** (one day): search and featured content.
6. **Phase 6** (one day, can run in parallel with 4–5): theme migration of secondary pages.
7. **Phase 7** (multi-day, split further on approval): backend, auth, protected routes, dashboards.
8. **Phase 8**: AI features.

---

## Final recommendation

**Implement Phase 1 first, immediately, then Phase 2.**

Why: everything that makes the homepage a "central gateway" (role entry points, search, featured opportunities and courses, AI cards) either depends on content being shared across pages (Phase 2) or on a backend that does not exist (Phase 7). Committing the current state (Phase 1) protects three weeks of uncommitted work and fixes the toolchain so a fresh clone builds. Extracting the data (Phase 2) is low-risk, has no visual impact, and is the prerequisite for Phases 4–5 and for the API swap later.

What I advise **not** doing on the homepage yet: dedicated AI Mentor Matching, AI Career Coach, Trust and Testimonials sections. There is no implementation, no verification process and no real testimonials behind them. Showing them as "In development" cards inside the existing Platform Overview is the honest version and matches the project's no-fake-data rule.

Awaiting your approval before any code changes.
