# Upliftra Network

Upliftra Network is a career development and professional networking platform for students, graduates, working professionals, mentors, recruiters, companies, universities and organizations. It brings opportunities, mentorship, practical learning, events and community into one ecosystem.

Brand message: **Learn. Connect. Grow.**

## Current status

This repository contains the public website and the backend API. The
backend serves the API only; the built frontend is a static bundle served
separately (in development by Vite, which proxies `/api` to the backend).
Production deployment is deferred; the existing Supabase project is the
approved permanent database foundation (see `backend/README.md`,
"Production foundation").

| Area | Status |
|---|---|
| Public pages (Home, Opportunities, Mentors, Learning, Events, About, 404) | Implemented with static content |
| Authentication (e-mail-first registration, login with cookie sessions, logout, password reset) | Implemented end to end (`/api/v1/auth`, Phase 7C); see `backend/README.md` → "Authentication" |
| Member profile (editor at `/portal/profile`, API under `/api/v1/profile`) | Implemented (Phase 7G steps B–D); profile pictures implemented and functionally verified (Phase 7G.2, private Supabase Storage); profiles are private to their owner, no discovery yet |
| Portal dashboard (`/portal`) and capability-gated mentor / recruiter shells | Implemented (Phase 7G step D); mentorship, recruitment, learning and activity modules are shown as planned, with no data |
| Backend API | Express 5 with validated configuration, CORS policy, JSON error contract, authentication, authorization and profile endpoints, automated tests (see `backend/README.md`) |
| Role approval workflows, mentorship, recruitment, learning, AI features | **Not implemented** |

Do not treat mentorship, recruitment, learning or AI functionality as operational. See `docs/PHASE-0-ANALYSIS-2026-11-24.md` for the full audit and roadmap.

## Technology stack

**Frontend** (`frontend/`)
- React 19, TypeScript 6
- Vite 8 (rolldown-based bundler)
- Tailwind CSS 4 with design tokens in `src/styles/index.css`
- React Router 7 (`createBrowserRouter`)
- lucide-react icons, self-hosted Inter via `@fontsource-variable/inter`
- ESLint 10 with typescript-eslint and react-hooks rules

**Backend** (`backend/`)
- Node.js, Express 5, TypeScript 7
- helmet, cors, dotenv, zod (configuration validation), pino (structured logging)
- `tsx` for development, `tsc` for builds, `node:test` + supertest for tests

**Root**
- `concurrently` to run both apps with one command

## Repository structure

```
.
├── frontend/                 React application
│   ├── public/               Static assets (favicon, hero video)
│   └── src/
│       ├── app/router.tsx    Route definitions; app/guards.tsx holds the auth and capability guards
│       ├── components/       landing/ (homepage sections), layout/ (Navbar, Footer), ui/, feedback/, navigation/, profile/ (editor sections)
│       ├── config/site.ts    Brand copy, navigation, external links
│       ├── data/             Static content (events) until an API exists
│       ├── hooks/            usePageMeta, useNow
│       ├── layouts/          Root, Public, Auth, Portal, Error layouts
│       ├── lib/              api/ (JSON client), auth/ (session state), profile/ (profile state, contracts, forms)
│       ├── pages/            public/, auth/, portal/ (dashboard, profile editor, mentor and recruiter shells)
│       └── styles/index.css  Tailwind import, @theme tokens, base styles
│   └── tests/                Frontend offline unit tests (node:test)
├── backend/
│   ├── src/                  Express app factory, server lifecycle, middleware (see backend/README.md)
│   └── tests/                Backend test suites (node:test)
├── docs/                     Audits, change logs, brand source files
├── .claude/launch.json       Dev-server launch config for the Claude desktop app (optional)
└── package.json              Root scripts
```

## Prerequisites

- **Node.js 22.12.0 or newer** (also accepted: 20.19.0 or newer). Vite 8 and its native bundler binding require this; on older versions `npm install` silently skips the Windows build binding and `npm run build` fails. See Troubleshooting.
- npm 10 or newer (ships with Node).
- Git.

Check your versions:

```bash
node -v
npm -v
```

If you use nvm-windows:

```bash
nvm install 22.12.0
nvm use 22.12.0
```

## Installation

Clone the repository, then install all three package sets:

```bash
npm run install:all
```

This runs `npm install` in the root, `frontend/` and `backend/`.

## Environment configuration

Example files are provided. Copy them and edit as needed; real `.env` files are git-ignored.

| File | Copy to | Notes |
|---|---|---|
| `backend/.env.example` | `backend/.env` | Server-only values, validated at startup. Every variable is optional in development; see `backend/README.md`. |
| `frontend/.env.example` | `frontend/.env.local` | Every `VITE_` variable is public and inlined into the browser bundle. Never put secrets here. No variable is read by the frontend yet. |

## Frontend development

```bash
npm run dev:frontend
```

Starts Vite on `http://localhost:5173` (or the next free port). Hot reload is enabled.

Other frontend commands (run inside `frontend/`):

| Command | Purpose |
|---|---|
| `npm run dev` | Development server |
| `npm run lint` | ESLint |
| `npx tsc -b` | TypeScript check without emitting |
| `npx tsc -p tests/tsconfig.json` | TypeScript check of the offline tests |
| `node --test "tests/**/*.test.ts"` | Offline unit tests (no server, network or database) |
| `npm run build` | Type-check then production build to `frontend/dist/` |
| `npm run preview` | Serve the production build locally |

## Backend development

```bash
npm run dev:backend
```

Starts the API with `tsx watch` on `http://localhost:5000` (override with `PORT` in `backend/.env`). Health check: `GET /health`.

Other backend commands (run inside `backend/`):

| Command | Purpose |
|---|---|
| `npm run dev` | Development server with reload |
| `npm run typecheck` | TypeScript check (source and tests) |
| `npm run build` | Compile to `backend/dist/` |
| `npm start` | Run the compiled server |
| `npm test` | Automated tests (`node:test` + supertest, no database needed) |

Endpoints, configuration, CORS, logging and error conventions are documented in `backend/README.md`.

## Run both apps together

```bash
npm run dev
```

## Build and lint (whole project)

```bash
npm run build
```

```bash
npm run lint
```

`npm run lint` runs ESLint for the frontend and the TypeScript check for the backend.

## Troubleshooting

**Build fails with "Cannot find module '@rolldown/binding-win32-x64-msvc'"**
Your Node version is below 22.12 (or 20.19). The binding declares that engine range, so npm skips it as an optional dependency and any later `npm install` removes it again. Fix: upgrade Node (see Prerequisites) and run `npm install` in `frontend/`. Temporary workaround on an older Node, which must be repeated after every install:

```bash
cd frontend && npm install --no-save @rolldown/binding-win32-x64-msvc@1.2.12
```

**Vite prints "You are using Node.js 22.11.0. Vite requires Node.js version 20.19+ or 22.12+"**
Same cause as above. Upgrade Node.

**Port already in use**
Frontend: Vite picks the next free port automatically. Backend: set `PORT` in `backend/.env`.

**Git warns "LF will be replaced by CRLF"**
Harmless on Windows; it comes from Git's `core.autocrlf` setting. Files are committed with LF.

**`npm audit` reports vulnerabilities**
Run `npm audit fix` (without `--force`) inside the affected folder. Never use `--force`; it can change major versions.

## Documentation

- `docs/AUDIT-2026-11-12.md` – first full audit
- `docs/CHANGES-2026-11-12-structure-and-landing.md` – restructure and landing page change log
- `docs/PHASE-0-ANALYSIS-2026-11-24.md` – architecture analysis and phased roadmap
- `docs/DEPLOYMENT.md` – deployment guide: Vercel (frontend, same-origin `/api` route with the edge key, Content Security Policy), Render (backend), Supabase, Resend, domain, edge authentication activation, rollback and rotation, environment checklist and smoke tests
- `docs/BACKUP-AND-RESTORE.md` – owner-run backup and restore procedures: PostgreSQL, private Storage objects, roles and grants, migration history
- `docs/OPERATIONS.md` – production monitoring and the dependency audit routine
