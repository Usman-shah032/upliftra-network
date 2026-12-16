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

## Signed-in portal (Phase 7C, 7G step D, 7G.2)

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
| `/portal/profile` | Profile editor: overview, personal information (with the profile picture), education, experience, skills, achievements, privacy (tabs; `?tab=` deep links) | `RequireAuth` |
| `/portal/mentor` | Mentor portal shell (planned modules only) | `RequireAuth` + `RequireCapability("mentor:access")` |
| `/portal/recruiter` | Recruiter portal shell (planned modules only) | `RequireAuth` + `RequireCapability("recruiter:access")` |

### Authentication module (`src/lib/auth/`)

- `api.ts`: typed client for `/api/v1/auth`, built on the shared JSON client in `src/lib/api/client.ts`. `GET /me` now yields the additive `authorization` object (`{ capabilities, roleRequests }`); `POST /login` does not carry it, so the state holds `authorization: null` until the next `GET /me`, which `RequireAuth` triggers once.
- `state.ts` / `controller.ts`: pure reducer and React-free state machine (restore, login, logout, stale-answer protection, `updateAccount` for a display name or a picture saved through the profile API). The account summary carries `picture` (`{ version, updatedAt }` or `null`); an answer without the field (a backend from before it, during a deployment) is read as `null` rather than refused, so deployment order can never lock members out, while a malformed value is still rejected as unexpected.
- `guards.ts`: pure guard decisions. `guardCapability` renders only with the capability in the backend's list, asks for a refresh while it is unknown, and otherwise reports the person's own role request (pending, approved, suspended, revoked) so the page can explain. Capabilities are never inferred from the registration category; the backend checks its role tables again on every protected request.

### Profile module (`src/lib/profile/`)

- `types.ts`: the exact response and request contracts of `/api/v1/profile` (backend/README.md → "Profiles"), the vocabularies and the limits.
- `contracts.ts`: runtime checks of every answer; an unexpected body is an error, never rendered.
- `api.ts`: the twelve committed JSON routes (`GET`/`PATCH /me`; `POST`/`PATCH`/`DELETE` for education, experience and achievements; `PUT /me/skills`) plus the two picture mutations: `PUT /me/picture` sends the chosen file's bytes as the whole body with its type as `Content-Type` (never JSON or multipart) and answers `{ picture }`; `DELETE /me/picture` answers 204. Skills are sent as labels and optional levels only.
- `picture.ts`: the address an avatar loads from (`/api/v1/profile/me/picture?v=<version>`, same-origin, cookie-authenticated, `no-store`; never a storage URL), the browser-side checks of a chosen file (JPEG, PNG or WebP by declared type; at most 5 MB; 64 to 6000 pixels on each side and at most 25 million pixels once decoded) and their fixed messages.
- `errors.ts`: fixed, value-free messages; the only backend text shown is a `VALIDATION_FAILED` or `PROFILE_PICTURE_INVALID` field rule under its field. `STORAGE_UNAVAILABLE` (503) shows the `Retry-After` wait.
- `validation.ts` / `forms.ts`: client-side mirror of the backend's normalisation, limits and date rules (UTC month granularity), and the form models that produce minimal request bodies (`null` clears an optional field; patches carry only what changed).
- `state.ts` / `controller.ts`: the profile state machine. Writes apply the backend's own answer, never the request; child changes re-read the profile so the completion summary follows; a read started before a later change is discarded; a 401 drops the data and ends the session. A picture upload or removal applies the answered version to the profile head and reports it once through `onPictureChanged`, which the provider publishes to the account summary so the navigation and the dashboard follow the same answer; a stale read can never overwrite a newer picture, and a `DELETE` that finds no picture (404) clears it locally and re-reads.
- `dashboard.ts` / `display.ts`: pure dashboard model and labels. The completion percentage and weights are read from the backend response and never recomputed here.

### Profile editor behaviour

- Personal information: display name (canonical in `accounts`, published to the navigation immediately after a successful save), headline, about, location. E-mail and category are read-only and never sent.
- Education (max 20), experience (max 30), achievements (max 30): inline add/edit forms, confirmation dialog before deletion, empty states, limit notices.
- Skills (max 50): local list with duplicate detection under the backend's key folding, explicit "Save skills" as one atomic replacement.
- Privacy: `private` (default) or `members`; the page states plainly that member discovery does not exist yet and nothing is published.
- Unsaved changes: switching tabs, navigating away or closing the browser tab warns first. Entered values are kept when a save fails; server field errors appear beside the fields; no success is shown before the backend answered.
- Profile picture (`ProfilePictureSection`, on the personal information tab): an accessible file input (`accept` from the allowlist), a local preview through a `blob:` URL that is created in an effect and set on the preview element directly, never held in state, and revoked on replacement, cancel, upload, tab change, sign-out and unmount, the checks above before anything is sent, a sequence ticket per selection so an earlier file's check can never land on a later choice, explicit "Upload picture" / "Replace picture", "Cancel", and "Remove picture" behind a confirmation dialog. A chosen file that has not been uploaded counts as an unsaved change. Every avatar (`Avatar`) loads the stored picture by version and falls back to initials when the image fails to load; the load is retried once after 15 seconds, and a second failure keeps the initials for that address (no retry loop, no further error events) until the address changes, so a newer picture is always tried afresh and a transient failure never hides the picture for the whole session.

### Offline tests (`tests/`)

`node --test "tests/**/*.test.ts"` runs the unit tests in plain Node (TypeScript stripped natively; the modules under test are React-free). `tests/support/fakeApi.ts` and `tests/support/fakeProfileApi.ts` hold the stubbed clients and synthetic data; nothing contacts a server. Covered: auth API and controller, guards, redirects, validation, error presentation, registration completion, the profile API contract, the profile controller and reducer, profile validation and forms, the dashboard model, the authorization guards, and the profile picture (`tests/profile-picture.test.ts`: the contract, the raw-byte upload and the removal, the avatar address, the browser-side checks, the reducer, the controller's stale-read and reporting rules, the account summary, the messages). The React components themselves (the picture section with its preview element, the avatar fallback) are not unit-tested: they are checked by the application typecheck, ESLint and the production build only.
