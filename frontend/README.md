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
| `/portal/opportunities` | Student portal MVP: the site's informational career pathways counted by category from `src/data/opportunities.ts`, links into the public browsing page, and an honest empty state for live vacancies and applications | `RequireAuth` |
| `/portal/learning` | Course outlines counted by category from `src/data/courses.ts`, links into the public page, and an honest empty state for enrolment and progress | `RequireAuth` |
| `/portal/events` | Scheduled sessions from `src/data/events.ts` (soonest first, external registration link when one exists) or an honest "none scheduled" state; the count of sessions held | `RequireAuth` |
| `/portal/mentors` | Mentor directory (Phase 9A): approved mentors who chose the `members` visibility, page by page from the backend's cursor, with honest empty and failure states | `RequireAuth` |
| `/portal/members/:accountId` | Another member's profile, read-only: head, picture, roles, education, experience, skills, achievements; the backend's uniform 404 is shown as "not available" without saying why | `RequireAuth` |

### Authentication module (`src/lib/auth/`)

- `api.ts`: typed client for `/api/v1/auth`, built on the shared JSON client in `src/lib/api/client.ts`. `GET /me` now yields the additive `authorization` object (`{ capabilities, roleRequests }`); `POST /login` does not carry it, so the state holds `authorization: null` until the next `GET /me`, which `RequireAuth` triggers once.
- `state.ts` / `controller.ts`: pure reducer and React-free state machine (restore, login, logout, stale-answer protection, `updateAccount` for a display name or a picture saved through the profile API). The account summary carries `picture` (`{ version, updatedAt }` or `null`); an answer without the field (a backend from before it, during a deployment) is read as `null` rather than refused, so deployment order can never lock members out, while a malformed value is still rejected as unexpected.
- `guards.ts`: pure guard decisions. `guardCapability` renders only with the capability in the backend's list, asks for a refresh while it is unknown, and otherwise reports the person's own role request (pending, approved, suspended, revoked) so the page can explain. Capabilities are never inferred from the registration category; the backend checks its role tables again on every protected request.

### Legal acceptance (Phase 8A.2 step C, `src/lib/legal/`)

The backend records an explicit, versioned acceptance of the terms, the privacy policy and the adult eligibility declaration for every member (backend/README.md → "Legal acceptance") and answers `403 LEGAL_ACCEPTANCE_REQUIRED` on every member route until the current version of each is accepted. The frontend never decides compliance itself: it reads the standing the backend answers and routes around it.

- `types.ts` / `api.ts`: the contract and the typed client for `/api/v1/legal` (`GET /requirements`, public; `GET /status`; `POST /accept`). `parseLegalStanding` refuses a malformed answer and never reads a standing with an unaccepted document as compliant; `parseLegalRequirements` refuses a partial answer, so a form is only ever built from all three current versions.
- `declarations.ts`: `buildDeclarations(requirements)` (exactly the versions shown, `accepted: true` for each, called only once every control is ticked), `allConfirmed`, `outstandingDocuments`, `needsAcceptance` (an unknown standing is not compliant), the two error predicates and fixed, value-free messages.
- `useLegalRequirements.ts`: loads the current versions when a form mounts and again on `reload()`; a `409 LEGAL_VERSION_MISMATCH` answer clears every confirmation, reloads the versions and asks for each confirmation anew.
- `components/legal/LegalDeclarationFields.tsx`: three separate controls, none pre-ticked, each naming the version it declares (terms acceptance, privacy acknowledgment, the 18+ declaration), used by the registration completion form (`/verify-email`, which now sends `legal` instead of the retired `acceptLegal` flag) and by the acceptance page.
- `/legal/accept` (`pages/auth/LegalAcceptPage.tsx`, under `RequireAuth` but outside the legal guard and the profile state): mandatory re-acceptance for a signed-in member whose standing is missing or outdated, with a safe `?next=` back to where they were going and "Sign out" as the only other way out.
- `RequireLegalCompliance` (`src/app/guards.tsx`) wraps every portal route: a compliant standing renders, a non-compliant one redirects to `/legal/accept?next=…`, an unknown one (`legal: null`) runs one `GET /me` first. The auth state carries `legal` from both `POST /login` and `GET /me`; a profile request refused with `LEGAL_ACCEPTANCE_REQUIRED` drops the standing (`markLegalAcceptanceRequired`) so the guard re-reads it and redirects, while the session is kept; an acceptance that answers after a logout or for another account is discarded.
- `components/legal/LegalVersionNotice.tsx`: the public Terms and Privacy pages show the version identifier the backend currently records, read from `GET /requirements`, and say when it is not the version published on the page; nothing is shown while it is unknown.

### Legal documents and the registration gate (beta launch)

Five legal documents are published from one registry, `src/data/legalDocuments.ts`: Terms of Service (`/terms`), Privacy Policy (`/privacy`), Cookie Policy (`/cookies`), Community Guidelines (`/community-guidelines`) and the Data Rights and Account Deletion Policy (`/data-rights`), each with a title, a path, a meta description and a **publication state** (`draft` with no effective date, or `published` with a version identifier and the real effective date). The texts live in `src/data/{terms,privacy,cookies,communityGuidelines,dataRights}.ts` as `LegalSection[]`, generated from the markdown drafts in the launch tooling folder; the registry, not the text, decides whether a document is in effect. `components/legal/LegalDocumentPage.tsx` renders every page from its entry: eyebrow, badge ("Draft, pending approval" or "Version 1.0"), the draft notice or the effective date, the backend-version comparison for terms and privacy, the shared `LegalDocument` body and links to the other four. The footer's legal links and the auth layout's footer come from the registry too, so no page can be linked that does not exist. The adult eligibility declaration has no page; its wording and publication state are `adultEligibilityDeclaration` in the same registry.

Registration is gated twice, and both conditions must hold:

- The backend's `GET /legal/requirements` now carries `registrationOpen` (its `REGISTRATION_OPEN`; anything but an explicit `true` is read as closed, without refusing the versions). While it is false the three registration routes answer `403 REGISTRATION_CLOSED`, which `describeAuthError` words as "Public registration is not open yet."
- The same answer carries `registrationCategories` (the backend's `REGISTRATION_CATEGORIES`, in the fixed order; a backend that omits it means every category). `/verify-email` offers only those roles (`registrationRoleOptions`), drops a homepage preselection that is not offered (`offeredRole`) and words its hint accordingly, and `/register` says which roles are open while the list is narrowed; the backend refuses a closed category with `403 REGISTRATION_CATEGORY_CLOSED` without consuming the link, which `describeAuthError` words as "Registration is not open for that role yet". The student-first launch lists students only.
- `src/lib/legal/publication.ts`: `registrationAvailability(requirements, legalPublications)` is open only when the backend flag is true **and** the terms, the privacy policy and the adult eligibility declaration are published in the registry as exactly the versions the backend records (`publicationMismatches`, `acceptanceAvailable`). A member is never asked to accept a draft or a version whose text is not the one on the page.

`/register` shows "Registration is not open yet" (with the reason and links to the documents) instead of the e-mail form while either condition fails; `/verify-email` shows the same instead of the completion form, keeping the link's own lifetime; `/legal/accept` withholds the confirmation form while the published versions differ from the recorded ones and keeps "Sign out". To open registration the owner sets each registry entry to `published` with the real date, configures the backend's three `LEGAL_*_VERSION` variables to the same identifiers, and sets `REGISTRATION_OPEN=true`.

### Profile module (`src/lib/profile/`)

- `types.ts`: the exact response and request contracts of `/api/v1/profile` (backend/README.md → "Profiles"), the vocabularies and the limits.
- `contracts.ts`: runtime checks of every answer; an unexpected body is an error, never rendered.
- `api.ts`: the twelve committed JSON routes (`GET`/`PATCH /me`; `POST`/`PATCH`/`DELETE` for education, experience and achievements; `PUT /me/skills`) plus the two picture mutations: `PUT /me/picture` sends the chosen file's bytes as the whole body with its type as `Content-Type` (never JSON or multipart) and answers `{ picture }`; `DELETE /me/picture` answers 204. Skills are sent as labels and optional levels only.
- Pages are served with a Content Security Policy set by Vercel (`vercel.json`; documented in `docs/DEPLOYMENT.md`, section 7.1): scripts, styles, fonts, media and API calls same-origin only, images same-origin plus `blob:` for the picture chooser's local preview and `data:`; a new third-party asset, inline script or `<style>` tag needs that policy updated first.
- `picture.ts`: the address an avatar loads from (`/api/v1/profile/me/picture?v=<version>`, same-origin, cookie-authenticated, `no-store`; never a storage URL), the browser-side checks of a chosen file (JPEG, PNG or WebP by declared type; at most 5 MB; 64 to 6000 pixels on each side and at most 25 million pixels once decoded) and their fixed messages.
- `errors.ts`: fixed, value-free messages; the only backend text shown is a `VALIDATION_FAILED` or `PROFILE_PICTURE_INVALID` field rule under its field. `STORAGE_UNAVAILABLE` (503) shows the `Retry-After` wait.
- `validation.ts` / `forms.ts`: client-side mirror of the backend's normalisation, limits and date rules (UTC month granularity), and the form models that produce minimal request bodies (`null` clears an optional field; patches carry only what changed).
- `state.ts` / `controller.ts`: the profile state machine. Writes apply the backend's own answer, never the request; child changes re-read the profile so the completion summary follows; a read started before a later change is discarded; a 401 drops the data and ends the session. A picture upload or removal applies the answered version to the profile head and reports it once through `onPictureChanged`, which the provider publishes to the account summary so the navigation and the dashboard follow the same answer; a stale read can never overwrite a newer picture, and a `DELETE` that finds no picture (404) clears it locally and re-reads.
- `dashboard.ts` / `display.ts`: pure dashboard model and labels. The completion percentage and weights are read from the backend response and never recomputed here.

### Portal module (`src/lib/portal/`, student portal MVP)

- `navigation.ts`: the portal's section navigation (`PortalNav`, rendered by `PortalShell` above every portal page): the same pages for every member, plus a capability-gated area only when the backend's authorization grants it (the page guard decides again).
- `resources.ts`: pure counts of the static content the public pages render (pathways and course outlines by category, sessions split into upcoming and held by the clock given) and the public browsing URLs; nothing is estimated and no listing is invented.
- `src/lib/profile/dashboard.ts` `CATEGORY_MODULES`: each category's modules carry an honest `available` (links to a portal page) or `planned` status; `components/portal/ModuleCards` renders them. No module carries a count or activity.

### Members module (`src/lib/members/`, Phase 9A)

- `types.ts` / `contracts.ts`: the exact response contracts of `/api/v1/members` (backend/README.md → "Member discovery (Phase 9A)") and their runtime checks; record shapes are shared with the profile module.
- `api.ts`: `GET /mentors?cursor=&limit=` and `GET /:accountId/profile` through the shared JSON client (same-origin, cookie session, `no-store`); `memberPictureUrl` is the address an avatar loads another member's picture from (`/api/v1/members/:accountId/picture?v=<version>`), never a storage URL. The cursor is opaque and travels back exactly as issued.
- `directory.ts` / `useMentorDirectory.ts`: the page-by-page directory state as pure functions (append, load more, retry; a failed later page keeps what was loaded) and the hook that fetches whatever request the state names. `useMemberProfile.ts` loads one profile per id and attempt. Nothing is cached across mounts.
- `errors.ts`: fixed messages; the uniform `MEMBER_NOT_FOUND` is described without guessing the cause, a rejected cursor sends the person back to the first page, and a rate limit shows the `Retry-After` wait.

### Profile editor behaviour

- Personal information: display name (canonical in `accounts`, published to the navigation immediately after a successful save), headline, about, location. E-mail and category are read-only and never sent.
- Education (max 20), experience (max 30), achievements (max 30): inline add/edit forms, confirmation dialog before deletion, empty states, limit notices.
- Skills (max 50): local list with duplicate detection under the backend's key folding, explicit "Save skills" as one atomic replacement.
- Privacy: `private` (default) or `members`; the page states plainly that member discovery does not exist yet and nothing is published.
- Unsaved changes: switching tabs, navigating away or closing the browser tab warns first. Entered values are kept when a save fails; server field errors appear beside the fields; no success is shown before the backend answered.
- Profile picture (`ProfilePictureSection`, on the personal information tab): an accessible file input (`accept` from the allowlist), a local preview through a `blob:` URL that is created in an effect and set on the preview element directly, never held in state, and revoked on replacement, cancel, upload, tab change, sign-out and unmount, the checks above before anything is sent, a sequence ticket per selection so an earlier file's check can never land on a later choice, explicit "Upload picture" / "Replace picture", "Cancel", and "Remove picture" behind a confirmation dialog. A chosen file that has not been uploaded counts as an unsaved change. Every avatar (`Avatar`) loads the stored picture by version and falls back to initials when the image fails to load; the load is retried once after 15 seconds, and a second failure keeps the initials for that address (no retry loop, no further error events) until the address changes, so a newer picture is always tried afresh and a transient failure never hides the picture for the whole session.

### Offline tests (`tests/`)

`node --test "tests/**/*.test.ts"` runs the unit tests in plain Node (TypeScript stripped natively; the modules under test are React-free). `tests/support/fakeApi.ts`, `tests/support/fakeProfileApi.ts` and `tests/support/fakeMembersApi.ts` hold the stubbed clients and synthetic data; nothing contacts a server. Covered: auth API and controller, guards, redirects, validation, error presentation, registration completion, the profile API contract, the profile controller and reducer, profile validation and forms, the dashboard model, the authorization guards, the legal acceptance contract, declarations, guard, return path, state and controller behaviour including the restricted state, the `registrationOpen` flag and the publication-consistency rules (`tests/legal.test.ts`), and the profile picture (`tests/profile-picture.test.ts`: the contract, the raw-byte upload and the removal, the avatar address, the browser-side checks, the reducer, the controller's stale-read and reporting rules, the account summary, the messages), member discovery (`tests/members-*.test.ts`: the directory and profile contracts, the paths, query string and picture address, the directory paging state, the error messages), and the portal resources and navigation (`tests/portal-resources.test.ts`: counts against the data modules, the browse URLs, the capability-gated navigation). The React components themselves (the picture section with its preview element, the avatar fallback) are not unit-tested: they are checked by the application typecheck, ESLint and the production build only.
