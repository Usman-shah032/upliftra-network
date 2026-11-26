# Changes for review – folder structure and landing page (12 Nov 2026)

Nothing is committed or pushed. Review with `git status` / `git diff`, then commit when satisfied.

Verified before handing over: `npm run build` passes, `npm run lint` passes with zero errors (was 5), and the site was checked in the browser at phone width (375 px) and desktop.

---

## 1. Old codebase

`upliftra-network/` is deleted from disk. Git shows its 70 files as deleted; they leave the repository on the next commit. Its Prisma schema and AI advisor ideas are summarised in the audit report if needed later.

## 2. Folder structure

### Removed (leftovers that served no purpose)
- `apps/` (empty folder)
- `frontend/src/App.css` (Vite starter styles)
- `frontend/src/App.tsx` (only wrapped HomePage)
- `frontend/src/assets/react.svg`, `vite.svg`, `hero.png` (unused)
- `frontend/src/components/home/HeroSection.tsx` (unused duplicate hero with invented numbers)
- Empty duplicate folders `src/constants`, `src/pages/authentication`, `src/pages/errors`

### New layout of `frontend/src`

| Folder | Purpose |
|---|---|
| `app/` | Router only |
| `assets/` | Logo (optimised, see below) |
| `components/ui/` | Reusable controls (existing library + new `ButtonLink`) |
| `components/feedback/` | Alerts, skeletons, empty states (existing) |
| `components/navigation/` | Breadcrumbs, Pagination (existing) |
| `components/layout/` | `Navbar`, `Footer`, `ScrollToTop` (site chrome) |
| `components/landing/` | One file per landing-page section |
| `config/site.ts` | Brand copy, navigation items, external links (WhatsApp) |
| `data/events.ts` | Real event records shared by Events page and landing page; becomes an API helper once the backend exists |
| `hooks/` | `usePageMeta` (title + meta description per page), `useNow` (render-safe clock) |
| `layouts/` | `RootLayout`, `PublicLayout`, `AuthLayout`, `PortalLayout`, `ErrorLayout` |
| `pages/public/`, `pages/auth/`, `pages/portal/` | Route pages, grouped by area |
| `styles/index.css` | Design tokens + base styles |
| `context/`, `lib/`, `services/`, `types/` | Empty for now, reserved for state, utilities, API clients and shared types |

### Root
- `package.json` now has real scripts: `npm run dev` starts frontend and backend together (via `concurrently`), plus `dev:frontend`, `dev:backend`, `build`, `lint`, `install:all`. Node engine set to 22.12+ (Vite 8 requirement; your machine has 22.11, upgrade recommended).
- `.claude/launch.json` lets the dev server run from the app's browser pane. Keep or delete; not required by the project.

## 3. Design system

- `styles/index.css` registers tokens with Tailwind `@theme`: `brand-50…700`, `navy-800/900`, `ink`, `muted`, `subtle`, `line`, `canvas`, `surface`, `success-*`, `danger-*`, shadows and the font. Pages can now use `bg-brand-600`, `text-navy-900`, `border-line` and so on instead of raw hex.
- Base styles moved inside `@layer base` so Tailwind utilities always override them (this was silently breaking link colours).
- Font: Inter is now self-hosted through `@fontsource-variable/inter` (installed in `frontend/`), loaded in `main.tsx`. No Google Fonts request, consistent on every device.
- Logo: `assets/upliftra-logo.png` reduced from 1600×877 / 392 KB to 438×240 / 50 KB (still sharp at the 56 px navbar size on retina). The original is kept at `docs/brand/upliftra-logo-original.png`.
- Removed the fragile heading CSS that matched the exact headline text, the `!important` mobile overrides and the typewriter animation.

## 4. Navigation, footer, errors

- **Navbar** (`components/layout/Navbar.tsx`): new mobile hamburger menu with full-page links and Sign in / Join buttons, closes on route change and Escape, accessible labels. Desktop nav gains an About link. Uses `NavLink` so the active page is highlighted automatically.
- **Footer** (`components/layout/Footer.tsx`): links come from `config/site.ts`; every link now goes to a page that exists. Dead links (Contact, Companies, Universities, Organizations, Partners, Privacy, Terms, Cookies) were removed and a short note says Privacy/Terms pages are being prepared. All internal links are `<Link>` (no full-page reloads).
- **404 / error page** (`pages/public/NotFoundPage.tsx` + `layouts/ErrorLayout.tsx`): replaces React Router's developer error screen with a branded page inside the normal header and footer.
- `index.html`: title "Upliftra Network", meta description, Open Graph tags, theme colour.
- Router split: `ScrollToTop`, `RootLayout` and the portal placeholder moved to their own files (fixes 3 lint errors).

## 5. Landing page

### Removed
| Old section | Why |
|---|---|
| Typewriter headline animation | Clipped on mobile, re-ran every few seconds, CSS depended on the exact text |
| Unsplash and framerusercontent hot-linked photos | Third-party assets that can disappear; not Upliftra's |
| "What would you like to do next?" goal tabs | Duplicated the module cards |
| "Explore areas that move you forward" chips | Duplicated the Learning module card |
| "Learn from people doing the work" image block | Replaced with real session cards |
| Separate "Grow with the community" and "Your experience can help" sections | Merged into one Community section |

### New section order (each is a file in `components/landing/`)
1. **Hero** – static two-line headline, three CTAs from the vision (Explore Opportunities, Find a Mentor, Join Upliftra), audience list. Background video kept with a navy overlay for readable white text; hidden for users who prefer reduced motion.
2. **Intro** – "What is Upliftra Network" with the Learn / Connect / Grow pillars and a link to About.
3. **Modules** – six cards for the vision's modules. Opportunities, Mentorship, Learning Hub, Events are marked *Available* and link to their pages; Community and Startup Ecosystem are honestly marked *In development* and do not link anywhere.
4. **How it works** – the four-step user journey from the vision (account → profile → explore → connect).
5. **Who it is for** – six audiences from the vision: students & graduates, professionals, mentors & trainers, companies & recruiters, universities, organizations & startups, each with a relevant CTA.
6. **Events & workshops** – the three latest real sessions from `data/events.ts` with correct Upcoming/Completed status, date, time and speaker. If there are no events it shows an honest empty state, never placeholders.
7. **Partner with Upliftra** – the corporate/university/organization collaboration section the vision asks for, with concrete collaboration types.
8. **Community** – WhatsApp community (real link) and "become a mentor or speaker".
9. **FAQs** – six questions aligned with the vision (what it is, who can join, is it free, opportunities, how mentorship works, how organizations collaborate). Reachable at `/#faq`.
10. **Final CTA**.

No statistics, counts, ratings or invented profiles appear anywhere on the page.

## 6. Other fixes made while here
- `components/ui/SearchInput.tsx`: removed the setState-in-effect pattern (lint error).
- `pages/public/EventsPage.tsx`: now imports events and date helpers from `data/events.ts`; uses `useNow()` instead of `Date.now()` in render (lint error). Its visual style is unchanged for now.
- Missing Windows build binding `@rolldown/binding-win32-x64-msvc` reinstalled (the font install had pruned it). Installed with `--no-save`; if a future `npm install` removes it again, run `npm install` inside `frontend/`.

## 7. Not done yet (next steps for approval)
- Events, Opportunities, Learning and Mentors pages still use their own colours and hand-written controls; migrating them onto the tokens and `ui` components is the next visual step.
- Contact, FAQ, Terms and Privacy pages do not exist yet (links removed rather than left broken).
- Auth forms are still UI-only; backend foundation is step 5 of the audit plan.
