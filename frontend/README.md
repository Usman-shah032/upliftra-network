# Upliftra Network – frontend

This folder holds the React + Vite + Tailwind application.

Setup, commands, environment configuration and troubleshooting are documented in the root [README.md](../README.md). Quick reference (run inside `frontend/`):

| Command | Purpose |
|---|---|
| `npm run dev` | Development server |
| `npm run lint` | ESLint |
| `npx tsc -b` | TypeScript check of the application |
| `npx tsc -p tests/tsconfig.json` | TypeScript check of the offline tests |
| `node --test "tests/**/*.test.ts"` | Offline unit tests (`node:test`, no server, no network, no database) |
| `npm run build` | Production build to `dist/` |

Requires Node.js 22.12 or newer (see root README, Prerequisites).

## Signed-in portal (Phase 7C, 7G step D)

The portal lives under `/portal` and is protected by the authentication
guards in `src/app/guards.tsx`. Every portal page shares one profile state
through `ProfileProvider` (`src/lib/profile/`), created per signed-in
account and dropped on logout or account change, so nothing private
outlives a session. Nothing is written to `localStorage` or
`sessionStorage`; the session itself is an HttpOnly cookie set by the
backend, and all requests are same-origin and relative (`/api/v1/...`).

| Route | Page | Guard |
|---|---|---|
| `/portal` | Personalised dashboard: greeting, account summary, role standing, profile completion from the backend, record counts, improvement actions, category-aware planned modules, honest empty activity state | `RequireAuth` |
| `/portal/profile` | Profile editor: overview, personal information, education, experience, skills, achievements, privacy (tabs; `?tab=` deep links) | `RequireAuth` |
| `/portal/mentor` | Mentor portal shell (planned modules only) | `RequireAuth` + `RequireCapability("mentor:access")` |
| `/portal/recruiter` | Recruiter portal shell (planned modules only) | `RequireAuth` + `RequireCapability("recruiter:access")` |

### Authentication module (`src/lib/auth/`)

- `api.ts`: typed client for `/api/v1/auth`, built on the shared JSON client in `src/lib/api/client.ts`. `GET /me` now yields the additive `authorization` object (`{ capabilities, roleRequests }`); `POST /login` does not carry it, so the state holds `authorization: null` until the next `GET /me`, which `RequireAuth` triggers once.
- `state.ts` / `controller.ts`: pure reducer and React-free state machine (restore, login, logout, stale-answer protection, `updateAccount` for a display name saved through the profile API).
- `guards.ts`: pure guard decisions. `guardCapability` renders only with the capability in the backend's list, asks for a refresh while it is unknown, and otherwise reports the person's own role request (pending, approved, suspended, revoked) so the page can explain. Capabilities are never inferred from the registration category; the backend checks its role tables again on every protected request.

### Profile module (`src/lib/profile/`)

- `types.ts`: the exact response and request contracts of `/api/v1/profile` (backend/README.md → "Profiles"), the vocabularies and the limits.
- `contracts.ts`: runtime checks of every answer; an unexpected body is an error, never rendered.
- `api.ts`: the twelve committed routes (`GET`/`PATCH /me`; `POST`/`PATCH`/`DELETE` for education, experience and achievements; `PUT /me/skills`). Skills are sent as labels and optional levels only.
- `errors.ts`: fixed, value-free messages; the only backend text shown is a `VALIDATION_FAILED` field rule under its field.
- `validation.ts` / `forms.ts`: client-side mirror of the backend's normalisation, limits and date rules (UTC month granularity), and the form models that produce minimal request bodies (`null` clears an optional field; patches carry only what changed).
- `state.ts` / `controller.ts`: the profile state machine. Writes apply the backend's own answer, never the request; child changes re-read the profile so the completion summary follows; a read started before a later change is discarded; a 401 drops the data and ends the session.
- `dashboard.ts` / `display.ts`: pure dashboard model and labels. The completion percentage and weights are read from the backend response and never recomputed here.

### Profile editor behaviour

- Personal information: display name (canonical in `accounts`, published to the navigation immediately after a successful save), headline, about, location. E-mail and category are read-only and never sent.
- Education (max 20), experience (max 30), achievements (max 30): inline add/edit forms, confirmation dialog before deletion, empty states, limit notices.
- Skills (max 50): local list with duplicate detection under the backend's key folding, explicit "Save skills" as one atomic replacement.
- Privacy: `private` (default) or `members`; the page states plainly that member discovery does not exist yet and nothing is published.
- Unsaved changes: switching tabs, navigating away or closing the browser tab warns first. Entered values are kept when a save fails; server field errors appear beside the fields; no success is shown before the backend answered.
- Profile pictures are deferred (initials avatars only).

### Offline tests (`tests/`)

`node --test "tests/**/*.test.ts"` runs the unit tests in plain Node (TypeScript stripped natively; the modules under test are React-free). `tests/support/fakeApi.ts` and `tests/support/fakeProfileApi.ts` hold the stubbed clients and synthetic data; nothing contacts a server. Covered: auth API and controller, guards, redirects, validation, error presentation, registration completion, the profile API contract, the profile controller and reducer, profile validation and forms, the dashboard model and the authorization guards.
