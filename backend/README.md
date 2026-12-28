# Upliftra Network API

Express 5 + TypeScript backend for Upliftra Network. At this stage it is a
foundation only: a hardened HTTP layer with configuration validation,
structured logging, request identifiers, an explicit CORS policy, bounded
JSON parsing, a JSON error contract and graceful shutdown.

Phase 7B2 added the PostgreSQL connection layer: validated database
configuration, verified TLS, a managed node-postgres pool with Drizzle ORM
on top, a readiness probe and database-aware shutdown. Phase 7B3-B added the
account schema as reviewed files: plain-SQL migrations under
`db/migrations/`, a typed Drizzle mirror under `src/db/schema/`, and the
offline tests that keep them consistent. The email-first registration
correction of 8 December 2026 added `registration_intents` and removed the
unverified-account state. Migrations 0001 to 0007 have since been applied
by the owner to the cloud project (owner-confirmed; see "Migrations" for
the execution path). Phase 7G step B (14 December 2026) added migration
0008, the five profile tables, applied by the owner on 14 December 2026
(15:23:36 UTC in the Supabase migration history; the final RLS correction
was owner-verified on 15 December 2026, Pakistan time; see "Migrations",
"Applied state"). Phase 7G step C (15 December 2026) added the profile
management API under `/api/v1/profile` (see "Profiles"). Phase 7G step D
(15 December 2026) added the frontend profile editor, the personalised
portal dashboard and the capability-gated portal routes (see
`frontend/README.md`); no backend behaviour changed in step D. Phase 7G.2
(15-16 December 2026) added profile pictures: migration 0009 (applied by
the owner and owner-verified, see "Migrations", "Applied state"), an
image pipeline on `sharp`, a Supabase Storage client, the three picture
routes under `/api/v1/profile/me/picture` and the frontend picture editor
(see "Profile pictures"). The private bucket
`upliftra-user-profile-pictures` exists in the Supabase project and the
owner has exercised upload, retrieval, replacement and removal live
(owner-confirmed, recorded outside this repository).

The production foundation hardening of 16-17 December 2026 (offline,
uncommitted until the owner authorises) pinned the production database
identity to the existing Supabase project, made `NODE_ENV` and (in
production) `TRUST_PROXY` explicit, taught the readiness probe to verify
the application schema, bounded every HTTP connection, moved e-mail
delivery off the request path into a bounded dispatcher, and corrected
this documentation. See "Production foundation" below.

Phase 8A.2 step A (17 December 2026) added the legal acceptance database
foundation: migration 0010 (`legal_acceptances`, an append-only history of
terms, privacy and adult-eligibility acceptances per account, with the
existing acceptance evidence of every account copied in as `legacy` rows)
and the column-level `UPDATE` on the four legal columns of `accounts` that
the re-acceptance transaction needs. The owner applied 0010 through the
Supabase SQL Editor and verified it on 17 December 2026 (sixteen tables,
thirty-four indexes, one sequence, ten migration history entries, the
canonical checksum, two existing accounts with four unchanged legacy rows
and no explicit rows, zero legacy evidence mismatches); the owner-executed
row-security correction left zero RLS-enabled tables, zero forced-RLS
tables and zero policies in the private schema, and the ownership and
runtime grants were verified. See "Migrations", "Migration 0010".

Phase 8A.2 step B (17-18 December 2026, offline, awaiting review) added the
legal consent backend on that foundation: a third versioned requirement
(the explicit adult eligibility declaration, minimum age 18), explicit
versioned acceptance of all three documents at registration, `/api/v1/legal`
(requirements, the member's own standing, re-acceptance), the `legal`
standing on login and `GET /me`, and mandatory re-acceptance enforcement:
every member whose explicit history lacks the current version of any
document is in a restricted state in which member functionality answers
`403 LEGAL_ACCEPTANCE_REQUIRED` until they accept. Legacy evidence never
satisfies the requirement, so both existing accounts must accept
explicitly once. The registration body changed (`legal` declarations
replace `acceptLegal`), which the frontend adopts in step C. See "Legal
acceptance". The owner's deployment sequence (registration and the backend
stay stopped from the execution of 0010 until step B is deployed and
verified) still stands until step B is reviewed and deployed.

Phase 7C (10-11 December 2026) added the authentication backend on top of
that schema: e-mail-first registration, login with host-only session
cookies, logout, `GET /me`, and password reset, under `/api/v1/auth`. The
implementation is covered by offline tests, and the owner has since
exercised the live registration, login and password-reset flows, with
Resend delivery, against the cloud project (owner-confirmed; recorded
outside this repository, and nothing the offline tests prove). The
frontend integrates these endpoints.

**Not available yet:** password change, account deactivation, role
approval endpoints, public or member-visible profiles, discovery,
retention and purge jobs, dashboards, the orphaned-object reconciliation
worker (the procedure is owner-operated, see "Profile pictures").
Capability-based authorization exists since Phase 7G step A (see
"Authorization"), but no route other than `GET /me` uses it yet.
A real e-mail provider (Resend, see "E-mail") exists since Phase 7F.
Nothing here should be described as deployed or launched: production
deployment, hosting, DNS, credential rotation, legal finalisation and the
public website copy remain owner-controlled tasks that are deferred (see
"Production foundation").

## Production foundation

Owner decisions of 16 December 2026: the existing Supabase project is the
**permanent production database foundation** (no separate production
project; its data, nine applied migrations, fifteen tables, roles, grants
and private Storage bucket are preserved); Resend stays the e-mail
provider; local development continues against the same project; hosting,
infrastructure, deployment, DNS and launch are deferred. Consequences for
this backend:

* **Production database identity is pinned, not shape-checked.**
  `NODE_ENV=production` starts only against the exact host, port, database
  and runtime role of that project AND the project reference listed in
  `APPROVED_PRODUCTION_PROJECT_REFS` (`src/db/config.ts`). That list is
  source code, never an environment variable; the owner approved the
  reference `tiklnedqcwijklmzpsfh` on 17 December 2026 and it is the only
  entry. Any other reference, however well formed, is refused by name. See
  "Database variables".
* `NODE_ENV` has no default and `TRUST_PROXY` must be stated in production
  (see "Configuration" and "Reverse proxy").
* `/ready` verifies the required application tables, not just connectivity
  (see "Endpoints" and "Database layer").
* Every HTTP connection has explicit bounds (see "Lifecycle").
* Registration and password-recovery responses no longer wait for the
  e-mail provider (see "E-mail", "Delivery").
* The real production data in that project must never be used for
  destructive or experimental testing: the offline suites run against fakes
  and the owner-run integration tests target the isolated local database
  only. Nothing in `npm test` contacts Supabase, Resend or any network.

## Commands

Run inside `backend/`:

| Command | What it does |
|---|---|
| `npm run dev` | Start with `tsx watch`, loading `backend/.env` if present, restarting on source changes |
| `npm run typecheck` | Type-check `src/` and `tests/` without emitting |
| `npm run build` | Compile `src/` to `dist/` |
| `npm start` | Run the compiled server, loading `backend/.env` if present |
| `npm test` | Offline tests (`tests/*.test.ts`) under the offline network guard |
| `npm run test:db` | Owner-run integration test against the local test database (see Database) |
| `npm run test:db:schema` | Owner-run runtime-role verification of the applied account schema (see "Verifying the applied schema") |

**Environment files are loaded only by the scripts.** `npm run dev` and
`npm start` pass Node's `--env-file-if-exists=.env`, resolved against the
current working directory, so run them from `backend/`. The application
itself never reads a file: `src/index.ts` validates whatever is already in
the process environment, and no module imports dotenv. Running
`node dist/index.js` or `tsx src/index.ts` directly therefore starts with
the shell's variables only and fails closed if they are incomplete.
Variables already present in the shell take precedence over the file.

**Password quoting.** Node's env-file parser and dotenv (used by
`npm run test:db`) agreed on every representative case tested: a value in
double quotes may contain spaces, `#` and single quotes; `\n` inside
double quotes becomes a newline; single quotes keep backslashes literal;
an unquoted `#` starts a comment, so `has#hash` becomes `has`; quoted
leading and trailing spaces are preserved. These are representative
fixtures, not a proof of equivalence for every possible value, so keep
passwords in double quotes and avoid backslashes.

`npm test` needs no database, network access, credentials or running
server: it builds its own application instances with injected fake
database probes and binds ephemeral loopback ports. It is safe to run
with the real `.env` and `.env.test` present: nothing in the offline path
reads them, child processes run in fresh temporary directories with a
minimal explicit environment, and the offline network guard (next section)
makes any outbound connection fail. Its file pattern is a single directory
level, so `tests/integration/` and `tests/support/` can never run by
accident. Temporary fixtures go under `os.tmpdir()`, so set `TEMP` and
`TMP` to point the suite at a drive with space.

### Offline network guard

`tests/support/offline-network-guard.mjs` is preloaded by `npm test` and
injected into every child process through `NODE_OPTIONS`, so it is in place
before any application module runs. It wraps `net.Socket.prototype.connect`
with a default-deny policy: in the test process a connection is allowed
only to a loopback IP address on a port that a server bound by that same
process is currently listening on (registered automatically on `listening`,
removed on `close`) or that a test registered explicitly for a child it
spawned; child processes run in deny-all mode and cannot connect anywhere.
Hostnames (including `localhost`), non-loopback addresses, IPv4-mapped
forms of them, Unix-domain sockets, Windows named pipes and all database
ports are refused. A refused socket is destroyed on the next tick with
error code `EOFFLINEGUARD`, so pg, undici (`fetch`), supertest and http all
see an ordinary connection failure.

This is an in-process JavaScript hook, not a firewall or sandbox. It covers
every public Node TCP path (net, http, https, tls, undici, pg) but not UDP,
DNS, worker threads, processes started without `NODE_OPTIONS`, native
addons, or code that restores the original method. Its job is to make
accidental database or network access from the offline suite fail loudly.

## Configuration

Settings come from environment variables, optionally loaded from
`backend/.env` (never committed). See `.env.example` for every variable with
its default. Summary:

| Variable | Default | Rule |
|---|---|---|
| `NODE_ENV` | **none; required** | `development`, `test` or `production`; the server never assumes a mode (`npm run dev` and `npm start` read it from `backend/.env`, where `.env.example` sets `development`; `npm test` sets `test` itself) |
| `PORT` | `5000` | integer 1-65535 |
| `HOST` | `127.0.0.1` | bind address; loopback by default |
| `APP_ORIGIN` | `http://localhost:5173` in development/test; **required in production** | exact origin, no credentials, path, query or trailing slash; **must be `https://` in production** |
| `LOG_LEVEL` | `info` | pino level or `silent` |
| `TRUST_PROXY` | `false` outside production; **required in production** | `false` (clients reach the API directly) or the exact number of trusted reverse-proxy hops as a positive integer (`0` means `false`); `true` is rejected everywhere. See "Reverse proxy". |
| `SHUTDOWN_TIMEOUT_MS` | `10000` | 1000-120000 |
| `EDGE_PROTECTION` | `off` outside production; **required in production** | `off`, `observe` or `enforce` (Phase 8B.1). `observe` and `enforce` require `EDGE_SHARED_SECRET`; protection is never on without a secret, and rollback is an explicit `off`, never an unset variable. See "Edge authentication". |
| `EDGE_SHARED_SECRET` | none | 32-256 printable ASCII characters without spaces, commas or a leading `$`, at least 10 distinct (`openssl rand -hex 32`); validated by shape only, never echoed or logged; the same value is the Vercel Production environment variable of the same name |
| `EDGE_SHARED_SECRET_PREVIOUS` | none | optional, rotation only: the retiring secret, same rule, must differ from the current one; accepted alongside it until removed |
| `EMAIL_BUDGET_PER_HOUR` | `60` | process-wide outbound e-mail budget per sliding hour, integer 1-100000 (Phase 8B.1); see "E-mail" |
| `EMAIL_BUDGET_PER_DAY` | `300` | the same per sliding day, at least `EMAIL_BUDGET_PER_HOUR` |
| `LEGAL_TERMS_VERSION` | `2026-12-draft` outside production; **required in production** | 1-64 chars `[A-Za-z0-9._-]`, starting alphanumeric; a value containing `draft` is refused in production |
| `LEGAL_PRIVACY_VERSION` | same as above | same rule |
| `LEGAL_ADULT_ELIGIBILITY_VERSION` | same as above | same rule (Phase 8A.2 step B); the owner approved `1.0` as the initial production identifier of each of the three |
| `REGISTRATION_OPEN` | `true` outside production; **`false` in production** | `true` or `false` (exact lower-case words). While `false`, `POST /register/start`, `/register/resend` and `/register/complete` answer `403 REGISTRATION_CLOSED` before the limiter and the body, and `GET /legal/requirements` reports `registrationOpen: false`; signing in, `/me`, re-acceptance, logout and recovery stay available to existing members. The owner sets it to `true` only once the five legal documents are approved and published and the three version identifiers match the published versions. |
| `REGISTRATION_CATEGORIES` | all four | comma-separated subset of `student`, `professional`, `mentor`, `recruiter` (distinct, exact lower-case words; unknown, repeated or empty is refused at startup). While registration is open, `POST /register/complete` answers `403 REGISTRATION_CATEGORY_CLOSED` for a category outside the list, before the link is consumed, and `GET /legal/requirements` reports the list as `registrationCategories` so the completion form offers only those. The student-first launch sets `student`. Existing accounts, roles and capabilities are not read against it. |
| `EMAIL_PROVIDER` | none | `resend` (any environment; the only value accepted in production) or `file` (development and test only); never a fallback between them |
| `EMAIL_FROM` | none | bare ASCII address (`local@domain`), always required; the display name `Upliftra Network` is added by the server; with `resend` it must be on the verified sending domain |
| `RESEND_API_KEY` | none | server-only Resend API key, required when `EMAIL_PROVIDER=resend`; shape `re_` + 16-250 letters, digits or underscores; never logged |
| `EMAIL_OUTBOX_DIR` | none | absolute directory for the file outbox; must not lie inside `frontend/`, `backend/dist`, `backend/src`, `backend/db` or `node_modules`; required when `EMAIL_PROVIDER=file` |
| `STORAGE_PROVIDER` | `none` outside production; **required (`supabase`) in production** | `none` (every picture route answers 503 `STORAGE_UNAVAILABLE` before any change; refused in production) or `supabase`; never a fallback, no local-file provider |
| `SUPABASE_STORAGE_URL` | none | exactly `https://<20 lower-case letters>.supabase.co`: no path, port, query, credentials or trailing slash; required when `STORAGE_PROVIDER=supabase` |
| `SUPABASE_STORAGE_KEY` | none | a Supabase **secret** API key, `sb_secret_` + 20-200 letters, digits, `_` or `-`; legacy JWT service-role keys and `sb_publishable_` keys are refused; sent on the `apikey` header only, never logged; required with `supabase` |
| `STORAGE_BUCKET` | none | the private bucket name, 3-63 lower-case letters, digits and hyphens, not starting or ending with a hyphen; required with `supabase` |

Validation happens once at startup (`src/config/env.ts`, `src/auth/config.ts`,
`src/email/config.ts`, `src/storage/config.ts`). Empty values count as unset. An invalid value aborts
startup with exit code 1 and a log line listing the offending variable names
and rules, never the values.

The session cookie's `Secure` attribute is derived from `APP_ORIGIN`, not
configured separately: an `https://` origin always sets it; an `http://`
origin is accepted only outside production and only for a loopback host
(`localhost`, `127.0.0.1`, `[::1]`), where the attribute is omitted so the
browser will store the cookie. Any other `http://` origin is a startup error.

### Reverse proxy

`TRUST_PROXY` is passed to Express as `trust proxy` and decides what
`req.ip` means. Every rate limiter (`src/auth/rateLimit.ts`), the hashing
admission control and the audit fields key on `req.ip`, so this value is a
security boundary, not a convenience:

* **`false`**: `req.ip` is the TCP peer. `X-Forwarded-For`,
  `X-Forwarded-Proto` and `X-Forwarded-Host` are ignored entirely. Correct
  when clients reach the API directly or when no proxy is trusted. Behind a
  proxy it makes every client share the proxy's address, so the limiters
  throttle everyone together: a denial of service, not a leak, and the
  startup log warns about it in production.
* **a hop count `n`**: Express trusts the last `n` addresses of
  `X-Forwarded-For` (the ones added by your own proxies) and takes the
  client from just before them. It must equal the number of proxies in
  front of the API **that rewrite the header themselves**; one more and an
  attacker chooses their own `req.ip` by sending a forged header, defeating
  every per-client limit; one fewer and all clients share a proxy address
  again.
* **`true`** is refused at startup because it trusts the whole header,
  which is attacker-controlled.

Production therefore requires the value to be stated; no default is safe
for an unknown topology, and this repository does not choose one. In the
production topology (browser, Vercel edge, Render load balancer, this
server) the client identity does **not** come from this setting once edge
authentication is enforced (next section): it comes from the edge's
forwarded header after the secret check, and `TRUST_PROXY=false` is the
expected production value (`docs/DEPLOYMENT.md`, section 6). The owner must
also ensure that (1) the proxy **replaces or sanitises** incoming
`X-Forwarded-*` headers rather than appending blindly to a client-supplied
one, (2) the backend port is reachable **only** from the proxy (firewall or
private network), since a direct connection bypasses the proxy's header
handling and its hop arithmetic, and (3) the proxy's upstream idle timeout
stays below this server's 65 s keep-alive bound (see "Lifecycle"). The
forwarded protocol is not used for the cookie `Secure` decision (that
comes from `APP_ORIGIN`), so a wrong `X-Forwarded-Proto` cannot downgrade
the cookie.

### Edge authentication (Phase 8B.1)

In production the only intended path to `/api` is through the Vercel edge,
which rewrites `/api/*` to the Render service. A `routes` transform in
`frontend/vercel.json` **sets** the request header `x-upliftra-edge-key` to
the Vercel environment variable `EDGE_SHARED_SECRET` (the `set` operation
replaces any value a visitor supplied, so a client can never choose the
header). `src/middleware/edgeAuthentication.ts` is mounted on `/api`
before the JSON parser, every router and every limiter:

* `EDGE_PROTECTION=enforce`: a request whose header is missing, empty,
  repeated (a duplicate header arrives comma-joined or as an array),
  malformed (over 256 characters or not printable ASCII) or wrong is
  refused with `403 EDGE_AUTHENTICATION_REQUIRED`, `Cache-Control:
  no-store` and the standard error body, before any body byte is parsed and
  before any limiter budget is spent. An unknown `/api` path answers 403
  before 404 on the direct path. `/health` and `/ready` are outside `/api`
  and never affected. CORS headers and `X-Request-Id` are still applied.
* `EDGE_PROTECTION=observe`: the same check runs and a failing request is
  logged (`operation: edge.auth`, the outcome, never the value) but still
  served with the un-authenticated identity. This is the staged activation
  mode: the owner confirms from the logs that every request through the
  site validates before switching to `enforce`.
* `EDGE_PROTECTION=off`: nothing is mounted.

Comparison: the received value and every accepted secret are hashed with
SHA-256 and the digests compared with `crypto.timingSafeEqual`, so the time
taken never depends on how much of the value matched. Two secrets are
accepted during rotation (`EDGE_SHARED_SECRET_PREVIOUS`).

**Trusted client identity.** Once the check passes, the client address is
the first entry of the `X-Forwarded-For` header, which the Vercel edge
overwrites on every request it forwards; nothing a visitor sends can pass
the secret check without going through the edge, so the entry is
trustworthy exactly when the secret is. The address is validated and
normalised (IPv4 unchanged; IPv6 lower-case and compressed; IPv4-mapped
IPv6 reduced to the IPv4; anything else unresolved). `clientIp()`
(`src/auth/request.ts`, the audit trail) and `clientKey()`
(`src/auth/rateLimit.ts`, every per-client limiter) read that one
identity, so the limiters and the security-event records always agree. A
request whose key validates but whose address cannot be resolved is never
authenticated and never pooled under a shared key: in `enforce` it is
refused with `403 EDGE_CLIENT_UNRESOLVED` (no-store, standard body)
before the parser and every limiter; in `observe` it is served with the
un-authenticated identity (`req.ip`). Both are logged on every occurrence
(`operation: edge.auth`, `outcome: unresolved`, `forwardedResolved:
false`), and the staged activation treats such a line for site traffic as
a blocker for `enforce`. When the check did not pass
(`observe`) or protection is `off`, both fall back to `req.ip` as before.
The header value never reaches a log line: `x-upliftra-edge-key` is in the
logger's redaction list, the http logger never logs headers, and the
middleware logs outcomes only.

What the offline tests prove: every refusal class including the
unresolved identity, both secrets during rotation, the identity after
success, the `observe` fallback, the parser not running on a refused
request, and the probes staying open
(`tests/edge-authentication.test.ts`, `tests/edge-config.test.ts`). What
they cannot prove: that Vercel sets the header on every request and
method, that the external rewrite forwards request bodies of 5 MiB, and
that previews send the literal `$EDGE_SHARED_SECRET` (refused as a
mismatch); those are the owner-run checks in `docs/DEPLOYMENT.md`.

### Database variables

Read by `src/db/config.ts`. All of the first six are required for
`npm run dev` and `npm start`; the server refuses to start without them.

| Variable | Rule |
|---|---|
| `DATABASE_HOST` | hostname or IP |
| `DATABASE_PORT` | 1-65535 |
| `DATABASE_NAME` | lowercase PostgreSQL identifier |
| `DATABASE_USER` | role name |
| `DATABASE_PASSWORD` | required; kept exactly as written, never trimmed, never logged |
| `DATABASE_SSL_MODE` | `verify-full` (default expectation) or `disable` (local test identity only) |
| `DATABASE_SSL_CA_PATH` | absolute path to a PEM CA certificate or bundle; required with `verify-full` |
| `DATABASE_POOL_MAX` | 1-10; default 3 (cloud) or 2 (test) |

The five values together must form one of three **approved runtime
identities**; anything else is rejected by variable name:

| Identity | `NODE_ENV` | Host, port, database, user | TLS |
|---|---|---|---|
| cloud (development) | development | the Supabase Session Pooler host, 5432, `postgres`, `upliftra_app.<project-ref>` (any well-formed reference) | `verify-full` with CA |
| production | production | exactly `aws-1-ap-northeast-1.pooler.supabase.com`, 5432, `postgres`, `upliftra_app.<ref>` where `<ref>` is listed in `APPROVED_PRODUCTION_PROJECT_REFS` | `verify-full` with CA (`disable` never accepted) |
| local-test | test | `127.0.0.1`, 5432, `upliftra_test`, `upliftra_test_user` | `disable` or `verify-full` |

The existing Supabase project is both the development environment and the
approved permanent production foundation (owner decision, 16 December
2026). Production is the development identity **pinned**: the host, port,
database and role are constants in `src/db/config.ts`
(`PRODUCTION_DATABASE_IDENTITY`), and the project reference must appear in
`APPROVED_PRODUCTION_PROJECT_REFS` in the same module, which holds exactly
the reference the owner approved on 17 December 2026
(`tiklnedqcwijklmzpsfh`; part of the project URL, not a secret). A login
for any other reference makes `NODE_ENV=production` refuse to start naming
`DATABASE_USER` as the variable at fault, without echoing the reference it
saw; were the list ever empty, production would fail closed with an
explicit message. A cloud identity that merely has the right
shape, a local identity, `DATABASE_SSL_MODE=disable`, an administrator,
migration or service role, or any ambient `PG*`/`DATABASE_URL` variable is
refused in production exactly as before; none of the checks below was
relaxed. Passing validation proves the configuration names an approved
identity; what the server actually grants is checked separately by the
integration test against server-reported identity.

**Ambient configuration is rejected.** node-postgres reads `PG*` variables
for any option left unset and accepts connection strings that override
explicit parameters, so startup fails if any `PG*` variable,
`DATABASE_URL`, `POSTGRES_URL`, `NODE_PG_FORCE_NATIVE` or
`NODE_TLS_REJECT_UNAUTHORIZED` is present. The pool receives every
parameter explicitly and never a connection string.

**Password quoting in `.env` files.** Values are parsed by dotenv: wrap a
password in double quotes if it contains spaces, `#` or quotes; inside
double quotes `\n` becomes a newline, so use single quotes to keep
backslashes literal. The parsed value is used byte for byte.

**Credential files.** `backend/.env` (development, Supabase) and
`backend/.env.test` (local test database) are git-ignored; copy the
`.example` files and fill in the password locally. Migration and
administrator credentials never go in either file: the API cannot use them.

## Endpoints

| Method and path | Purpose |
|---|---|
| `GET /health` | Liveness: `200 { "success": true, "message": "Upliftra Network API is running." }`. It proves the process serves HTTP and nothing more; it never touches the database. |
| `GET /ready` | Readiness: one bounded, read-only catalogue query through the managed pool that answers every privilege the runtime role needs according to the privilege matrix: `USAGE` on schema `upliftra`, table-level SELECT/INSERT/DELETE and column-level INSERT/UPDATE on the fourteen runtime-accessible tables (`src/db/pool.ts`, `READINESS_REQUIRED_CHECKS`, 91 checks). `200 {"status":"ready","checks":{"database":"ok"}}` only when every object exists and every privilege is held; `503` with the standard error body and code `NOT_READY` when the query fails, the schema, a table, a column or a privilege is missing (the names are logged, never answered), the check times out (2 s), the server is shutting down, or no database is attached. Both responses carry `Cache-Control: no-store` and never include host, user, version, SQL or exception text. |
| `/api/v1/auth/*` | Authentication (Phase 7C); see the table in "Authentication" below. |
| `/api/v1/legal/*` | Legal requirements, the signed-in member's standing and re-acceptance (Phase 8A.2 step B); see "Legal acceptance" below. |
| `/api/v1/profile/*` | The signed-in member's own profile (Phase 7G step C); see the table in "Profiles" below. |
| `/api/v1/members/*` | What signed-in members may see of each other: the mentor directory and member profiles (Phase 9A); see "Member discovery" below. |
| `/api/v1/*` | Every other path returns the JSON 404 below. |

Startup does not query the database. An unreachable database therefore
shows as `503` on `/ready` rather than a failed start, so the process can
be observed and the database fixed without a restart.

## Authentication

All routes live under `/api/v1/auth`. Bodies are JSON (`application/json`);
unknown fields are rejected. Every response carries `Cache-Control: no-store`.
The lifetimes, token policy and table privileges are the approved ones in
`src/db/constants.ts`; the password and rate-limit policy is in
`src/auth/policy.ts`.

| Method and path | Body | Success | Notes |
|---|---|---|---|
| `POST /register/start` | `{ email }` | `202 { "accepted": true }` | Always the same answer. Creates or refreshes the single `registration_intents` row and e-mails the link only when one was issued (60 s cooldown, at most 5 links per 60-minute window; an existing account gets a `registration_duplicate` event and no e-mail). |
| `POST /register/resend` | `{ email }` | `202` | Identical to `/start`; exists so the UI can label it honestly. |
| `POST /register/complete` | `{ token, displayName, category, password, legal }` | `201 { account }` | `legal` is the three explicit declarations (see "Legal acceptance"): a missing, false or malformed declaration is `400 VALIDATION_FAILED`, a declaration of a version that is not the current one is `409 LEGAL_VERSION_MISMATCH` (nothing is consumed or hashed; the proof survives for a retry with the current version). Consumes the proof, creates the account, password, the three `registration` acceptance rows, pending role request (mentor, recruiter) and events in one transaction. **Does not create a session**; the user signs in afterwards. |
| `POST /login` | `{ email, password, rememberMe? }` | `200 { account, session, legal }` + cookie | `401 INVALID_CREDENTIALS` for an unknown address or wrong password (same message); `403 ACCOUNT_INACTIVE` for suspended or deactivated accounts after the password verified. |
| `GET /me` | none | `200 { account, session, authorization, legal }` | `401 AUTHENTICATION_REQUIRED` without a live session; a dead cookie is cleared. `authorization` is read fresh from the role tables on every call (see "Authorization"). |
| `POST /logout` | none required | `204` + cleared cookie | Revokes the current session. A body-less request is accepted; the Origin check still applies. |
| `POST /logout-all` | none required | `204` + cleared cookie | Revokes every session of the account. |
| `POST /password/forgot` | `{ email }` | `202 { "accepted": true }` | Always the same answer; an unknown or inactive account gets no e-mail. Issuing a new token supersedes the previous live one. |
| `POST /password/reset` | `{ token, password }` | `204` + cleared cookie | Replaces the password, revokes every session and consumes the token in one transaction. `400 RESET_TOKEN_INVALID` for a used, superseded, expired or unknown token. |

`account` is `{ id, email, displayName, category, status, createdAt }`;
`session` is `{ remembered, createdAt, expiresAt }`; `authorization` is
`{ capabilities, roleRequests }` (additive since Phase 7G step A, see
"Authorization"); `legal` is the member's own legal standing
`{ compliant, documents }` (additive since Phase 8A.2 step B, see "Legal
acceptance"; login succeeds whether or not it is compliant, because
acceptance is a signed-in action). Additional error codes: `FORBIDDEN`
(403, signed in but without the capability a route demands; the message
never names it), `LEGAL_ACCEPTANCE_REQUIRED` (403, signed in but without a
current explicit acceptance of every legal document; `details` names the
outstanding documents), `LEGAL_VERSION_MISMATCH` (409, a declaration names
a version that is not the current one; `details` names the field),
`VALIDATION_FAILED` (400, with `details`), `PASSWORD_REJECTED` (400, with a
`details` entry naming the rule), `REGISTRATION_TOKEN_INVALID` (400),
`ACCOUNT_EXISTS` (409, an account was created for the address while the
proof was pending; the proof is kept), `REGISTRATION_CLOSED` (403, the
three registration routes while `REGISTRATION_OPEN` is false), `REGISTRATION_CATEGORY_CLOSED` (403, `/register/complete` with a category outside `REGISTRATION_CATEGORIES`; the proof is kept), `ORIGIN_NOT_TRUSTED` (403),
`RATE_LIMITED` (429 with `Retry-After`), `SERVER_BUSY` (503 with
`Retry-After`, the hashing queue is full). The picture upload adds
`REQUEST_TIMEOUT` (408, the body did not arrive within its deadline) and
`REQUEST_ABORTED` (400, the client went away mid-body); see "Upload".

E-mail links point at the existing frontend routes
`/verify-email#t=<token>` (registration) and `/reset-password#t=<token>`
(reset). The approved design names `/register/complete`; the route is
changed together with the frontend integration, in `src/auth/policy.ts`.

## Legal acceptance (Phase 8A.2 step B)

Three versioned legal requirements apply to every member: the terms of
service (`terms`), the privacy policy (`privacy`) and the explicit adult
eligibility declaration (`adult_eligibility`, minimum age 18, see
`ADULT_ELIGIBILITY_MINIMUM_AGE` in `src/db/constants.ts`). Each has one
current version identifier from configuration (`LEGAL_TERMS_VERSION`,
`LEGAL_PRIVACY_VERSION`, `LEGAL_ADULT_ELIGIBILITY_VERSION`; the owner
approved `1.0` as the initial production identifier of each approved
document). A member is **compliant** when the append-only history
`legal_acceptances` holds an explicit row (`origin` `registration` or
`reacceptance`) of exactly the current version of every document;
otherwise the member is in the **restricted** state. Nothing else counts:
not a login, not the account's own `terms_version` columns, not a `legacy`
row of the very same version (migration 0010 copied the pre-existing
evidence of every account as `legacy` rows, so every account that existed
before step B must accept explicitly once), not a category or role. No
date of birth, age, IP address or user agent is recorded as acceptance
evidence; a declaration is the version identifier shown plus
`accepted: true`.

A **declaration** is `{ version, accepted: true }`; a declarations object
names all three documents, keyed by document identifier:

```json
{ "terms": { "version": "1.0", "accepted": true },
  "privacy": { "version": "1.0", "accepted": true },
  "adult_eligibility": { "version": "1.0", "accepted": true } }
```

Validation is strict (`400 VALIDATION_FAILED`, one fixed value-free rule
per failing field): every document must be present, `accepted` must be the
literal `true` (a false or missing declaration is refused, never treated as
a decline to record), `version` must have the identifier shape, and no
other field is accepted (no account identifier, no timestamp, no
signature). A well-formed declaration of a version that is not the current
one is `409 LEGAL_VERSION_MISMATCH` with `details` naming the field
(`legal.terms.version` at registration, `terms.version` on re-acceptance),
so a client that cached old requirements learns to reload them. The
declarations prove what the member saw; the versions recorded are always
the configured current ones.

| Method and path | Access | Success | Notes |
|---|---|---|---|
| `GET /api/v1/legal/requirements` | public, reads limiter | `200 { minimumAge, documents, registrationOpen, registrationCategories }` | `documents` is `{ terms: { version }, privacy: { version }, adult_eligibility: { version } }`; `minimumAge` is 18; `registrationOpen` is the configured `REGISTRATION_OPEN`; `registrationCategories` is the configured `REGISTRATION_CATEGORIES` in the fixed order. The frontend builds the registration and re-acceptance forms from this answer, offers only the listed categories, and shows registration as closed while the flag is false or while its published document versions do not match the versions here. |
| `GET /api/v1/legal/status` | session (restricted state allowed), reads limiter | `200 { legal }` | The signed-in member's own standing, the same object login and `GET /me` return. `401 AUTHENTICATION_REQUIRED` without a live session. |
| `POST /api/v1/legal/accept` | trusted origin, legal writes limiter (30 per 15 minutes per client, 429 with `Retry-After`), session (restricted state allowed), JSON | `200 { legal }` | Body: a declarations object. Records the member's explicit acceptance of the current versions and answers the new standing, which is compliant. Idempotent: repeating it, concurrently or later, records nothing new and keeps the original timestamps. `409 LEGAL_VERSION_MISMATCH` for stale declarations (nothing written). An account suspended before the request answers `401 AUTHENTICATION_REQUIRED` like every session route (the session no longer resolves); `403 ACCOUNT_INACTIVE` is answered only when the account was suspended between authentication and the row lock. |

`legal` is `{ compliant, documents }` with `documents` keyed by document
identifier: `{ version, accepted, acceptedAt }`, where `version` is the
current version, `accepted` says whether an explicit acceptance of exactly
that version exists, and `acceptedAt` is its PostgreSQL timestamp (ISO
8601) or `null`. Origins and legacy evidence are never serialised, and the
object is always the caller's own: no route reads an account identifier
from the path, query or body.

**Restricted state.** `requireLegalCompliance` (in
`src/middleware/legalCompliance.ts`) runs after the session and
authentication checks and before any member functionality: without a
session `401 AUTHENTICATION_REQUIRED`, with a session whose explicit
history lacks a current acceptance `403 LEGAL_ACCEPTANCE_REQUIRED` (stable
code; `details` is one `{ path: <document>, message }` entry per
outstanding document, no versions echoed). The standing is read from the
history on every request, so acceptance restores access at once with the
same session and a version change restricts at once without revoking
anything. Every `/api/v1/profile/*` route (reads and writes, pictures
included) demands compliance, and any capability-gated route must chain
`session, requireAuthenticated(), requireLegalCompliance(auth.legal),
requireCapability(...)` in that order; `requireCapability` is unchanged and
acceptance grants no capability. The restricted member keeps: login, `GET
/me`, `GET /legal/requirements`, `GET /legal/status`, `POST /legal/accept`,
logout, logout-all, and password recovery (forgot and reset), none of which
records or implies an acceptance. There is therefore no dead end: a
restricted member signs in, reads the requirements, accepts, and continues.

**Transaction and idempotency.** Registration writes the three
`registration` rows in the same transaction as the account, password, role
request and events (a failed history insert rolls the account back; a
fresh account has nothing to collide with, so the insert has no conflict
clause and a conflict fails the transaction). Re-acceptance is one
transaction in `DrizzleAuthStore.recordLegalAcceptance`: lock the
`accounts` row (`FOR NO KEY UPDATE`) and re-check `status = 'active'`; one
`INSERT ... ON CONFLICT ("account_id", "document", "version") WHERE
"origin" <> 'legacy' DO NOTHING RETURNING "document"` of the three
`reacceptance` rows (the partial unique index of 0010 is the arbiter, so a
retry, a concurrent request or a document already accepted at this version
inserts nothing for it and never touches the earlier row's timestamps);
a read-back of the explicit rows for the current versions that verifies
exactly one per document (anything else rolls back); then an `UPDATE` of
the `accounts` legal columns (`terms_version` / `terms_accepted_at`,
`privacy_version` / `privacy_acknowledged_at`, with `now()`) only for the
documents inserted in this transaction, plus `updated_at`, so the columns
always describe the member's latest explicit acceptance and a no-op
re-acceptance updates nothing. The adult eligibility declaration has no
`accounts` column; the history is its only record. Timestamps are the
transaction's PostgreSQL clock (`accepted_at` and `recorded_at` default to
`now()`; the runtime role may insert neither). `legal_acceptances` is never
updated or deleted, and the transaction is retried once on a serialization
failure or deadlock like the other write transactions. No `account_events`
row is written for an acceptance: the event vocabulary fixed by migration
0006 has no acceptance type and none is invented; the history row itself
is the record.

**Step C (frontend) integration requirements.** The registration completion
body sends `legal` (the declarations built from `GET /legal/requirements`)
instead of `acceptLegal: true`, which is now refused as an unknown field
(a bare flag is not a versioned declaration); the registration UI collects
three explicit, unchecked-by-default confirmations, the adult eligibility
one worded as a declaration that the member is at least 18. Login and `GET
/me` carry `legal`; when `legal.compliant` is false the frontend routes the
member to a re-acceptance page built from the current requirements that
posts `/legal/accept`, and treats `403 LEGAL_ACCEPTANCE_REQUIRED` from any
member route the same way; `409 LEGAL_VERSION_MISMATCH` means reload the
requirements and show them again. Only approved, published document texts
may be shown as effective; the backend holds version identifiers, not the
texts or their publication dates.

**Registration gate (beta launch).** `REGISTRATION_OPEN` (configuration
table above) decides whether `POST /register/start`, `/register/resend`
and `/register/complete` accept anyone: while it is `false` (the
production default) they answer `403 REGISTRATION_CLOSED` before the
limiter and the body, and `GET /legal/requirements` reports
`registrationOpen: false`, which the frontend shows as "registration is
not open yet". The frontend adds a second, independent condition from its
own document registry: it offers registration completion and
re-acceptance only when the terms, the privacy policy and the adult
eligibility declaration are published there as exactly the versions this
server records (`frontend/src/data/legalDocuments.ts`,
`frontend/src/lib/legal/publication.ts`), so the owner opens registration
by publishing the approved texts, setting the three `LEGAL_*_VERSION`
variables to the published identifiers, and then setting
`REGISTRATION_OPEN=true`. `REGISTRATION_CATEGORIES` narrows what an open
registration may be completed as (the student-first launch sets `student`;
`/register/complete` answers `403 REGISTRATION_CATEGORY_CLOSED` for the
rest, before the link is consumed). The owner-operated retention and data-rights
procedures the published policies commit to (eligibility thresholds of 24
hours for abandoned intents, 30 days for sessions and reset tokens, 90 days
for event IP addresses and 12 months for event records, applied by a daily
run for the intents and a monthly run for the rest; identity-verified
access, export and deletion through the contact address, with deletion
confirmed only after the Storage folder is emptied and checked) are the
dry-run-first, rollback-by-default SQL scripts and runbook under
`db/maintenance/` (owner-executed in the Supabase SQL Editor; the runtime
role cannot run them).

## Authorization

`src/auth/authorization.ts` is the policy; `src/middleware/authorize.ts`
applies it. Capabilities are a closed vocabulary, `mentor:access`,
`recruiter:access`, `admin:access`, `moderator:access`, computed by the
pure `computeCapabilities(account, records)` from server-side rows only:

* `account_roles` (member roles): a row grants its capability only while
  `status = 'approved'`; `pending`, `suspended` and `revoked` rows grant
  nothing.
* `admin_roles` (administrative roles): a row grants its capability only
  while `revoked_at IS NULL`.
* A non-active account (`suspended`, `deactivated`) holds no capability
  at all, and its session is no longer valid in any case.
* Roles are independent: several approved rows yield several
  capabilities, and none implies another. An administrator holds
  `moderator:access` only with a moderator row of their own.
* The registration `category` is never an input. It records what the
  person asked for and confers nothing; a `mentor`-category account with
  a pending row has no capability, a `student` with an approved mentor row
  has `mentor:access`.

`requireCapability(capability, auth.authorization)` is the reusable
middleware for protected routes, placed after `authenticate`: without a
session it answers `401 AUTHENTICATION_REQUIRED`, with a session that
lacks the capability `403 FORBIDDEN`, and it refuses to be built with a
value the policy does not define. The grant is computed from the role
rows on **every** request (`AuthStore.findAuthorization`, two SELECTs
with `account_id = $1`, no transaction), so a revocation written by the
owner takes effect on the next protected request without a logout. A
lookup failure is passed to the error handler and never admits the
request. Whatever the frontend caches from `GET /me` is a convenience for
navigation, never an authorization decision.

`GET /me` returns the member's own authorization as
`{ capabilities: [...], roleRequests: [{ role, status, requestedAt,
decidedAt }] }`: the reviewer (`decided_by`), administrative rows and
anything about another account are never serialised; an administrator's
standing is visible only through `capabilities`. No route creates, decides
or revokes roles: `account_roles` rows are inserted pending at
registration, and every decision and every `admin_roles` row remains
owner-executed SQL.

### Sessions and cookies

- The session token is 32 random bytes (base64url in the cookie); only its
  SHA-256 is stored. Lifetimes: 2 h idle / 24 h absolute, or 7 d idle / 30 d
  absolute with `rememberMe`; `last_seen_at` is touched at most every 5 min.
- The cookie `upliftra_session` is host-only (no `Domain`), `HttpOnly`,
  `SameSite=Lax`, `Path=/`, `Secure` per the `APP_ORIGIN` rule above.
  Remembered sessions carry `Max-Age`; others are session cookies. Clearing
  uses the same attributes.
- Every request re-checks revocation, idle and absolute expiry, and the
  account status, so a suspension takes effect on the next request.

### Cross-site request forgery

The frontend and API share one origin (Vite proxy in development, same-origin
routing in production). Three independent controls apply to every
state-changing auth route: JSON-only bodies (no form encodings are parsed),
`SameSite=Lax` on the cookie, and an exact trusted-origin check. The check
accepts a request only when its `Origin` header equals `APP_ORIGIN` exactly
or, when no `Origin` is sent, its `Referer` parses to that origin. Missing,
`null`, duplicated or foreign values are refused with `403
ORIGIN_NOT_TRUSTED`. `GET /me` is a read and is not subject to the check.

### Passwords

- 15-128 Unicode code points after NFC normalisation, at most 512 UTF-8
  bytes, no C0/C1 control characters; spaces and any script are allowed and
  there are no composition rules. Over-long input is rejected, never
  truncated. The same normalisation runs before hashing and before
  verification.
- An offline blocklist refuses a curated list of common passwords and
  product terms, passwords containing the user's e-mail address or display
  name, and trivial repetitions or sequences. **Limitation:** the list is
  curated and short, not a breach corpus, and there is no online lookup;
  it catches the obvious, not the merely weak.
- Hashing is native asynchronous scrypt, N=2^17, r=8, p=1, 16-byte salt,
  32-byte key, stored as `$scrypt$ln=17,r=8,p=1$<salt>$<key>`. Stored
  hashes are parsed strictly and the parameters must be on the allowlist
  before any verification runs. At most 2 derivations run concurrently
  and 16 wait; beyond that the request gets `503 SERVER_BUSY`.
- Unknown addresses get an equal-cost dummy derivation so the obvious
  timing difference is removed. **This does not make the response time
  indistinguishable**: database lookups, queueing and the network still
  vary, and no such guarantee is claimed.
- Login re-reads the stored hash inside the session-creating transaction
  under an account row lock and refuses if it changed since verification.

### Rate limiting

In-memory sliding windows, keyed by the trusted client identity
(`clientKey()`: the edge-forwarded address after edge authentication,
otherwise `req.ip`, which honours `TRUST_PROXY`; no other header is ever
read; see "Edge authentication"): 20 attempts per IP per 15 min
on every credential-bearing or e-mail-sending route, 10 login attempts per
address per 15 min, 5 link deliveries per address per 15 min, and a separate
120 reads per IP per minute for `GET /me`, logout and logout-all so a
locked-out attacker cannot also lock a signed-in user out of reads. Each
limiter holds at most 10 000 keys and evicts the oldest. **Limitation:**
the counters live in the process, so they reset on restart and are not
shared between processes; multi-instance deployment needs a shared store.

### E-mail

`src/email/` is a provider-independent interface (`EmailSender.send` with a
plain-text body and an optional self-contained HTML alternative). Three
implementations exist:

* a **fake** for tests (`fake.ts`, records messages in memory, not
  selectable through configuration);
* the **development-only file outbox** (`fileOutbox.ts`): each message
  becomes a text file in `EMAIL_OUTBOX_DIR` (exclusive create, never
  overwritten; on POSIX the directory is created `0700` and files `0600`,
  on Windows those modes are ignored and the directory's own ACL is the
  access control, so keep it in a private location). Enabled only by an
  explicit `EMAIL_PROVIDER=file` outside production; `backend/.outbox/` is
  the suggested location and is Git-ignored;
* the **Resend provider** (`resend.ts`, Phase 7F): real delivery through
  `POST https://api.resend.com/emails` using Node's built-in `fetch` (no
  SDK, no dependency), `EMAIL_PROVIDER=resend`, the only provider accepted
  in production.

Whichever provider is configured, messages are handed to it only after the
database transaction committed, message bodies, links, addresses and tokens
are never logged, and a delivery failure is logged as a warning with the
operation name, the provider label and (for Resend) a closed set of
diagnostic fields, while the client still gets the same `202`. There is no
fallback from one provider to another: a Resend failure is a logged failure,
never a message silently written to the outbox.

**Delivery** (`dispatcher.ts`). The hand-off is to a bounded in-process
dispatcher, not to the provider directly, and the request does not wait
for the provider. Before this change the registration-start and
password-recovery responses were identical for every address but took
longer for an address that triggered a message (up to two 10 s Resend
attempts), so the response time revealed whether an address was
registered. Now `enqueue` returns synchronously whether or not a message
is involved. The dispatcher runs at most 2 sends at once, holds at most 64
waiting messages, logs every outcome (`e-mail delivered`, `e-mail delivery
failed` through the safe serializer, `e-mail not queued` with the reason
`queue_full`, `draining`, `budget_hour` or `budget_day`), never rejects, and is drained explicitly at
shutdown within `SHUTDOWN_TIMEOUT_MS`: intake closes only once the HTTP
server has closed, so a request that completes during the HTTP drain
still hands its message over; queued and in-flight messages then get the
remaining budget alongside the pool close, and what is still pending at
the deadline is counted as `abandoned` and treated like a forced close
(exit code 1); abandoned queued messages are discarded from memory at that
moment rather than kept until the process ends, while sends already in
flight settle on the provider client's own timeout. A sender that throws
synchronously is handled exactly like a rejected send. A dropped
message is recovered the same way as a failed one: the member requests a
new link after the cooldown. There is no durable queue: a process crash
loses what was in flight, exactly as it did before, when the response was
already sent. **This is not a claim of full timing-enumeration
resistance**: the database work before the hand-off still differs between
a known and an unknown address (a token is generated and stored only for a
known one), a difference of local work in the same process rather than a
network round trip. Closing that gap safely would need constant-work
store paths; it is recorded as a residual risk for separate approval.

**Outbound budget** (Phase 8B.1). On top of the queue bound, the
dispatcher enforces a process-wide budget of messages handed to the
provider: 60 per sliding hour and 300 per sliding day by default
(`EMAIL_BUDGET_PER_HOUR`, `EMAIL_BUDGET_PER_DAY`; integers up to 100 000,
day at least hour). The per-address and per-client limiters bound one
sender; the budget bounds the whole process, so an attacker spraying
registration or recovery requests across many addresses and many client
addresses cannot exhaust the provider quota or the sending domain's
reputation. It is checked after the queue bound (a message the queue
refuses spends no budget), a message over budget is dropped and logged
with `reason: budget_hour` or `budget_day` and a `retryAfterSeconds`, and
the response the member already received is unchanged (`202`): the
registration or reset link simply does not arrive, and the member
requests a new one later. The budget uses the same bounded sliding-window
counter as the limiters, so it resets on restart and is per process; a
too-low value shows up as `budget_*` drops in the logs long before anyone
is harmed, since legitimate beta traffic is a handful of messages an hour.

**Templates** (`templates.ts`, `html.ts`): registration and password reset
share one branded layout built from the frontend design tokens (navy header
with the wordmark and the tagline *Learn. Connect. Grow.*, a single
brand-blue button, the full link as a fallback, the approved lifetime (60
minutes for registration, 30 for reset, single use) and a security notice).
The HTML is table-based, inline-styled and self-contained: no images, web
fonts, tracking pixels, tracking links or external resources; every
interpolated value is HTML-escaped; the token stays in the URL fragment
exactly as in the plain-text body. The plain-text body is always sent as the
alternative and is the only body the file outbox records.

**Resend provider behaviour.** One request per message, authenticated with
`Authorization: Bearer <RESEND_API_KEY>`, sender `Upliftra Network
<EMAIL_FROM>`, recipient, subject, text and html only (no tags, headers or
attachments). Controls:

* a 10-second timeout per request, after which the request is aborted;
* redirects are never followed (`redirect: 'error'`; a 3xx answer is a
  failure);
* the response body is read up to 64 KiB and must be JSON with a string
  `id`; anything else is `malformed_response`;
* every message carries an `Idempotency-Key`, so the **single** retry
  allowed after a connection failure or a 5xx answer can never produce a
  duplicate (Resend de-duplicates on the key). Nothing else is retried: a
  4xx answer (`rejected`, `unauthorized` for 401/403), a 429 (`rate_limited`,
  with `Retry-After` when sent) and a timeout are reported as they are;
* the provider logs nothing and throws `EmailDeliveryError` whose fields are
  a closed vocabulary (`reason`, HTTP `status`, `retryAfterSeconds`,
  `attempts`, and `accepted`: `no`, or `unknown` for a timeout or a
  malformed 2xx answer, when Resend may already have queued the message).
  The API key, the recipient, the body, the links, the request headers and
  the raw provider response never appear in an error or a log line.

**Owner-run configuration** (never performed from this repository): verify
the sending domain in the Resend dashboard (DKIM and the sending records;
receiving is not needed), keep **open and click tracking disabled** for the
domain so links are not rewritten, create an API key with sending
permission only, then set `EMAIL_PROVIDER=resend`,
`EMAIL_FROM=no-reply@mail.upliftranetwork.com` and `RESEND_API_KEY` in
`backend/.env` (see `.env.example`) and restart the server; the startup line
reports `emailProvider: "resend"` and nothing else about the configuration.

**Limitations.** Acceptance by the Resend API (`200` with an `id`) means the
message was queued; it does not guarantee delivery to the inbox (bounces,
spam filtering and provider-side delays are only visible in the Resend
dashboard). Delivery happens after the transaction committed and after the
response was sent, so a failure cannot undo the issued token: the client
has already received `202`, the attempt is logged, and the person recovers
by requesting a new link (registration:
after the 60-second cooldown, within the 5-link budget; password reset: a
new request supersedes the previous token). A timeout or malformed answer
leaves the outcome unknown; the next request issues a fresh token and a
fresh message, which is safe because the earlier link is replaced. The
offline tests exercise the provider through an injected transport only; the
real endpoint is contacted solely by the owner-run live verification.

### What the offline tests do and do not prove

`tests/auth-store-drizzle.test.ts` drives the real Drizzle store against a
recording fake pool and asserts the exact SQL, parameter order, lock
clauses, `BEGIN`/`COMMIT`/`ROLLBACK` sequencing, client release, the
absence of `RETURNING` on `account_events`, the two-column `account_roles`
insert, and that every statement stays inside the runtime privilege
matrix. It does **not** prove how PostgreSQL executes those statements:
locking, constraint behaviour, grants and transaction semantics are
verified only by the owner-run live step. The owner has exercised the live
authentication flows and Resend delivery against the cloud project
(owner-confirmed, recorded outside this repository); that verification is
separate from, and never replaced by, the offline results.

## Profiles (Phase 7G step C)

`/api/v1/profile` serves the signed-in member's own profile and nothing
else: every route requires an authenticated **active** account whose legal
standing is current (403 `LEGAL_ACCEPTANCE_REQUIRED` otherwise, see "Legal
acceptance"), the account acted on is always the session's, and no route reads an account identifier
from the path, query or body. The module mirrors the authentication layout
(`src/profile/` for types, validation, rules, store interface, Drizzle
store, services and completion; `src/modules/profile/router.ts` for HTTP)
and reuses the authentication middleware, trusted-origin check, rate-limit
and error conventions. Nothing is written at registration and no backfill
exists: an account without a `profiles` row reads as an empty private
profile, and the row is created by the first write of a head field.

| Method and path | Purpose |
|---|---|
| `GET /api/v1/profile/me` | The whole profile: head, education, experience, skills, achievements and the computed completion. Read-only; creates nothing. |
| `PATCH /api/v1/profile/me` | Changes any of `displayName`, `headline`, `about`, `location`, `visibility`; at least one. The display name is updated in `accounts` (its only home) and the head fields in `profiles`, in one transaction. Answers like `GET`. |
| `POST /api/v1/profile/me/education` | Adds an education record at the next position; `201 { education }`. |
| `PATCH /api/v1/profile/me/education/:id` | Partial update of the member's own record; `200 { education }`. |
| `DELETE /api/v1/profile/me/education/:id` | Deletes it and closes the gap in the positions; `204`. |
| `POST`, `PATCH`, `DELETE` `/api/v1/profile/me/experience[/:id]` | Same for experience (`{ experience }`). |
| `PUT /api/v1/profile/me/skills` | Replaces the whole skill list atomically; `200 { skills }`. |
| `POST`, `PATCH`, `DELETE` `/api/v1/profile/me/achievements[/:id]` | Same for achievements (`{ achievement }`). |
| `PUT /api/v1/profile/me/picture` | Replaces the member's picture: the request body is the image bytes (JPEG, PNG or WebP, at most 5 MiB, `Content-Type` from the allowlist, no `Content-Encoding`); `200 { picture }`. See "Profile pictures" (Phase 7G.2). |
| `GET /api/v1/profile/me/picture?v=<version>` | The stored 256 × 256 JPEG of the signed-in member, for exactly the current version; `404 PROFILE_PICTURE_NOT_FOUND` otherwise. |
| `DELETE /api/v1/profile/me/picture` | Removes it; `204`, or `404 PROFILE_PICTURE_NOT_FOUND`. |

Every response carries `Cache-Control: no-store`. `GET` runs the reads
limiter (120 per minute per client), resolves the session, requires it and
requires a current legal standing. Every state-changing route, the
body-less `DELETE` included, runs in order: trusted-origin check (403
`ORIGIN_NOT_TRUSTED`), writes limiter (60 per minute per client, 429 with
`Retry-After`), session resolution, authentication requirement (401
`AUTHENTICATION_REQUIRED`), legal-compliance requirement (403
`LEGAL_ACCEPTANCE_REQUIRED`, see "Legal acceptance"), then, where a body
exists, the JSON requirement (415) and strict validation (400
`VALIDATION_FAILED`, one fixed value-free rule per failing field). Because
the session lookup only resolves active accounts, a suspended or deactivated
account is answered 401 before any handler; the store re-checks
`status = 'active'` under the account lock as well and the service maps
that refusal to 403 `ACCOUNT_INACTIVE`.

**Response contract.** `GET` and `PATCH /me` return
`{ profile, education, experience, skills, achievements, completion }`:
`profile` is `{ displayName, headline, about, location, visibility,
updatedAt }` (`updatedAt` is `null` until the row exists; `visibility` is
`private` or `members`); the lists are ordered by `position`; child records
carry `id`, `position`, their content fields, `createdAt` and `updatedAt`
as ISO-8601 strings; a skill is `{ skill, level, position }` (the canonical
key is internal). No response contains an e-mail address, status, category,
role, capability, legal version, session or account identifier.

**Validation.** Bodies are `strictObject`s: an unknown field, and therefore
any protected account field (`email`, `category`, `status`, `id`, roles,
legal acceptance) or any server-side field (`position`, `skillKey`,
`accountId`), fails with `contains unknown fields`. Text is normalised
before it is checked (`src/profile/normalize.ts`): NFC, line endings to
`\n` in multi-line fields, whitespace runs collapsed, ends trimmed, blank
runs capped at one empty line; control characters, lone surrogates and
non-characters are refused; limits are counted in code points on the
normalised value (headline 120, location 120, about 2000, names 160,
descriptions 1000 / 2000 / 1000, skill 60); an optional field that is empty
after normalisation is stored as `NULL`. Years are whole numbers from 1900
to 2100 and months from 1 to 12. Date consistency (`src/profile/rules.ts`)
is an application rule evaluated against the clock in UTC: nothing starts
or ends after the current month, an end is never before its start, a
current record has no end, an experience end needs both year and month, an
achievement month needs its year. On a partial update these rules run
inside the write transaction on the merged record, so a patch cannot make
a stored record inconsistent.

**Writes.** Every write is one transaction that first locks the `accounts`
row with `FOR NO KEY UPDATE` and re-reads `status` and `display_name`; the
profile tables follow in the approved lock order and nothing else is
locked. Positions are server-assigned: an insert takes `count` and
`max(position) + 1` under the lock and answers `409 PROFILE_LIMIT_REACHED`
(details `[{ path: <section>, message: "allows at most N records" }]`) at
the ceiling (education 20, experience 30, skills 50, achievements 30)
before the constraint would fire; a position CHECK or unique violation that
still reaches the database is reported as the same 409, never a 500. After
a deletion the following records move down one at a time in ascending
order, each single-row update targeting the slot the previous one freed
(never a bulk decrement, which could collide on the immediate unique
index). `PUT /me/skills` validates the whole list first (derived key
non-empty and at most 60 characters; no two labels folding to the same
key, reported at `skills.<i>.skill`; at most 50 entries, else 409), then
deletes the account's skills and inserts the list with positions `0..n-1`
in one transaction; a failure leaves the previous list intact. The skill
key is `NFKC` → locale-independent lower-case → `NFKC` → whitespace
collapsed → trimmed, derived once in application code and stored; the
database never recomputes it with `lower()`. A missing record and another
member's record answer the same `404 PROFILE_RECORD_NOT_FOUND`; a path
identifier that is not a UUID answers the same way. Serialization failures
and deadlocks are retried once (`src/db/retry.ts`, shared with the
authentication store). No profile write records an `account_events` row.

**Completion** (`src/profile/completion.ts`) is derived on every read and
never stored. Each section is complete or not; the percentage is the sum of
the weights of the complete sections, always an integer from 0 to 100, and
the response lists `sections` (key, weight, complete), `completed` and
`missing`. The weights are the same for every account category and never
depend on a role approval, a picture or the mere existence of a `profiles`
row (an empty row scores like no row); the display name is not a section
because registration already requires it.

| Section | Weight | Complete when |
|---|---|---|
| `headline` | 15 | `headline` is set |
| `about` | 20 | `about` is set |
| `location` | 10 | `location` is set |
| `education` | 15 | at least one education record |
| `experience` | 15 | at least one experience record |
| `skills` | 15 | at least three skills |
| `achievements` | 10 | at least one achievement |

**What the offline tests prove.** `tests/profile-normalize.test.ts`
(normalisation, key derivation, completion), `profile-validation.test.ts`
(schemas and rules), `profile-services.test.ts` (date rules, ceilings,
renumbering, atomicity and isolation over the in-memory store),
`profile-router.test.ts` (the middleware chain, contracts, origin, rate
limits, protected fields, cross-account 404s, logging without content) and
`profile-store-drizzle.test.ts` (the exact SQL, lock clause, parameter
scoping, `BEGIN`/`COMMIT`/`ROLLBACK`, retry, the privilege audit shared
with the authentication store in `tests/support/sql-audit.ts`) run without
a database. As with authentication, they do not prove how PostgreSQL
executes the statements: locking, constraint behaviour and transaction
semantics against the applied schema remain owner-run verification, and
no profile flow has yet been exercised live (pending).

### Profile pictures (Phase 7G.2)

One picture per member, stored as a private object in Supabase Storage
and described by one row in `upliftra.profile_pictures` (migration 0009,
applied by the owner and owner-verified). The bytes never enter
the database and no storage URL, bucket name, object key or credential
ever reaches the browser: every avatar loads from the backend route
above, which streams the bytes with the cookie session.

**Contract.** `GET /profile/me`, `PATCH /profile/me`, `GET /auth/me`,
`POST /auth/login` and `POST /auth/register/complete` carry
`picture: { version, updatedAt } | null` (on `profile` and on `account`
respectively); `PUT /profile/me/picture` answers `{ picture }` with the
version the backend assigned. `version` is 32 lower-case hexadecimal
characters (16 random bytes), new on every upload, so an address is never
reused for different bytes.

**Upload (`PUT /me/picture`).** The route runs, in this order and before
any byte of the body is read: trusted-origin check (403), the writes
limiter, the dedicated picture-writes limiter (12 per hour per client
across `PUT` and `DELETE`, 429 with `Retry-After`), session resolution,
the authentication requirement (401), the provider check (503
`STORAGE_UNAVAILABLE` with `Retry-After: 30` while
`STORAGE_PROVIDER=none`), then the header checks: a `Content-Encoding`
other than `identity` is refused with 415 `UNSUPPORTED_MEDIA_TYPE`
(compressed bodies are never inflated), a content type outside
`image/jpeg`, `image/png`, `image/webp` with the same 415, and an empty
body with 400 `PROFILE_PICTURE_INVALID`.

Receiving the body and decoding it are admitted separately
(`src/profile/uploadBody.ts`, `PROFILE_PICTURE_UPLOAD` and
`PROFILE_PICTURE_PROCESSING` in `src/profile/policy.ts`). The body is
received only inside a slot of the **upload limiter** (at most 8 bodies
being buffered at once, 8 more waiting with nothing of theirs read, any
further request answered 503 `SERVER_BUSY` with `Retry-After: 5` at
once), so the process never holds more than 8 × 5 MiB of upload bytes.
Each body has an **absolute deadline of 30 seconds** from the moment
receiving starts, which incoming bytes never extend: a declared length
above 5 MiB is refused 413 `PAYLOAD_TOO_LARGE` before a byte is read, a
body that grows past it is refused 413 as it arrives, a body that ends
short of its declared length 400 `BAD_REQUEST`, a client that goes away
400 `REQUEST_ABORTED`, and a body that has not ended by the deadline 408
`REQUEST_TIMEOUT`. Every refusal settles at once: the slot is released,
the buffered chunks are dropped and nothing further is buffered. The
rest of the body is then **discarded, not kept**, until it ends or the
deadline passes, and the answer is sent only then, so a client that is
still sending receives it instead of a connection reset; a request whose
body never ends is destroyed one second after the deadline, which closes
the connection. The same bounded discard applies to a request the upload
limiter refused. Only a complete body asks for a slot of the **decoding
limiter** (at most 2 decodes at once, 4 complete uploads waiting, beyond
that 503 `SERVER_BUSY` with `Retry-After: 5` without decoding), so a slow
or stalled sender can hold neither a decoding slot nor a buffer for
longer than the deadline. `tests/profile-upload-body.test.ts` proves the
receiver's rules on a stream double and
`tests/profile-picture-router.test.ts` proves them end to end over raw
sockets (a slow sender, a refused second upload, the deadline under a
trickle, a disconnect mid-body, an oversized declaration, a client that
has already sent it all). The
pipeline
(`src/profile/pictureImage.ts`, on `sharp` 0.35.6 with its bundled
libvips 8.18.8) then: sniffs the container by magic bytes and refuses a
declared type that does not match them, an unknown container (GIF, SVG,
BMP, text) and an animated image (an APNG by its `acTL`/`fcTL`/`fdAT`
chunk, which the decoder alone would not refuse, and an animated WebP by
the `VP8X` animation flag or an `ANIM`/`ANMF` chunk); reads the header
with the decoder's 25-million-pixel ceiling in force (an image above it
is refused by the decoder before its header is reported, and named
`too_many_pixels` only by matching the decoder's own refusal, never by
lifting the ceiling) and refuses sides outside 64 to 6000 pixels or more than 25 million
pixels; decodes one page with `failOn: 'error'`, a 25-million-pixel
decoder ceiling, at most four channels and no `unlimited` mode; applies
the EXIF orientation, flattens transparency onto white, converts to
8-bit sRGB, crops to a centred square and resizes to 256 × 256; and
encodes a baseline (non-progressive) JPEG (quality 82, 4:2:0, trellis
quantisation and overshoot deringing; the mozjpeg preset is not used
because its scan optimisation forces progressive output) with every
EXIF, ICC and XMP block dropped. A derivative above 512 KiB is refused
rather than stored. Every refusal is 400 `PROFILE_PICTURE_INVALID` with
one fixed, value-free rule at `details[0].path = "picture"`; decoder
messages are never echoed.

**Retrieval (`GET /me/picture?v=`).** Reads limiter, session, then the
row: a missing row, a version that is not the row's or a malformed
version answer 404 before storage is touched. The bytes are fetched from
storage by the backend and sent with `Content-Type: image/jpeg`,
`Content-Length`, `Cache-Control: private, no-store`,
`Content-Disposition: inline; filename="profile.jpg"`,
`X-Content-Type-Options: nosniff` and `Vary: Cookie`; no `ETag` or
`Last-Modified` is set and conditional request headers never produce a
304. A row whose object is gone from storage answers 404 and logs
`profile.picture.missing_object` (without the key, see "Logging"); a storage failure
answers 503 `STORAGE_UNAVAILABLE` with a JSON body, never partial image
bytes.

**Storage (`src/storage/`).** `ObjectStorage` has three operations
(`put`, `get`, `delete`) over one canonical key layout,
`<account uuid>/<version>.jpg`, which the client refuses to deviate from
before any request. The Supabase implementation (`supabase.ts`) sends
the secret key on the `apikey` header only (never `Authorization: Bearer`,
which is the legacy JWT form), uploads with
`POST /storage/v1/object/{bucket}/{key}` and `x-upsert: false`, reads
with `GET /storage/v1/object/authenticated/{bucket}/{key}` and deletes
with `DELETE /storage/v1/object/{bucket}/{key}` (paths and headers taken
from the Supabase Storage documentation; **not yet verified against a
live project**). Every request has a 10-second timeout,
`redirect: 'error'` and a bounded answer size (16 KiB of JSON, 512 KiB of
image); failure bodies are discarded without being read (they can echo
the request); a 2xx upload answer must name a `Key`, otherwise the
outcome is `malformed_response` with acceptance `unknown`. Failures form
a closed vocabulary (`unconfigured`, `invalid_key`, `timeout`, `network`,
`redirect`, `malformed_response`, `unauthorized`, `not_found`,
`conflict`, `too_large`, `rate_limited`, `rejected`, `unavailable`),
each with `accepted: 'no' | 'unknown'`, and no `StorageError` message or
log field ever carries the key, the bucket, the origin or the
credential; logs record `storage: { reason, accepted, status,
retryAfterSeconds }` and, where relevant, the object key.

**Consistency.** The object is written first, then the row is replaced
in one transaction under the account lock (`replacePicture`: lock,
re-check `status = 'active'`, read the current key, update or insert,
return the row and the previous key); only after the commit is the
previous object deleted. The rules, each with a regression test in
`tests/profile-picture-router.test.ts`:

* a refused upload (`accepted: 'no'`) leaves nothing to clean up;
* an upload whose outcome is unknown (timeout, unreadable success) is
  followed by a best-effort delete of the new key and answers 503;
* a definite transaction failure after the object was stored deletes the
  new object (`profile.picture.replace.rollback_cleanup`) and leaves the
  previous picture untouched; an account found inactive under the lock
  does the same and answers 403 `ACCOUNT_INACTIVE`;
* an **uncertain commit** (the driver failed at `COMMIT`, reported as
  `StoreCommitUncertainError`, never retried blindly) is resolved by
  **one** re-read of the row: if the row read references the new object
  the commit went through, that row is the answer (nothing is read
  again, so a replacement racing in afterwards can never turn a commit
  that went through into a reported failure) and the previous object is
  **preserved** (its key was lost with the answer); if the old row is
  still there the error surfaces and the new object is **preserved** and
  logged at `error` level as `profile.picture.orphan_preserved` with
  `reference` (`unreferenced`, `referenced` or `unknown` when the re-read
  failed too); an object is never deleted on a guess, and never while a
  committed row may still reference it;
* a removal under an uncertain commit deletes the object only once the
  row is seen gone, otherwise preserves and logs it;
* a failed cleanup never fails the request; the event is logged as
  `profile.picture.cleanup_failed` (warn) with the cleanup it belonged to.

**Orphans accumulate** under the preserving rules above and after failed
cleanups; nothing deletes them automatically. The reconciliation is an
**owner-operated procedure** (a worker is deferred): (1) list the
objects in the bucket (Supabase dashboard, or the Storage API list
endpoint with the secret key, from the owner's machine); (2) run the
read-only query `SELECT object_key FROM upliftra.profile_pictures` under
the owner's own role; (3) an object whose key is in that result is
referenced and must stay; (4) an object whose key is not in the result
and whose creation time is older than one hour (so no upload can still be
in flight) may be deleted; the `orphan_preserved` and `cleanup_failed`
log events say how many such objects to expect and when, never which
(no key is logged); (5) a row whose object is missing (the member sees
404 and the backend logs `profile.picture.missing_object`) is found by
comparing the query result against the bucket listing and removed by
the owner with a reviewed `DELETE ... WHERE object_key = ...` so the
member can upload again. Every step is prepared and reviewed with the
owner and executed by the owner; nothing here runs it.

**Residual risks.** The storage credential is a long-lived Supabase
**secret API key**, and a secret key is a **project-wide** credential:
it bypasses row-level security and reaches every Storage bucket and
every other resource the project's service role can reach (the
PostgREST data API included), not only the pictures bucket. Creating a
separately named key for this backend gives independent rotation and
revocation; it does **not** narrow what the key can do, and nothing in
Supabase scopes a secret key to one bucket. A compromise of the backend host therefore exposes the whole
project through this key until it is revoked, not just the pictures.
Mitigations: the key is held in the backend environment only, never
logged, never sent to the browser, and used on the storage client alone
(the backend reaches the database through its own, least-privileged
`DATABASE_URL` role, never through this key); the bucket is private;
the key is rotated in the Supabase dashboard. A credential genuinely limited to
one bucket would need a different mechanism (a scoped storage token
minted server-side, or a separate storage account), which is deferred
and recorded as a decision for the owner. The REST paths and header semantics are
documented, not live-tested. The bucket's own limits (512 KB file size,
`image/jpeg` only) are configured by the owner, not by code, and are a
second line behind the pipeline's. Pictures are served through the
backend with `no-store`, so each avatar render is one authenticated
request; there is no CDN and no caching by design in this phase.

**Owner setup for live use** (done by the owner, December 2026;
owner-confirmed, recorded outside this repository). Migration 0009 was
applied through the Supabase SQL Editor after review (see "Migrations"):
`POST /auth/login`, `GET /auth/me`, `GET /profile/me` and
`PATCH /profile/me` all read `upliftra.profile_pictures` on every call,
whatever `STORAGE_PROVIDER` is set to, so the table must exist before this
backend is started against any database (the readiness probe now reports
503 instead of letting such a backend be marked healthy). The private
bucket `upliftra-user-profile-pictures` was created with a 512 KB
file-size limit and `image/jpeg` as the only allowed MIME type; a secret
API key (`sb_secret_...`) named for this backend exists (a project-wide
credential, see "Residual risks"); the four
`STORAGE_*` / `SUPABASE_STORAGE_*` variables are set in the owner's local
`backend/.env`; upload, retrieval, replacement and removal were exercised
live. With `STORAGE_PROVIDER=none` every picture route still answers 503
`STORAGE_UNAVAILABLE`.

**What the offline tests prove.** `tests/storage-config.test.ts` (the
four variables, every rule, no value in any message),
`storage-supabase.test.ts` (the exact URL, method and headers of each
request against a recorded fake transport, the status classification,
discarded failure bodies, the timeout, redirect and network cases, key
refusal before any request), `profile-picture-image.test.ts` (the real
decoder on generated fixtures: the three formats, type mismatch, an APNG
the decoder reports as a plain PNG, a spec-shaped two-frame animated
WebP, truncated files, every dimension bound, EXIF orientation, metadata
stripping, flattening, the stored-size ceiling, the installed `sharp`
version), `profile-picture-router.test.ts` (the middleware order, the
headers, every consistency rule above over the in-memory stores, the
logs) and the picture cases of `profile-store-drizzle.test.ts` (the exact
SQL of `loadPicture`, `replacePicture` and `deletePicture`, the lock, the
privilege audit, `StoreCommitUncertainError` at `COMMIT`, the single
retry on a serialization failure) run without a database, without a
network and without a bucket. They do not prove how Supabase Storage or
PostgreSQL behave: **no live service was contacted**, and the live checks
remain pending.

## Member discovery (Phase 9A)

What signed-in members may see of each other, under `/api/v1/members`.
This is the first use of the `visibility` preference stored since Phase
7G: a member whose profile is `private` (the default, and what every
account has until the member changes it in the editor) is invisible on
every route below, exactly as before this phase. Nothing is public: every
route needs a live session and legal compliance, like the profile routes.

| Method and path | Access | Success | Notes |
|---|---|---|---|
| `GET /members/mentors?limit=&cursor=` | session, compliant | `200 { mentors: [MemberSummary], nextCursor }` | Active accounts with an **approved** `mentor` role and `members` visibility, in display-name order (byte order, the `"C"` collation) then account id. `limit` is 1-50 (default 20); `cursor` is the opaque value of the previous page's `nextCursor`; `400 VALIDATION_FAILED` names `limit` or `cursor` with a fixed rule, never the value. |
| `GET /members/:accountId/profile` | session, compliant | `200 { member, education, experience, skills, achievements }` | Any member, mentor or not, who is active and chose `members` visibility. `member` carries `accountId`, `displayName`, `headline`, `about`, `location`, `roles` (approved member roles only), `updatedAt`, `picture`. Never the visibility preference, the completion score, the e-mail, status, category, legal standing, sessions or role requests. |
| `GET /members/:accountId/picture?v=<version>` | session, compliant | `200 image/jpeg` | The member's current picture when `version` names it, streamed with the same headers as `GET /profile/me/picture` (`Cache-Control: private, no-store`, `Vary: Cookie`, never a 304). |

**One answer for every refusal.** `404 MEMBER_NOT_FOUND` is returned for
an account that does not exist, one that is `suspended` or
`deactivated`, one whose profile is `private` or has no `profiles` row,
and an id that is not a UUID; no detail distinguishes them, so a request
can never confirm that a private member exists. The picture route applies
the member rule first and reads no picture row for a member who may not
be read; only then does a stale or malformed version answer
`404 PROFILE_PICTURE_NOT_FOUND`.

**Policy in one place.** `src/members/policy.ts` holds `isMemberVisible`
(`status = 'active' AND visibility = 'members'`), the page sizes and the
reads limiter rule (120 per IP per minute, separate from the profile and
authentication budgets). The directory query encodes the same rule in its
predicates (`store.drizzle.ts`), so a member who does not qualify is never
read and then dropped; the viewer's identity plays no part in the answer,
so every member sees the same directory. A change of visibility, a role
decision or a suspension takes effect on the next request: nothing is
cached (`Cache-Control: no-store` on every response).

**Reads only.** The store (`src/members/store.ts`) has two methods,
`findMemberHead` and `listMentors`, both plain `SELECT`s outside any
transaction over `accounts`, `profiles`, `account_roles`,
`profile_skills` and `profile_pictures`, all of which the runtime role may
read; a visible member's records and picture bytes are then read through
the profile store and the picture service, so the profile tables keep one
reader implementation. No migration, grant or new table was needed.

**Paging.** Keyset, not offset: `nextCursor` is base64url of the last
entry's `(displayName, accountId)`, validated strictly on return (only the
canonical encoding is accepted) and compared in byte order on both sides
(`collate "C"` in SQL, `compareCodePoints` in the in-memory double), so a
page is stable under concurrent sign-ups and the cursor means the same
position on every host. A directory entry carries the first 8 skills by
position; the profile carries them all.

**Still private by contract.** The published privacy and terms drafts say
that profiles are private today and that the preference only records a
wish "once member discovery exists". Deploying this phase makes that
sentence untrue for members who chose `members`: the legal texts (both
the frontend copies in `frontend/src/data/` and the drafts in
`.tooling/beta-launch/legal-texts/`) and the profile editor's wording must
be updated, and the owner must approve both, before the routes are
reachable from the public origin. Until then the backend change is inert:
no frontend calls these routes.

**Offline verification.** `tests/members-policy.test.ts` (the rule, the
order, the cursor codec and its refusals, the query parsing),
`tests/members-router.test.ts` (the middleware chain, every exclusion of
the directory, the order and paging over shared display names, the
response shapes, the uniform 404, a visibility flip, the picture headers
and the no-read guarantee) and `tests/members-store-drizzle.test.ts` (the
exact SQL, the keyset predicate, the extra-row `hasMore`, the privilege
audit). None of them proves what PostgreSQL does with the statements: the
owner-run `npm run test:db` remains the live check.

## Response conventions

- Every response carries `X-Request-Id`, a server-generated UUID. Incoming
  `X-Request-Id` headers are ignored. The same id appears in every log line
  for that request and in every error body.
- Errors are always JSON:

  ```json
  { "error": { "code": "NOT_FOUND", "message": "The requested resource was not found.", "requestId": "..." } }
  ```

  `details` (an array of `{ "path", "message" }`) is added only for
  validation-style errors. Codes in use: `NOT_FOUND` (404), `INVALID_JSON`
  (400), `BAD_REQUEST` (400), `PAYLOAD_TOO_LARGE` (413),
  `UNSUPPORTED_MEDIA_TYPE` (415), `CORS_ORIGIN_DENIED` (403),
  `INTERNAL_ERROR` (500). Unexpected failures return the generic 500 with no
  stack trace, file path or exception text; those stay in the server log.
- JSON bodies are limited to 32 KiB and must be sent as
  `application/json`. URL-encoded and multipart bodies are not parsed.
- Precedence for a body-carrying request to an unknown `/api/v1` path: the
  global parser answers first (413 oversized, then 400 malformed), the
  `/api/v1` JSON requirement next (415 wrong content type), and only a
  well-formed request reaches the 404.

## CORS policy

The browser origin in `APP_ORIGIN` is matched exactly. Allowed requests get
`Access-Control-Allow-Origin` echoing that origin, methods `GET, HEAD, POST,
PUT, PATCH, DELETE, OPTIONS`, headers `Content-Type, Accept`, exposed header
`X-Request-Id`, and preflights are answered with 204 (cached 600 s).
Credentials are not allowed yet; that changes with the authentication phase,
together with CSRF protection.

Requests without an `Origin` header (same origin, curl, probes) are served
with no CORS headers. Requests from any other origin, including `null`, get
no CORS headers, so browsers block the response; the API does not treat CORS
as authentication. A preflight from a disallowed origin is answered with a
`403 CORS_ORIGIN_DENIED` JSON error. `Vary: Origin` is always set.

## Security headers

The application pages' own policy (Content Security Policy, frame
ancestors, permissions) is set by Vercel from `frontend/vercel.json`, not
by this API. Helmet defaults apply (`X-Content-Type-Options: nosniff`, `X-Frame-Options:
SAMEORIGIN`, `Referrer-Policy: no-referrer`, HSTS, cross-origin isolation
headers) plus an API-only Content Security Policy of `default-src 'none';
frame-ancestors 'none'`. `X-Powered-By` is disabled. These headers protect
responses from this API only; the React application's host must set its own.
HSTS is only meaningful once TLS terminates in front of the API, which is a
deployment requirement, as is setting `TRUST_PROXY` to the real hop count.

## Logging

Logs are JSON lines from pino on stdout. One line is written per request
when the response finishes, with `requestId`, method, `path`, `matched`,
status code and response time; 4xx responses log at `warn`, 5xx at `error`.

**Paths.** `path` is the matched Express route template (for example
`/api/v1/items/:id`), which comes from trusted route definitions, so
parameter values are never logged. Any request that did not match a route
(404, denied preflight, parser failure before routing) is logged as the
fixed label `[unmatched]`. Raw URLs, path segments, query strings, headers,
request bodies and response bodies are never logged. Credential headers are
additionally redacted if a request object is ever passed to the logger
directly.

**Errors.** Every `{ err }` logged anywhere, including by pino-http, the
error handler, startup and the fatal process handlers, is reduced by the
logger's `err` serializer (`describeError` in `src/lib/errors.ts`) to these
allowlisted fields and nothing else:

| Field | Source |
|---|---|
| `kind` | classification by application logic: `app`, `parser`, `client`, `database`, `unexpected`, `nonError` |
| `code` | `AppError.code`, a body-parser type from a closed list, a PostgreSQL SQLSTATE from a closed list, or a Node system code from a closed list (for example `EADDRINUSE`) |
| `status` | HTTP status decided by the error handler |
| `errorClass` | a built-in class name (`Error`, `TypeError`, ...) or `Error` |
| `causeDepth` | how many chained `cause` values existed (their contents are not logged) |
| `location` | `file:line:column` of the first stack frame inside this backend, only when that file exists on disk |
| `valueType` | `typeof` a thrown non-Error value |

Exception `message`, `name`, arbitrary `code`, `stack` and `cause` contents
are never written, because third-party libraries and future code may embed
credentials, tokens or connection strings in them. Fatal lines add an
`operation` (`startup`, `unhandledRejection`, `uncaughtException`) and
request-scoped lines carry `requestId`, so an incident can be traced to the
request, route, status, error class and code location without the raw text.

**Trade-off.** Without messages, diagnosing an unexpected error relies on
the request id, route template, error class, location and reproduction.
Deliberately authored application log messages and environment validation
messages (variable names and rules, never values) are unaffected. The policy
reduces exposure; it cannot guarantee that every future change keeps secrets
out of logs, so new code must keep logging through `{ err }` and never log
exception text directly.

**Storage.** Picture operations log under `operation` values prefixed
`profile.picture.` with safe classifications only: `result` of a
cleanup, `outcome` of a replacement or removal, `reference` after an
uncertain commit, `cleanup` (which cleanup failed) and, for a storage
failure, `storage: { reason, accepted, status, retryAfterSeconds }` from
the closed vocabulary in `src/storage/types.ts`. **No object key, account
id or picture version is logged** (an object key embeds both the account
UUID and the version); the bucket, the project origin, the credential
and the image bytes are never logged either
(`tests/profile-picture-router.test.ts` asserts all of it). The
reconciliation procedure works from the bucket listing and the table,
not from the log.

## Database layer

| Topic | Implementation |
|---|---|
| Driver and ORM | node-postgres `Pool` created by `src/db/pool.ts` from the validated config; Drizzle (`drizzle-orm/node-postgres`) initialised over the same pool. One pool per process; nothing connects on import or construction. |
| TLS (`src/db/tls.ts`) | The CA file is read once at startup, every PEM block must parse as an X.509 certificate (bundles allowed), and the pool gets `{ ca, rejectUnauthorized: true, servername: host }`. No connection string is ever built, so no `sslmode` parameter can override this. Unencrypted TCP exists only for the local-test identity. Live handshake behaviour is verified by the owner-run integration steps, not offline. |
| Pool defaults | `max` 3 (cloud, Supabase Free quota) or 2 (test); connect timeout 5 s; server `statement_timeout` 5 s and client `query_timeout` 5 s; idle timeout 30 s; `application_name` `upliftra-api`; no retries; no query logging. |
| Readiness probe | One read-only statement over `pg_catalog` (`pg_namespace`, `pg_class`, `pg_attribute`, `has_schema_privilege`, `has_table_privilege`, `has_column_privilege`) that answers every positive requirement of the privilege matrix for the current role: schema `USAGE`, table-level SELECT, INSERT (where the matrix says all columns) and DELETE, and column-level INSERT and UPDATE for exactly the listed columns (table-level UPDATE is never granted and never required); `schema_migrations` is excluded. Every name is a constant of the backend validated as a plain identifier and compiled into the statement, never input; a missing schema, table or column answers NULL instead of raising, so the probe always gets a verdict. A reachable database with any gap is **not ready** (logged as `schema`, `missingTables`, `missingColumns`, `missingPrivileges` at warn once per verdict and at debug while it repeats, since readiness is polled; a result the probe cannot parse also counts as not ready) and the connection, which is healthy, goes back to the pool. Exactly one underlying operation (acquire, query, compare, release) exists at a time. **Limits:** readiness proves that the objects and privileges the API needs exist for its own role at that moment; it is not a schema-integrity check (no columns types, constraints, indexes, checksums or migration history: the runtime role cannot read `schema_migrations`), not a security audit (it does not verify that forbidden privileges are absent, that row security is off, or who owns the tables; that is the migrator-role verification under "Verifying the applied schema"), and not a data check. | Every `/ready` request attaches to it and races it against its own 2 s deadline, so a request that times out returns 503 while the operation finishes on its own and the next request attaches to that same operation rather than acquiring another client. Pool acquisitions therefore never accumulate, results are never cached, and once the operation settles the next request starts a fresh one. The operation itself is bounded by pg's connect timeout, the server `statement_timeout` and the client `query_timeout`; a failed or timed-out query releases the client with an error so the pool destroys it. node-postgres has no cancellation API; whether the server actually stops an abandoned statement depends on `statement_timeout` and is not verified offline. |
| Shutdown | `SHUTDOWN_TIMEOUT_MS` is the single overall deadline. HTTP drain gets the deadline minus a reserve (2 s at most, a quarter of the deadline at most); the pool then gets only what the HTTP phase left, with a hard stop at that remainder, and reports `forced` honestly if it could not drain. Total duration never exceeds the deadline by more than timer scheduling jitter (tested at 150 ms tolerance). Shutdown is deduplicated, and a startup failure after pool creation closes the pool before exit. |
| Diagnostics | Database errors go through the same safe serializer: `kind: "database"` plus a SQLSTATE from a closed allowlist (authentication, privilege, connection, timeout and shutdown codes). `message`, `detail`, `hint`, `where`, `query`, parameters, pool options and credentials are never logged. |
| Versions | Supabase runs PostgreSQL 17; the local test server is PostgreSQL 18. Keep SQL and features within PostgreSQL 17. |
| Schema | Fifteen tables in the private schema `upliftra`, defined by nine plain-SQL migrations under `db/migrations/` (authoritative, owner-executed; 0001 to 0009 applied by the owner through the Supabase SQL Editor and owner-verified) and mirrored by the Drizzle modules under `src/db/schema/` for typing only. No migration tool is installed: `drizzle-kit` was evaluated and set aside because its current release pulls a vulnerable esbuild through `@esbuild-kit`; migrations are hand-written SQL with an external checksum journal (see "Migrations"). |
| Diagnostics (schema) | SQLSTATE 23505, 23503, 23514, 40001 and 40P01 are on the allowlist; `classifyDatabaseError()` adds the constraint name and table only when the name is one the migrations created. |

### Owner-run integration test

`npm run test:db` runs `tests/integration/local-db.integration.test.ts`
against the local test database only. It parses `backend/.env.test` into an
isolated object (the process environment is not a source and must not
contain `PG*` or `DATABASE_*` variables), requires
`UPLIFTRA_DB_INTEGRATION=1` and `NODE_ENV=test` in that file, validates the
local-test identity, then connects and verifies server-reported identity
(`current_database()` = `upliftra_test`, `current_user` and `session_user`
= `upliftra_test_user`, `current_schema()` exactly `upliftra`,
`inet_server_addr()` = `127.0.0.1`, `inet_server_port()` = 5432, schema
`USAGE` granted and `CREATE` not granted) before running `SELECT 1` through
Drizzle and the schema-verifying readiness probe (which now requires all
ten migrations, 0010 included, to be applied to the local test database
with the matrix grants; an incomplete local schema fails this step by design), and finally
closes the pool. It is
read-only and never contacts Supabase. Any failure is reported as the step
name plus safe diagnostic fields; driver messages, connection details and
stacks are never printed.

## Account schema (Phase 7B3-B)

Status: migrations 0001 to 0008 (the nine account tables and the five
profile tables) have been applied by the owner to the cloud project through
the Supabase SQL Editor (owner-confirmed; 0001 to 0007 earlier, 0008 on
14 December 2026, 0009 (`profile_pictures`, Phase 7G.2) afterwards and
owner-verified; see "Migrations", "Applied state"). Applying a migration
is an owner-executed step with its own approval. The SQL under `db/migrations/` is
authoritative; the Drizzle modules under `src/db/schema/` are a typed mirror
that the offline tests compare with the SQL text. Textual agreement is
evidence of consistency, not proof of what PostgreSQL creates: that proof is
the owner-run verification in "Verifying the applied schema".

Everything lives in the private schema `upliftra` (PostgreSQL 17 features
only, no extensions, no triggers, no functions, no row-level security). The
Supabase Data API and RLS are not used: `upliftra` is never exposed through
PostgREST, so the only path to the data is the runtime role over the pooler.
After the first seven migrations had been applied, row security was found
enabled on the nine tables; the owner disabled it again in an owner-executed
correction outside the migrations (owner-confirmed). Migration 0008 therefore
does not assume the default: it refuses to run if any table in the schema has
row security or a policy, states the intended state explicitly for the five
tables it creates, and verifies all fourteen afterwards (see "Migration 0008").
The same thing happened again after 0008 (owner-observed on 14 December
2026, when the migration was applied; the correction was verified by the
owner on 15 December 2026, Pakistan time): once the migration had run, row
security was enabled on the five newly
created profile tables despite the five explicit `DISABLE ROW LEVEL
SECURITY` statements in the file. The owner executed a guarded corrective
transaction affecting only those five tables, outside the migrations, and
then verified the schema: fourteen tables, zero tables with row security
enabled, zero with forced row security, zero policies (owner-confirmed). The
mechanism that re-enables row security has **not** been established; no
document here may claim that it has, and every later migration must keep
asserting the intended state rather than assuming it.

| Table | Purpose | Shape |
|---|---|---|
| `schema_migrations` | Migration history: `version` (PK, four digits), `name`, `checksum` (SHA-256 of the file, supplied by the owner), `applied_at`, `applied_by` (`current_user`). | No runtime privileges at all. |
| `accounts` | One row per member: `id` (uuid v4 via `gen_random_uuid()`), canonical `email` (unique, `COLLATE "C"`), `display_name`, `category` (student, professional, mentor, recruiter), `status` (active, suspended, deactivated) with `status_changed_at`, `email_verified_at` (NOT NULL: ownership of the address is proven before the row exists), `terms_version` / `terms_accepted_at`, `privacy_version` / `privacy_acknowledged_at` (the latest accepted values; `legal_acceptances`, once 0010 is applied, holds the history of accounts that existed at application time and, from step B onwards, of every acceptance the application records), `deletion_requested_at`, `created_at`, `updated_at`. | Sixteen named constraints; partial index on `deletion_requested_at`. |
| `account_passwords` | `password_hash` (PHC string, `^\$[a-z0-9-]{1,32}\$`, at most 512 characters) and `updated_at`, one row per account, cascade on delete. | Separate from `accounts` so the hash is never read by accident. |
| `account_roles` | Requested member roles (mentor, recruiter) with `status` (pending, approved, suspended, revoked), `requested_at`, `decided_at`, `decided_by` (FK to accounts, `SET NULL`). | Runtime may insert only `account_id` and `role`; the status defaults to `pending`. |
| `admin_roles` | Administrative roles (admin, moderator) with `granted_at` and `revoked_at`. Written only by owner-executed migrator SQL. | Runtime role: SELECT only. |
| `sessions` | Opaque session tokens at rest as SHA-256 (`token_hash bytea`, 32 bytes, unique), `remembered`, `created_at`, `last_seen_at`, absolute `expires_at`, `revoked_at` + `revoked_reason`, bounded `user_agent`. | Lifetime ceilings enforced by CHECK: 24 h, or 30 days when remembered; idle expiry (2 h / 7 days) is derived from `last_seen_at` by the application. |
| `account_tokens` | Single-use account-bound tokens, currently password reset only (30 min): hash only, the `email` the token was sent to, `consumed_at`, `superseded_at`. | Partial unique index: at most one token per account and purpose that is neither consumed nor superseded. An expired token still occupies that slot until it is superseded, so issuance supersedes first. CHECKs: `consumed_at >= created_at` and `consumed_at <= expires_at` (a consumed token was consumed before it expired; storage backstop only, see below). |
| `account_events` | Append-only audit trail: identity `id`, `account_id` and `actor_account_id` without foreign keys (so the trail outlives deletion for the retention window), `event_type` from a closed list, nullable `ip inet`, `occurred_at`. Pre-account registration events carry a NULL `account_id`. | Runtime role: INSERT only, and no privilege on the identity sequence. Never stores passwords, tokens, hashes, cookies, request bodies or email addresses. |
| `registration_intents` | Email-first registration: one row per canonical `email` (unique, `COLLATE "C"`) with the SHA-256 of the current registration token (`token_hash`, unique), `created_at`, `issued_at`, `expires_at` (at most 2 h after issue), `issue_count` (1 to 5). No foreign key: no account exists yet. | Runtime role: SELECT, INSERT, DELETE, UPDATE of `token_hash`, `issued_at`, `expires_at`, `issue_count`. Completion deletes the row in the transaction that creates the account. |
| `profiles` (0008) | Profile head, one row per account (`account_id` PK and FK, cascade): `headline` (1-120), `about` (1-2000, line feeds allowed), `location` (1-120), `visibility` (`private` default, `members`), `created_at`, `updated_at`. Created lazily by the first write; display name stays in `accounts`. | Runtime role: SELECT, INSERT, UPDATE of `headline`, `about`, `location`, `visibility`, `updated_at`; never DELETE (the row lives and dies with the account). |
| `profile_education` (0008) | At most 20 per account: `position` (0-19, unique per account), `institution`, `qualification` (1-160), `field_of_study`, `start_year` (1900-2100), `end_year` (not before start), `is_current` (then no end year), `description` (1-1000). | Runtime role: SELECT, INSERT, DELETE, UPDATE of every editable column, `position` and `updated_at`; never `id`, `account_id`, `created_at`. |
| `profile_experience` (0008) | At most 30 per account: `position` (0-29), `organization`, `title` (1-160), `location`, `start_year` and `start_month`, `end_year` and `end_month` (both or neither, not before the start), `is_current`, `description` (1-2000). | Same pattern as education. |
| `profile_skills` (0008) | At most 50 per account: PK `(account_id, skill_key)` with `skill_key` `COLLATE "C"` (the canonical key the application derives), `skill` (display label, 1-60), `level` (beginner, intermediate, advanced, expert, optional), `position` (0-49). | Runtime role: SELECT, INSERT, DELETE; no UPDATE at all (the list is replaced as a whole). |
| `profile_achievements` (0008) | At most 30 per account: `position` (0-29), `kind` (qualification, certification, award, publication, other), `title` (1-160), `issuer`, `issued_year` and optional `issued_month`, `description` (1-1000). No credential URL (deferred). | Same pattern as education. |
| `profile_pictures` (0009) | Picture metadata, one row per account (`account_id` PK and FK, cascade): `version` (`^[0-9a-f]{32}$`), `object_key` (unique; CHECK `= account_id::text || '/' || version || '.jpg'`), `content_type` (CHECK `= 'image/jpeg'`), `byte_size` (1 to 524288), `width` and `height` (CHECK `= 256`), `created_at`, `updated_at` (`>= created_at`). The bytes live in private object storage, never here. | Runtime role: SELECT, INSERT, DELETE, UPDATE of `version`, `object_key`, `byte_size`, `width`, `height`, `updated_at`; never `content_type`, `account_id`, `created_at`. |
| `legal_acceptances` (0010) | Append-only acceptance history, one row per `(account_id, document, version, origin)` (composite PK; `account_id` FK, cascade; partial unique index `legal_acceptances_explicit_key` on `(account_id, document, version) WHERE origin <> 'legacy'`, so legacy evidence and an explicit acceptance of the same version coexist while registration and re-acceptance can never duplicate an explicit record): `document` (terms, privacy, adult_eligibility), `version` (same identifier shape as the `accounts` columns), `origin` (registration, reacceptance, legacy), `accepted_at` and `recorded_at` (`now()` defaults; the runtime role may insert neither). CHECKs: `recorded_at >= accepted_at`; a `legacy` row is terms or privacy only and strictly retrospective (`accepted_at < recorded_at`). No IP address, user agent, date of birth or free-form metadata. | Runtime: SELECT and column-level INSERT (`account_id`, `document`, `version`, `origin`) only; never UPDATE or DELETE. |

Vocabularies, limits, lifetimes, the privilege matrix and every constraint
name are declared once in `src/db/constants.ts` and checked against the SQL.

### Profile schema (Phase 7G step B, migration 0008; applied 14 December 2026)

The five profile tables belong to the same private schema and derive
ownership exclusively from `accounts.id` (foreign key, `ON DELETE CASCADE`,
so the owner-executed account purge removes every profile record in the same
statement). No second identity, no duplicated account data: the display name
stays in `accounts`. Every text column is trimmed, bounded with `char_length`
and free of control characters by CHECK (`about` and the descriptions may
contain line feeds). Dates are `smallint` years and months, because the
migration lint allows no `date` column; "not in the future" is an application
rule, since `now()` cannot appear in a CHECK.

**Record ceilings are database facts.** Each child table has a `position`
column bounded by CHECK to `0..limit-1` (20, 30, 50, 30) and a unique index
on `(account_id, position)`, so a row beyond the ceiling is unrepresentable
however concurrent requests interleave: two writers for the same slot
collide on the unique index (SQLSTATE 23505, classified through
`KNOWN_CONSTRAINTS`), never on a count one of them read before the other
committed. The index also serves foreign-key maintenance (it leads with
`account_id`).

**Skills.** `skill_key` is the canonical key and `skill` the display label.
The database deliberately does not tie the two with `lower()`: PostgreSQL's
`lower()` and JavaScript's case mapping are not identical across collations,
so the derivation lives in one place, in application code, and SQL keeps the
structural rules only (trimmed, 1 to 60 characters, no control characters,
no double space, byte-wise uniqueness per account through `COLLATE "C"`).

**Application requirements, implemented in Step C** (see "Profiles" for
the endpoints and the offline tests that cover each rule).

* *Deterministic Unicode normalisation of the skill key in application
  code:* NFKC, trim, collapse internal whitespace to one space, then a
  locale-independent lower-case mapping, producing the same key for the
  same input on every run; the label keeps the person's casing.
* *Database uniqueness on the canonical key:* the primary key
  `(account_id, skill_key)`; a duplicate within one submission is a
  validation error (400) before any write, never a constraint violation.
* *Strict Unicode validation* of every text field: reject control
  characters, lone surrogates and non-characters, enforce the limits on
  the normalised value, and store `NULL` rather than an empty string.
* *Collision-safe ordered renumbering under the account lock:* every
  profile write is one transaction that first locks the account row
  (`SELECT ... FOR NO KEY UPDATE`, re-checking `status = 'active'`); the
  profile tables follow `account_tokens` in the lock order and lock
  nothing else. Because the `(account_id, position)` index is immediate, a
  bulk `position = position - 1` can collide with a row not yet moved
  depending on update order. After a delete, renumbering therefore moves
  one row at a time in ascending position order, each move targeting the
  slot the previous one just freed. Temporary positions outside `0..N-1`
  are impossible (the CHECK forbids them), so an arbitrary reorder, if
  offered, must first free a slot by deleting and re-inserting the
  affected rows with their existing identifiers inside the same
  transaction. Inserts take `max(position) + 1` under the lock and answer
  `409` at the ceiling before the constraint would fire.
* *Atomic whole-list skill replacement:* delete every skill row of the
  account and insert the submitted list with positions `0..n-1` in the
  same transaction; a failure leaves the previous list intact.
* *Session-derived ownership:* the account comes from the authenticated
  session only; no request may name another account, and every statement
  carries `account_id = <session account>`.
* *Lazy initialisation:* no `profiles` row exists until the first write
  (`INSERT ... ON CONFLICT (account_id) DO UPDATE`); a read without a row
  returns the empty profile with `visibility: "private"` and empty lists,
  and completion is computed from what exists, never stored. Registration
  is unchanged and inserts nothing here; existing accounts need no backfill.
* *Private by default, no disclosure:* `visibility` defaults to `private`
  and, in Phase 7G, no read path returns a profile to anyone but its owner
  whatever the stored value.

Credential URLs and profile-edit audit events remain deferred; profile
images arrived with Phase 7G.2 (migration 0009, "Profile pictures"). The
authentication audit trail (`account_events`) is unchanged by Step C and
by 7G.2, which record no event.

### Lifecycle, consent, deletion and data minimisation

* `status` is the account lifecycle (active, suspended, deactivated).
  There is no unverified state: `email_verified_at` is NOT NULL and never
  later than `created_at`, because registration is email-first (see
  "Email-first registration"). A status change cascades nothing by
  itself: the application must revoke sessions and supersede tokens in the
  same transaction (see "Future requirements").
* `terms_version` / `terms_accepted_at` and `privacy_version` /
  `privacy_acknowledged_at` record the latest accepted documents (at
  registration today; after re-acceptance once that flow exists). No
  version strings are invented here; the application supplies them.
  Migration 0010 (applied and owner-verified 17 December 2026) adds the
  append-only history `legal_acceptances` and grants the runtime role
  column-level `UPDATE` on exactly these four columns for the
  re-acceptance transaction (Phase 8A.2 step B, see "Legal acceptance");
  the historical privacy acknowledgment is a record that the policy was
  acknowledged, not blanket consent to processing. Step B distinguishes
  explicit acceptance (`registration`, `reacceptance`) from `legacy`
  evidence, which never satisfies a current explicit acceptance
  requirement, keeps these four columns equal to the member's latest
  explicit acceptance of terms and privacy, and handles retries without
  rewriting acceptance history (the partial unique index rejects a
  duplicate explicit record; the insert skips it and the earlier row's
  timestamps stand). The adult eligibility declaration lives only in the
  history. There are no optional consent fields.
* Deletion is a hard delete at the approved purge time, not a tombstone:
  `deletion_requested_at` is set while the account is deactivated or
  suspended (CHECK), the grace period is provisional, and the purge
  `DELETE FROM upliftra.accounts` is owner-executed only (the runtime role
  has no DELETE on `accounts`). The cascade removes passwords, account
  roles, admin roles, sessions and tokens; `account_roles.decided_by` is
  set to NULL; `account_events` keeps its identifiers (pseudonymous, but
  linkable while other records exist) for the retention window. The purge
  must lock the account row (`FOR NO KEY UPDATE`), re-check eligibility
  under the lock, delete, and record `account_deleted` only when exactly
  one row was deleted, all in one transaction.
* Minimal metadata: `sessions.user_agent` (at most 200 characters, for the
  member's own session list) and `account_events.ip` (abuse investigation).
  Retention for both is provisional pending the retention decision; nothing
  else about the client is stored.
* Deferred indexes (documented in `DEFERRED_INDEXES`, deliberately absent):
  `account_tokens (expires_at)` and `registration_intents (expires_at)` for
  purge jobs, `account_events (occurred_at)` for retention pruning, and a
  partial index on pending `account_roles` for a review queue. Each is
  added by a new migration when its feature is approved.

### Canonical email

The database stores the canonical form only and refuses anything else:

* ASCII printable characters only (`^[\x21-\x7e]+$`), fully lower-cased
  (`email = lower(email)`), no whitespace, 6 to 254 characters, shape
  `local@domain.tld` (`^[^@]+@[^@]+\.[^@]+$`). The same four constraints
  apply to `account_tokens.email` and `registration_intents.email`.
* `COLLATE "C"` on all three columns makes comparison, uniqueness and `lower()`
  byte-wise and locale-independent. With the ASCII constraint in place,
  PostgreSQL's `lower()` and JavaScript's `toLowerCase()` agree on every
  stored value; the Turkish-I style divergence cannot occur because the
  input is rejected first. Drizzle has no column-collation API, so the
  collation exists in SQL only (noted in the mirror).
* No dot or plus folding (Gmail-style aliases are distinct addresses).
  Internationalised addresses (non-ASCII local parts or IDN domains) are
  rejected at this stage; accepting them later needs an explicit
  normalisation design and a new migration.
* Structural validation beyond the shape check (zod) and any email-change
  flow belong to later phases.

### Administrative roles: protection and residual risk

`admin_roles` rows can only be written by the migrator through owner-run
SQL; the runtime role has SELECT only, and on `account_roles` it can insert
only `account_id` and `role` (status is forced to `pending` by the default,
and it has no UPDATE or DELETE). A compromised runtime credential therefore
cannot grant itself an admin or moderator role, nor approve a mentor or
recruiter request.

This is not complete protection. The same credential can still insert and
update password hashes, create sessions and change `status`, so it could
take over an *existing* admin account by replacing that account's hash or
inserting a session for it. Admin authentication hardening (at minimum a
second factor and session binding for admin roles) must land before any
admin endpoint exists. No admin bootstrap SQL exists in the repository.

### Runtime privilege matrix

Granted by the migrations to the role passed as `-v runtime_role`, and
asserted positively and negatively in each file's post-condition block and
in `npm run test:db:schema`:

| Table | SELECT | INSERT | UPDATE (columns) | DELETE |
|---|---|---|---|---|
| `schema_migrations` | no | no | no | no |
| `accounts` | yes | yes | `display_name`, `status`, `status_changed_at`, `deletion_requested_at`, `updated_at`; from 0010: `terms_version`, `terms_accepted_at`, `privacy_version`, `privacy_acknowledged_at` | no |
| `account_passwords` | yes | yes | `password_hash`, `updated_at` | no |
| `account_roles` | yes | `account_id`, `role` only | no | no |
| `admin_roles` | yes | no | no | no |
| `sessions` | yes | yes | `last_seen_at`, `revoked_at`, `revoked_reason` | yes |
| `account_tokens` | yes | yes | `consumed_at`, `superseded_at` | yes |
| `account_events` | no | yes | no | no |
| `registration_intents` | yes | yes | `token_hash`, `issued_at`, `expires_at`, `issue_count` | yes |
| `profiles` (0008) | yes | yes | `headline`, `about`, `location`, `visibility`, `updated_at` | no |
| `profile_education` (0008) | yes | yes | `position`, `institution`, `qualification`, `field_of_study`, `start_year`, `end_year`, `is_current`, `description`, `updated_at` | yes |
| `profile_experience` (0008) | yes | yes | `position`, `organization`, `title`, `location`, `start_year`, `start_month`, `end_year`, `end_month`, `is_current`, `description`, `updated_at` | yes |
| `profile_skills` (0008) | yes | yes | no | yes |
| `profile_achievements` (0008) | yes | yes | `position`, `kind`, `title`, `issuer`, `issued_year`, `issued_month`, `description`, `updated_at` | yes |
| `profile_pictures` (0009) | yes | yes | `version`, `object_key`, `byte_size`, `width`, `height`, `updated_at` | yes |
| `legal_acceptances` (0010) | yes | `account_id`, `document`, `version`, `origin` only | no | no |

No runtime path may change an address (`email`) or its verification
(`email_verified_at`); an email-change flow needs its own design and
migration. On the profile tables no runtime path may change `id`,
`account_id` or `created_at`, and the `profiles` row is never deleted by
the runtime role. The 0008 and 0009 rows describe grants that took effect
when those migrations were applied; the `legal_acceptances` row and the
four legal columns of `accounts` take effect only when 0010 is applied.
`legal_acceptances` is append-only for the runtime role: its timestamps are
never insertable (so they are always the server's clock, and a `legacy` row,
which must be retrospective, cannot be produced by the runtime role), and
table-level `UPDATE` and `DELETE` on `accounts` remain ungranted.

Never granted: TRUNCATE, TRIGGER, REFERENCES, any schema privilege beyond
USAGE, any sequence privilege. The identity column on `account_events` is
expected to work without one, because an identity default is evaluated as
a `NextValueExpr`, which PostgreSQL documents as not requiring a privilege
on the sequence. That expectation is not yet verified: the runtime INSERT
test is owner-executed in Phase 7B3-C under its own approval, and if it
fails the fix is a reviewed migration, never a silent grant.

SQL privileges cannot restrict rows to business conditions: which rows may
be read, updated or deleted, by whom and when, remains application
authorization. The matrix limits the blast radius of a compromised
credential; it does not make the application safe.

### Email-first registration

Ownership of the address is proven before any account, password, role
request or legal record exists. The approved flow (8 December 2026) is
implemented in Phase 7C under `/api/v1/auth` (the paths below are the
design names; the mounted ones are in "Authentication" above):

1. `POST /api/auth/register/start` with an email. The handler canonicalises
   the address, and either records `registration_duplicate` for an
   existing account (no e-mail of any kind is sent) or creates or refreshes
   the single `registration_intents` row for the address (32 random bytes,
   SHA-256 stored) and sends the link after commit. The response is always
   the same `202`.
2. The link is `https://<app>/register/complete#t=<token>`: the token is in
   the URL fragment, so a GET by the user, a mail scanner or a link preview
   carries no token to any server and consumes nothing. The page makes no
   API call on load.
3. `POST /api/auth/register/complete` with the token, password, display
   name, category and acceptance of the legal versions in force. The token
   is looked up by hash without a lock, the password is hashed outside any
   transaction, then one transaction runs: `DELETE FROM registration_intents
   WHERE token_hash = $1 AND expires_at > now() RETURNING email` (zero rows
   aborts), `INSERT INTO accounts` with `email_verified_at = now()`,
   `INSERT INTO account_passwords`, `INSERT INTO account_roles` for a
   mentor or recruiter category (status defaults to `pending`), and the
   `registered` / `role_requested` events. No session is created; the
   member logs in afterwards.

Token policy (`REGISTRATION_INTENT_POLICY`): candidate lifetime 60 minutes
under a 2-hour CHECK ceiling; a resend after a 60-second cooldown replaces
`token_hash`, `issued_at` and `expires_at` in place and increments
`issue_count` (at most 5), so every earlier link is dead the moment the
resend commits; an expired row is deleted and re-inserted on the next
start; abandoned rows are purged 24 hours after expiry by an owner-approved
job. Rate limiting per IP and per address is in-memory in phase 1, with
the database cooldown and budget as the backstop.

**Resend budget and issuance window (final design, 8 December 2026).**
The budget is the row: it begins at the row's `created_at` and is counted
by `issue_count`, so the bounded window is the life of one row, at most
the 2-hour ceiling plus the 24-hour purge delay. It resets only when the
row ceases to exist: on completion (the completing transaction deletes
it), on a start that finds the row expired (`DELETE` then `INSERT`, which
starts a new budget of five), or on purge. A row with `issue_count = 5`
accepts no further resend while it is unexpired: the handler answers the
same `202`, sends nothing, and records `registration_rejected`; the fifth
link stays valid for its full lifetime and nobody, authenticated or not,
can invalidate it, because every write to the row is a resend and resends
are exhausted. Legitimate registration therefore always remains possible:
before exhaustion the newest link works, at exhaustion the last link
works, and after expiry a new start opens a new budget. Continuous
invalidation by repeated unauthenticated starts is bounded in two ways:
every resend e-mail goes to the mailbox owner, so the person who can
complete the registration always holds the newest valid link, and the
budget caps the number of invalidations at four per row. The cooldown
alone would not eliminate this nuisance; the budget does, at the cost of
at most five e-mails per address per window and a retry or two for the
real person. Honest limitation: the row stores only the SHA-256 of the
current token, so an identical raw token can never be re-sent; a resend
is always a new token, by design, and "re-send the same link" would need
protected delivery state the schema deliberately does not hold. No schema
change is required for this design.

Concurrency: `registration_intents_email_key` serialises concurrent starts
(the loser's 23505 is classified and answered with the same `202`, and it
sends no e-mail); the conditional `UPDATE` or `DELETE` takes the row lock,
so a concurrent resend, a replayed completion or a second completion of the
same token re-evaluates against the newest row version and matches zero
rows; `accounts_email_key` remains the final backstop, and a violation
there rolls back the whole completion so the proof is not consumed.
Registration never locks an existing account row. The global lock order is
therefore `registration_intents`, then `accounts`, then
`account_passwords`, `sessions`, `account_tokens`.

Frontend handling (later phase, design recorded here): read
`location.hash` once, keep the token in component memory, strip it with
`history.replaceState`, never put it in storage, cookies or a query string,
send it only in the JSON body of the completion request, serve the page
with a `no-referrer` policy and no third-party scripts. The API rejects
tokens in query strings and never logs request bodies, tokens or
passwords.

Residual risks: a compromised mailbox (outside any e-mail-based design),
nuisance registration e-mails to a victim (at most five per address per
row lifetime, further bounded by the cooldown and per-IP limits; the
e-mail names no requester data), a real registrant having to retry when a
stranger triggered a resend between the e-mail and the completion, and the
restart of the in-memory limiter (database bounds still apply).

### Future requirements recorded for the next phases (documentation only)

**Concurrency and lock ordering.** Every write that changes an account's
security state must serialise per account in one transaction: session
creation, password change and reset, suspension and reinstatement,
deactivation and reactivation, token issuance and consumption, deletion.
Lock order is always `accounts` row (`SELECT ... FOR NO KEY UPDATE`), then
`account_passwords`, then `sessions`, then `account_tokens`, then (Step C)
the profile tables; never token-first or session-first
(`registration_intents`, touched only by registration, precedes `accounts`). Status and credentials are re-checked after
the lock: a login verifies the password outside the transaction (the hash
is slow), then takes the account lock, re-reads the hash and `status`,
compares, and only then inserts the session; a reset or password change
takes the same lock, replaces the hash and revokes sessions under it, so a
session created with a superseded credential cannot survive; a suspension
revokes sessions under the lock, so a session created during suspension
cannot become valid at reinstatement. Tokens are consumed by one
`UPDATE ... SET consumed_at = now() WHERE id = $1 AND consumed_at IS NULL
AND superseded_at IS NULL AND expires_at > now()` and issuance supersedes
the live token under the account lock before inserting. `now()` is the
transaction start time, not the wall clock at the statement, so the
consuming transaction must be short (a `statement_timeout` of a few
seconds) and must open after the token has been looked up, never hold a
transaction across the hash computation; the `expires_at > now()`
predicate in that conditional `UPDATE` is what establishes validity. The
`account_tokens_consumed_before_expiry_check` CHECK is a storage backstop
that makes a consumed-after-expiry row unrepresentable; it is not the
validity check and must never replace the predicate. `superseded_at` is
deliberately not bounded by `expires_at`: issuance supersedes expired
tokens too. No lock is held
across email delivery, hashing or any other slow external operation.
Serialization failures (`40001`) and deadlocks (`40P01`) are retryable at
the transaction level and are classified as such by `src/lib/errors.ts`.

**Error classification.** `classifyDatabaseError()` maps SQLSTATE 23505,
23503, 23514, 40001 and 40P01 to a category and, only when the constraint
name is one created by the migrations (`KNOWN_CONSTRAINTS`), to that
constraint and its table. A unique violation on `accounts_email_key` is
not the same as one on `sessions_token_hash_key` or the token slot index,
and no violation is ever mapped to a public "email taken" response: public
responses stay generic, and constraint names, SQL and driver messages
never leave the server.

## Migrations

Ten plain-SQL files under `db/migrations/` plus `journal.json`:

| File | Creates | Runtime grants |
|---|---|---|
| `0001_schema_migrations.sql` | `schema_migrations` | none |
| `0002_accounts.sql` | `accounts`, `account_passwords`, `idx_accounts_deletion_due` | see matrix |
| `0003_roles.sql` | `account_roles`, `admin_roles`, `idx_account_roles_decided_by` | see matrix |
| `0004_sessions.sql` | `sessions`, `idx_sessions_account_id`, `idx_sessions_expires_at` | see matrix |
| `0005_account_tokens.sql` | `account_tokens`, `idx_account_tokens_account_id`, `account_tokens_one_live_per_purpose` | see matrix |
| `0006_account_events.sql` | `account_events`, `idx_account_events_account_time` | INSERT only |
| `0007_registration_intents.sql` | `registration_intents` (unique `email`, unique `token_hash`) | see matrix |
| `0008_profiles.sql` | `profiles`, `profile_education`, `profile_experience`, `profile_skills`, `profile_achievements`, the four unique `*_position_key` indexes | see matrix |
| `0009_profile_pictures.sql` | `profile_pictures`, the unique `profile_pictures_object_key_key` index (authored 15 December 2026) | see matrix |
| `0010_legal_acceptances.sql` | `legal_acceptances` (composite primary key), the partial unique `legal_acceptances_explicit_key` index, the `legacy` evidence rows copied from `accounts`; also column-level `UPDATE` on the four legal columns of `accounts` (authored, applied by the owner and verified 17 December 2026) | see matrix |

Applied state (owner-confirmed): all ten migrations, 0001 to 0010, are
applied to the cloud project, which now holds sixteen tables, thirty-four
indexes, one sequence and ten migration history entries; 0009 and 0010
were each applied by the owner through the Supabase SQL Editor and
verified (the details are recorded outside this repository). The 0010
verification of 17 December 2026 confirmed the canonical checksum
(`935185e4070e721838e78f40336c761fd8ad7d98ecc419f9a4b281316604893f`), two
existing accounts with their four unchanged legacy acceptance rows, zero
explicit acceptance rows, zero adult eligibility rows and zero legacy
evidence mismatches; the owner-executed row-security correction left zero
RLS-enabled tables, zero forced-RLS tables and zero policies in the private
schema, and the existing ownership and runtime grants were verified. A
backend built from this revision must not be started against a database
without 0009 and 0010: the auth and profile reads query `profile_pictures`
and `legal_acceptances` on every call, the readiness probe requires both
tables with their grants and the four legal `UPDATE` columns on
`accounts`, and `/ready` reports 503 until they exist (see "Profile
pictures", "Legal acceptance", "Owner setup for live use"); readiness was
not weakened for either. The owner applied 0008 manually through the Supabase SQL Editor on
14 December 2026 (recorded in the Supabase migration history at
15:23:36.535508 UTC) and verified afterwards, with the final row-security
correction verification received on 15 December 2026 (Pakistan time):
fourteen tables, eight history entries,
the canonical digest of the file
(`1fa821b5bb4cafeb87015a08e4cf13f812b41e763ee14f48f82c73115bb92fdd`), every
table owned by `upliftra_migrator`, and the runtime grants on the five
profile tables matching the matrix. Row security was then found enabled on
the five new tables despite the explicit disabling statements in the file;
the owner ran a guarded corrective transaction on those five tables only,
and a final owner-run check confirmed zero tables with row security, zero
with forced row security and zero policies (see "Account schema"). The
mechanism is not established. Migrations 0001 to 0008 and their journal
digests are now immutable; any further change is a new migration.

**Migration 0009** (`profile_pictures`, journal digest
`5f2ade0fc598fca4e10db1e42fe5add4ff20a34cfe17117209290231b06eddff`,
1513 lines, LF) follows the 0008 pattern exactly: the shared preamble and
the byte-identical `$precheck$` block; a `$history$` block that requires
all eight earlier versions with their recorded checksums, refuses a
history row for 0009 and refuses to run if `upliftra.profile_pictures`
already exists; a `$schemaguard$` block that re-verifies the 0008
end state before touching anything (fourteen tables and thirty indexes
by name, zero tables with row security, zero policies, no procedures,
triggers or rules, no API-role grants, no sequence privileges, and the
full fourteen-table privilege matrix); the one `CREATE TABLE`, the one
`CREATE UNIQUE INDEX`, an explicit `DISABLE ROW LEVEL SECURITY` on the new
table only, the two `GRANT` statements (table `SELECT, INSERT, DELETE` and
column-level `UPDATE`); a `$postcheck$` block that verifies fifteen tables
and thirty-two indexes, the new table's privilege matrix column by column,
the validity of the unique index and the unchanged 0008 matrix; and the
history `INSERT` for `'0009'`. It executes no `DROP`, generates no
rollback (the DOWN section is a reviewed comment, as before) and alters no
applied migration. `tests/db-migrations.test.ts` checks all of this
offline, including that 0009's guard reads exactly 0008's declared end
state and that its matrix lines are 0008's, byte for byte.

**Migration 0010** (`legal_acceptances`, journal digest
`935185e4070e721838e78f40336c761fd8ad7d98ecc419f9a4b281316604893f`,
1637 lines, LF; authored 17 December 2026, Phase 8A.2 step A; applied by
the owner through the Supabase SQL Editor and verified on 17 December
2026, after which it and its digest are immutable like 0001 to 0009)
follows the 0009 pattern: the shared
preamble and the byte-identical `$precheck$` block; a `$history$` block
that requires all nine earlier versions with their recorded checksums,
refuses a history row for 0010 and refuses to run if
`upliftra.legal_acceptances` already exists; a `$schemaguard$` block that
re-verifies the 0009 end state before touching anything (fifteen tables
and thirty-two indexes by name, one sequence, zero tables with row
security, zero policies, no procedures, triggers or rules, no API-role
grants, no sequence privileges, and the full fifteen-table privilege matrix,
byte for byte as 0009 left it); the one `CREATE TABLE` (composite primary
key `(account_id, document, version, origin)`, FK to `accounts` with
cascade, six named CHECKs); the one `CREATE UNIQUE INDEX` (partial:
`(account_id, document, version) WHERE origin <> 'legacy'`); an explicit
`DISABLE ROW LEVEL SECURITY`
on the new table only; the legacy-evidence `INSERT ... SELECT` that copies
each account's `terms_version` / `terms_accepted_at` and `privacy_version`
/ `privacy_acknowledged_at` into one `legacy` row per document, verbatim
(no version converted, no timestamp re-dated, no adult-eligibility row
invented, nothing on `accounts` changed); the three `GRANT` statements
(`SELECT` and column-level `INSERT` on the history, column-level `UPDATE`
on the four legal columns of `accounts`); a `$postcheck$` block that
verifies sixteen tables and thirty-four indexes, the new table's
privilege matrix column by column, the 0009 matrix with exactly the four
`accounts` lines flipped to "is missing", the unique object-key index still
valid, the new partial unique index valid and partial, and the legacy
evidence itself (every row is `legacy`, none is
`adult_eligibility`, exactly two rows per account, and each row's version
and timestamp equal the account's); and the history `INSERT` for
`'0010'`. It executes no `DROP`, generates no rollback (the DOWN section is
a reviewed comment that also names the `REVOKE` of the four columns) and
alters no applied migration.

Design: one row per account, document and version, rather than one batch
row per acceptance event. Atomic acceptance is the application's
transaction (the three rows and the `accounts` update commit or roll back
together), so a batch row buys nothing there; separate rows make a retried
registration or re-acceptance idempotent per document (the partial unique
index rejects a second explicit record of the same version while allowing
every later version, and the primary key, which includes the origin, lets a
`legacy` row and an explicit acceptance of the same version coexist so that
legacy evidence never satisfies an explicit requirement), keep
the adult-eligibility declaration a distinct, versioned fact that is never
implied by a terms row, and let a single document be re-accepted without
re-recording the others. `accepted_at` and `recorded_at` are both server
clocks that the runtime role cannot set; for rows it writes they are equal,
which is what makes a `legacy` row (strictly retrospective by CHECK)
impossible to forge through the API. `tests/db-migrations.test.ts`,
`tests/db-schema.test.ts` and `tests/db-pool.test.ts` check all of this
offline, including that 0010's guard reads exactly 0009's declared end
state, that the legacy statement is byte for byte the approved one, and
that the readiness probe requires the new table and grants.

**Deployment sequence for 0010** (owner decision of 17 December 2026).
Registration and the backend services stay stopped from the moment 0010 is
executed (done, 17 December 2026) until step B has been deployed and
verified, so that no account is registered without history rows in
between. No catch-up migration is introduced unless missing acceptance
records are actually identified after step B is verified. All legacy
evidence is preserved as written by 0010; nothing rewrites it. Step B
(implemented, see "Legal acceptance") distinguishes explicit acceptance
from legacy evidence and handles retries without rewriting acceptance
history.

The email-first correction and the final SQL security review (both
8 December 2026) were integrated into the then-unapplied sequence rather than
added as corrective migrations. The security review changed the shared
preamble and precondition block, so all seven digests changed, 0001
included; the digests of every earlier review package are superseded and
must not be used. That was permissible only because no environment had
applied any file (owner-confirmed); from the first application onwards
every file is immutable.

Every file has the same shape: a comment header; a preamble (the two
in-file psql settings `\set ON_ERROR_STOP on` and `\set ON_ERROR_ROLLBACK
off`, then `SET LOCAL search_path = pg_catalog`, `lock_timeout = '15s'`,
`statement_timeout = '120s'`, the two psql variables stored as
transaction-local settings, and a `DO $txguard$` block that raises if the
checksum setting is absent, which is the case exactly when `SET LOCAL` ran
outside a transaction block); its own version and name; a `DO $precheck$`
block that is byte-identical in all ten files; a `DO $history$` block; the
DDL (every object schema-qualified); the `GRANT` statements; a
`DO $postcheck$` block; and finally the single
`INSERT INTO upliftra.schema_migrations (...) VALUES ('000N', '<name>', :'checksum')`.
A commented DOWN section documents the reverse for owner review and is
never executed automatically.

**Preconditions (every file, before any DDL).** The transaction-scoped
advisory lock `714300001` is taken with `pg_try_advisory_xact_lock` and the
file aborts instead of waiting if another session holds it. The triple
(`current_database()`, `current_user`, `runtime_role`) must be exactly one
of `('upliftra_test', 'upliftra_test_migrator', 'upliftra_test_user')` or
`('postgres', 'upliftra_migrator', 'upliftra_app')`; `session_user` must
equal `current_user` (no `SET ROLE`); both roles must exist and be `LOGIN
NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`; the
membership rules below must hold; schema `upliftra` must
exist, be owned by the migrator exactly (an ownership mismatch raises and
stops; it is never corrected automatically), grant the migrator CREATE and
USAGE, grant the runtime role USAGE but not CREATE, and have no other
grantee (PUBLIC included); `pg_default_acl` must contain no row for the
migrator in any schema and no row for schema `upliftra` for any role; the
checksum variable must match `^[0-9a-f]{64}$`; and `search_path` must be
exactly `pg_catalog`.

**Role membership (every file, both directions).** Memberships held *by*
the migrator or the runtime role are forbidden outright: `pg_auth_members`
must contain no row with either role as `member`. Every membership chain
starts with a direct grant, so an empty direct set excludes every indirect
path as well, whatever the `INHERIT` or `SET` option of the grant
(PostgreSQL 16 and 17 record these per grant; a `NOINHERIT` membership
still allows `SET ROLE`, and a `SET FALSE` membership still inherits, so
neither option is a safe exception). As a second, server-resolved opinion
the precondition also calls `pg_has_role(role, target, 'MEMBER')`, whose
`MEMBER` mode follows every direct and indirect chain regardless of those
options, against every superuser, every role holding `CREATEROLE`,
`CREATEDB`, `REPLICATION` or `BYPASSRLS`, every predefined `pg_*` role,
and the other approved role. Memberships *in* the approved roles (the
opposite direction) are bounded rather than forbidden: a role that could
`SET ROLE` to, or inherit from, the migrator or the runtime role must be a
`SUPERUSER` or `CREATEROLE` administrator. This is what makes the
creating administrator legitimate: since PostgreSQL 16 the `CREATEROLE`
role that creates another role automatically becomes its member `WITH
ADMIN OPTION`, which is administration, not escalation. Any other member
is refused. The precondition only inspects memberships; it never grants,
revokes, sets or creates a role, and a refusal is resolved by the owner
outside the migration. Supabase assumption requiring owner verification:
the roles created there by `postgres` (a `CREATEROLE` non-superuser on
Supabase) are expected to hold no membership of their own, and `postgres`
is expected to be the only member of each; the owner confirms this with the
migrator-role membership queries below before the first cloud migration.

**History (every file).** 0001 refuses to run if `schema_migrations` already
exists or if the schema already contains any relation. Each later file
embeds the complete expected prior history as `(version, name, sha256)`
rows copied from `journal.json`, and refuses to run unless every one of
those rows is present with that exact checksum and no other row exists.
A file therefore cannot be applied out of order, twice, or on top of a
modified predecessor. The history insert is the last statement, so it is
in the same transaction as the DDL and the grants: a failure anywhere
leaves no history row.

**Checksums and immutability.** `journal.json` records, for each file,
`version`, `name`, `file` and the SHA-256 of the file's exact bytes
(UTF-8 without BOM, LF line endings, exactly one final newline). A file
never contains its own hash; the owner passes it in from outside with
`-v checksum=...`, the file validates the format, and the value is written
into the history. `.gitattributes` at the repository root forces LF for
`backend/db/migrations/**` so the bytes survive checkout on Windows
(`core.autocrlf=true`). Before running a file, compute its digest and
compare it with the journal:

```powershell
Get-FileHash -Algorithm SHA256 backend\db\migrations\0001_schema_migrations.sql
```

Once a migration has been applied anywhere it is immutable: a correction
is a new migration with the next version. The checksum proves that the
bytes applied are the bytes reviewed; it says nothing about whether those
bytes are safe, which is what the review is for. The offline tests detect
modified bytes, missing files, missing journal entries, duplicate versions,
wrong ordering, malformed checksums, CRLF, BOM, non-ASCII bytes and a
missing or doubled final newline.

**Transactions.** The files contain no `BEGIN`, `COMMIT`, `ROLLBACK`,
`SAVEPOINT`, `START TRANSACTION`, `END` or `RELEASE`. psql is the only
transaction controller. The `BEGIN ... END` inside the `DO` blocks is
PL/pgSQL block syntax, not transaction control; the offline lint strips the
dollar-quoted bodies before checking statement keywords and additionally
rejects `COMMIT` or `ROLLBACK` anywhere, including inside a block. No
statement is non-transactional (no `CREATE INDEX CONCURRENTLY`, no
`VACUUM`, no `ALTER SYSTEM`, no extension, database, role or default
privilege changes).

**Running a migration (owner only).** From the repository root, one file at
a time, in version order, with the digest verified first:

```powershell
psql -X -v ON_ERROR_STOP=1 --single-transaction -h 127.0.0.1 -p 5432 -d upliftra_test -U upliftra_test_migrator -v runtime_role=upliftra_test_user -v checksum=<sha256 from journal.json> -f backend\db\migrations\0001_schema_migrations.sql
```

`-X` ignores `.psqlrc`, `ON_ERROR_STOP=1` makes the first error abort,
`--single-transaction` wraps the whole file so an abort rolls back every
statement including the history insert, `runtime_role` is interpolated as
an identifier (`:"runtime_role"`) in the `GRANT` statements and as a
literal (`:'runtime_role'`) in the precondition, and `checksum` is
interpolated only as a literal. The canonical files are written for the
migrator's direct (non-pooler) connection, database `postgres`, user
`upliftra_migrator` and `runtime_role=upliftra_app`; the owner has so far
applied them through the Supabase SQL Editor instead (see "Execution path"
below). The pooler login `upliftra_app.<project ref>` is a login name used
by the API only; the role name inside PostgreSQL is `upliftra_app`, which
is what the `GRANT` must name. No host, project reference, password or
certificate path appears in any migration file. Before each file after the
first, compare `SELECT version, name, checksum FROM
upliftra.schema_migrations ORDER BY version` with `journal.json`; the file
repeats that comparison itself and refuses to run on any difference.

**Execution path: canonical files and the SQL Editor form.** The files
under `db/migrations/` are the *canonical* migrations: the reviewed bytes,
the bytes `journal.json` digests, and the bytes the history row records.
They contain psql meta-commands and `:'variable'` interpolation and require
`current_user = session_user = upliftra_migrator`, so no other client can
run them as they are. Migrations 0001 to 0007 were applied by the owner
through the Supabase SQL Editor (owner-confirmed), using a separately
adapted *execution form* for each file: the psql lines removed, the runtime
role and the canonical checksum inlined as literals, an explicit
`BEGIN` / `COMMIT`, and `SET LOCAL ROLE upliftra_migrator` from the
`postgres` session (the editor's own identity) in place of a direct
migrator login. Those forms are owner-held, kept outside this repository,
never linted here and never journaled; the history row still records the
canonical file's digest, so `upliftra.schema_migrations` compares with
`journal.json` exactly as the files expect. The offline tests prove nothing
about an execution form; the owner compares it with the canonical file
before running it. The same path is approved for 0008: its execution form
(`0008_supabase_editor_REVIEW_ONLY.sql`, with its own digest and an
identity block that refuses any session other than `postgres` on database
`postgres` delegating to `upliftra_migrator`) and the review manifest stay
outside `db/migrations/`; the lint rejects their `BEGIN`, `COMMIT` and
`SET LOCAL ROLE` lines, and reports any stray file in the directory, so an
execution form can never be mistaken for a canonical migration.

**Migration 0008 (profiles).** Beyond the shared shape, 0008 adds a
migration-specific `DO $schemaguard$` block between the history check and
the first DDL, and widens its post-conditions to the whole schema:

* Before any change it requires the schema to contain exactly the nine
  tables, twenty-one indexes and one sequence the first seven files
  created, by name; no function, trigger, rule or policy; every relation
  owned by the migrator with row security and forced row security off;
  table and column ACLs naming only the owner and the runtime role, none
  grantable; the complete existing privilege matrix of all nine tables,
  asserted positively and negatively per table and per column; no schema
  privilege for the Supabase API roles (`anon`, `authenticated`,
  `service_role`); and no runtime privilege on the identity sequence.
* It creates the five tables and four unique indexes, then states the
  intended row-security state explicitly with one
  `ALTER TABLE upliftra.<table> DISABLE ROW LEVEL SECURITY` per new table,
  because Supabase can enable row security on a newly created table and
  the file must not assume the default. These five statements, exactly as
  written, are the only row-security statements the offline lint permits,
  in this file only (`PERMITTED_STATEMENTS_BY_FILE` in
  `tests/db-migrations.test.ts`); the `ROW LEVEL SECURITY` rule otherwise
  stands, and regression tests prove that enabling, forcing, the same
  statement on an existing table or in another file, a policy, a role
  change, `SET ROLE` and transaction control remain forbidden.
* After the grants it asserts the full matrix for the five new tables and
  then repeats the whole-schema checks for fourteen tables, thirty indexes
  and one sequence: row security off everywhere, no policy, the four
  position indexes valid and unique. Any failure aborts the transaction and
  leaves no history row.

Static review (14 December 2026, offline, no SQL executed): the preamble
and precondition block are byte-identical to 0007, the history prefix and
every privilege assertion match `journal.json` and `RUNTIME_TABLE_GRANTS`,
and the DDL matches the approved specification. The review found one
defect, since corrected under owner approval the same day: both
`DO $schemaguard$` and `DO $postcheck$` declare a record variable `r` and
also aliased `pg_rewrite` as `r`, which PL/pgSQL rejects at execution as an
ambiguous column reference (SQLSTATE 42702, `plpgsql.variable_conflict =
error`). The alias is now `rw` in both blocks (two lines changed, nothing
else); the journal digest and the digest inlined in the owner-held
execution form were regenerated from the corrected bytes, which was
permissible only because 0008 had not been applied anywhere. A regression
test asserts that no SQL alias in either block shadows a declared
PL/pgSQL variable. The corrected file is the one the owner applied on
14 December 2026 (see "Applied state"); its digest is now immutable.

**Running without the required options.** The `SET LOCAL` settings, the
advisory lock (`pg_try_advisory_xact_lock`, released at transaction end)
and the atomicity of DDL, grants and history insert all depend on the
whole file running in one transaction with errors stopping the script.
Without `--single-transaction` each statement autocommits: `SET LOCAL`
is a no-op with a warning, the lock is released immediately, and a
precondition failure would not by itself stop the statements after it.
Without `-v ON_ERROR_STOP=1` psql continues after an error. Without `-X`
a `.psqlrc` may set `ON_ERROR_ROLLBACK`, which turns a failed statement
into a rolled-back savepoint and continues. An incorrect invocation is
therefore not safe on its own, and the files do not claim otherwise. Two
in-file safeguards narrow the exposure: the preamble sets
`ON_ERROR_STOP on` and `ON_ERROR_ROLLBACK off` itself, so from the first
line any error ends the script whatever the command line or `.psqlrc`
said; and the `DO $txguard$` block raises when the checksum setting is
empty, which is the case exactly when the `SET LOCAL` lines ran outside a
transaction block. With both, running without `--single-transaction`
stops before the precondition, and so before any DDL, with the correct
command line in the error text. The guard cannot distinguish
`--single-transaction` from an explicit `BEGIN` typed by the owner; both
are transaction blocks. A client other than psql fails on the backslash
lines and on the `:'variable'` syntax before executing anything, which is
the intended outcome. No runner, persistent function or dependency is
involved; the offline tests assert the exact preamble text and that
nothing acts before the guard.

**Default ACLs.** The migrations never change default privileges. If the
precondition finds a `pg_default_acl` row for the migrator or for schema
`upliftra`, it stops, and the owner reviews the row (`ALTER DEFAULT
PRIVILEGES ... REVOKE` is an owner decision, not part of a migration).
Each post-condition block then checks the effective result with
`aclexplode` on the table and on every column: the only grantees allowed
are the owner and the runtime role, the runtime role holds no TRUNCATE,
TRIGGER or REFERENCES, and every cell of the privilege matrix is asserted
with `has_table_privilege` / `has_column_privilege`, positively and
negatively. Inherited privileges are covered by the membership rules in the
precondition (neither approved role may be a member of any role at all).

## Verifying the applied schema

Verification is split by role so that the runtime role never receives
metadata access for the sake of testing. Nothing here runs automatically:
the runtime-role script is opt-in and owner-run, and the migrator-role
queries are typed by the owner. Until the owner executes them and records
the result, the applied schema is unverified whatever the offline tests
say, and no document in this repository may claim otherwise.

### Runtime role (`upliftra_test_user` locally, `upliftra_app` in the cloud)

`npm run test:db:schema` runs
`tests/integration/local-db.schema.integration.test.ts` against the local
test database only. It needs `UPLIFTRA_DB_INTEGRATION=1`,
`UPLIFTRA_SCHEMA_VERIFY=1` and `NODE_ENV=test` in `backend/.env.test`
(parsed into an isolated object; ambient `PG*` / `DATABASE_*` variables
abort the run), writes nothing, and reports roles, relations, columns and
privileges only, with any failure passed through the safe error
serializer. It covers, in this order:

1. **Identity.** The local-test identity is validated and the server
   identity is verified exactly as `npm run test:db` does; the role's own
   flags (`LOGIN`, not `SUPERUSER`, `CREATEDB`, `CREATEROLE`,
   `REPLICATION` or `BYPASSRLS`) are read from `pg_roles`, and its direct
   memberships from `pg_auth_members`, which must be empty (the same rule
   the migration precondition enforces).
2. **Positive and negative table permissions.** `has_table_privilege` for
   every table of the schema and every privilege, asserted against
   `RUNTIME_TABLE_GRANTS` both ways; TRUNCATE, TRIGGER and REFERENCES
   must be false everywhere.
3. **Column-level permissions.** `has_column_privilege` for every column
   of every table whose UPDATE grant is column-restricted, positive for
   the listed columns and negative for every other column (including
   `email` and `email_verified_at` on `accounts`).
4. **Denial of migration history access.** `SELECT count(*) FROM
   upliftra.schema_migrations` must fail with SQLSTATE 42501.
5. **Denial of administrative role writes.** INSERT, UPDATE and DELETE on
   `admin_roles` must be false (part of the negative matrix in step 2),
   and `has_sequence_privilege` on the identity sequence of
   `account_events` must be false for USAGE, SELECT and UPDATE.

It also lists every grantee in the schema, table and column ACLs (only
the owner and the runtime role may appear) and every `pg_default_acl` row
(none expected). Whether an INSERT into `account_events` succeeds for the
runtime role without a sequence privilege is *not* covered: that runtime
insert test is owner-executed in Phase 7B3-C under its own approval.

### Migrator role (`upliftra_test_migrator` locally, `upliftra_migrator` in the cloud)

Owner-run psql queries, read-only, compared with the files by the owner.
Replace the two role names for the cloud project.

```sql
-- 1. Complete history versus journal.json: version, name, checksum must match exactly, nothing extra
SELECT version, name, checksum, applied_at, applied_by FROM upliftra.schema_migrations ORDER BY version;
-- 2. Table and sequence ownership (every relation owned by the migrator; relkind S is the identity sequence)
SELECT c.relname, c.relkind, c.relowner::regrole FROM pg_class c WHERE c.relnamespace = 'upliftra'::regnamespace ORDER BY 1;
-- 3. Full catalog of the schema: columns, types, collation, identity, nullability, defaults
SELECT c.relname, a.attnum, a.attname, format_type(a.atttypid, a.atttypmod) AS type, a.attcollation::regcollation, a.attidentity, a.attnotnull,
       pg_get_expr(d.adbin, d.adrelid) AS default_expr
  FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
 WHERE c.relnamespace = 'upliftra'::regnamespace AND c.relkind = 'r' AND a.attnum > 0 AND NOT a.attisdropped ORDER BY 1, 2;
-- 4. Constraints and indexes (compare with the CREATE TABLE / CREATE INDEX text and with KNOWN_CONSTRAINTS)
SELECT conrelid::regclass, conname, contype, pg_get_constraintdef(oid) FROM pg_constraint
 WHERE connamespace = 'upliftra'::regnamespace ORDER BY 1, 2;
SELECT indexrelid::regclass, pg_get_indexdef(indexrelid) FROM pg_index
 WHERE indrelid IN (SELECT oid FROM pg_class WHERE relnamespace = 'upliftra'::regnamespace) ORDER BY 1;
-- 5. Effective ACLs: schema, every table, every column (grantee 0 is PUBLIC; only the owner and the runtime role may appear)
SELECT nspname, nspowner::regrole, nspacl FROM pg_namespace WHERE nspname = 'upliftra';
SELECT c.relname, c.relacl FROM pg_class c WHERE c.relnamespace = 'upliftra'::regnamespace ORDER BY 1;
SELECT c.relname, a.attname, a.attacl FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
 WHERE c.relnamespace = 'upliftra'::regnamespace AND a.attnum > 0 AND NOT a.attisdropped AND a.attacl IS NOT NULL ORDER BY 1, 2;
-- 6. Default privileges, global (defaclnamespace = 0) and schema-specific: none expected for the migrator or for schema upliftra
SELECT defaclrole::regrole, CASE WHEN defaclnamespace = 0 THEN '(global)' ELSE defaclnamespace::regnamespace::text END AS scope,
       defaclobjtype, defaclacl FROM pg_default_acl ORDER BY 1, 2, 3;
-- 7. Role memberships, both directions, direct and indirect
--    7a. Held BY the approved roles: expected zero rows
SELECT m.member::regrole, m.roleid::regrole, m.inherit_option, m.set_option, m.admin_option FROM pg_auth_members m
 WHERE m.member IN ('upliftra_test_migrator'::regrole, 'upliftra_test_user'::regrole);
--    7b. Transitive reach of the approved roles: expected zero rows
SELECT r.rolname, r.rolsuper, r.rolcreaterole, r.rolcreatedb, r.rolreplication, r.rolbypassrls FROM pg_roles r
 WHERE r.rolname NOT IN ('upliftra_test_migrator', 'upliftra_test_user')
   AND (pg_has_role('upliftra_test_migrator', r.oid, 'MEMBER') OR pg_has_role('upliftra_test_user', r.oid, 'MEMBER'));
--    7c. Held IN the approved roles: expected only SUPERUSER or CREATEROLE administrators (on Supabase, postgres)
SELECT m.roleid::regrole AS approved_role, m.member::regrole, r.rolsuper, r.rolcreaterole, m.inherit_option, m.set_option, m.admin_option
  FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.member
 WHERE m.roleid IN ('upliftra_test_migrator'::regrole, 'upliftra_test_user'::regrole);
--    7d. Every role that reaches either approved role by any chain (superset of 7c, follows indirect paths)
SELECT r.rolname, r.rolsuper, r.rolcreaterole FROM pg_roles r
 WHERE r.rolname NOT IN ('upliftra_test_migrator', 'upliftra_test_user')
   AND (pg_has_role(r.oid, 'upliftra_test_migrator'::regrole, 'MEMBER') OR pg_has_role(r.oid, 'upliftra_test_user'::regrole, 'MEMBER'));
-- 8. Collation of the canonical email columns and, once 0008 is applied, the skill key (expect "C")
SELECT attrelid::regclass, attname, attcollation::regcollation FROM pg_attribute
 WHERE (attrelid IN ('upliftra.accounts'::regclass, 'upliftra.account_tokens'::regclass, 'upliftra.registration_intents'::regclass) AND attname = 'email')
    OR (to_regclass('upliftra.profile_skills') IS NOT NULL AND attrelid = to_regclass('upliftra.profile_skills') AND attname = 'skill_key');
-- 9. Row security and policies: every table must show false, false; the policy query must return no row
--    (the owner-executed correction that disabled row security on the nine tables is re-checked here, and
--    migration 0008 refuses to run and refuses to finish unless both hold for every table in the schema)
SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class
 WHERE relnamespace = 'upliftra'::regnamespace AND relkind = 'r' ORDER BY 1;
SELECT c.relname, p.polname FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid WHERE c.relnamespace = 'upliftra'::regnamespace;
```

The cloud project is verified with the same queries over the migrator's
direct connection; `information_schema` is not needed anywhere, so
restricted views on Supabase do not matter. In addition the owner verifies
in the Supabase dashboard that the Data API's exposed schemas do not
include `upliftra` (and that the GraphQL endpoint, if enabled, exposes
nothing from it), so that the runtime role over the pooler remains the
only path to the data. None of these checks is run by the repository's
tests or by any script; they are executed by the owner, and their results
are recorded as owner-confirmed manual verification, separately from the
offline results.

## Lifecycle

`src/app.ts` exports `createApp()`, which builds the application without
listening; importing it has no side effects, and the database probe is
injected rather than created. `src/server.ts` binds a port and returns a
`shutdown()` that stops accepting connections, lets in-flight requests
finish, closes resources and reports whether any phase was forced.

**Connection bounds** (`HTTP_SERVER_TIMEOUTS` in `src/server.ts`, logged
at `server listening`). Node's defaults (5 s keep-alive, 5 min request,
no socket inactivity limit, 30 s enforcement interval) are replaced by
explicit values: keep-alive 65 s, request head 66 s (408 then close),
whole request 70 s, socket inactivity 120 s, enforcement every 5 s. The
upload route keeps its own stricter 30 s absolute body deadline inside
those bounds, so slow-client protection is tightened, never weakened. The
keep-alive bound is deliberately longer than the 60 s idle timeout common
to reverse proxies and load balancers, so that the proxy closes idle
upstream connections first and no request lands on a socket this server
is closing; **a future reverse proxy must keep its upstream idle timeout
below 65 s and its request/read timeout at or below 70 s**, or these
values must be raised together (the server refuses a head bound at or
below the keep-alive bound, or a request bound below the head bound). The
e-mail dispatcher is drained after the HTTP server has closed, alongside
the pool close and within the same `SHUTDOWN_TIMEOUT_MS` (see "E-mail",
"Delivery").
`src/index.ts` is the process entry: it validates the application and
database configuration from the process environment (never from a file),
builds the pool (no connection), starts the server and shuts down on
`SIGINT`/`SIGTERM` (and `SIGBREAK` on Windows) or on an uncaught error,
exiting 1 in the latter case.

Disk-space note for this machine: the database layer added about 16 MB to
the backend `node_modules` (about 78 MB in total). Installs were run with an
npm cache and temp directory on the D: drive.

## Layout

```
src/
  index.ts              process entry: env, logger, listen, signals
  app.ts                createApp(): middleware order and routes
  server.ts             startServer(): listen and graceful shutdown
  config/env.ts         validated configuration (parseEnv)
  db/config.ts          database configuration and approved identities
  db/constants.ts       schema vocabularies, limits, privilege matrix, constraint names
  db/schema/            Drizzle mirror of the migrations (namespace.ts, one module per table, index.ts)
  db/tls.ts             verified-TLS options from a CA file
  db/pool.ts            pool, Drizzle (typed with the mirror), readiness probe, close
  db/testGuard.ts       fail-closed identity checks for the integration tests
  modules/readiness/    GET /ready
  modules/auth/router.ts /api/v1/auth routes
  modules/legal/router.ts
                        /api/v1/legal routes: requirements, status, accept (Phase 8A.2 step B)
  modules/profile/router.ts
                        /api/v1/profile routes (Phase 7G step C)
  profile/types.ts      profile records, aggregate, inputs and patches
  profile/normalize.ts  Unicode normalisation, text checks, skill-key derivation
  profile/validation.ts zod request schemas and the profile field rules
  profile/rules.ts      date-consistency rules and patch merging
  profile/completion.ts pure completion calculation (weights above)
  profile/contracts.ts  public response shapes
  profile/errors.ts     PROFILE_RECORD_NOT_FOUND, PROFILE_LIMIT_REACHED
  profile/policy.ts     profile rate-limit rules
  profile/store.ts      ProfileStore interface and outcome unions
  profile/store.drizzle.ts
                        Drizzle implementation: account lock, positions, renumbering
  profile/services.ts   use cases over the store
  profile/module.ts     wires store, clock, limiters, storage and the picture service into one ProfileModule
  profile/pictureImage.ts
                        picture pipeline on sharp: sniffing, animation refusal, bounds, decode, 256 x 256 baseline JPEG
  profile/pictureService.ts
                        picture use cases: object first, row second, cleanup and orphan-preserving rules
  storage/types.ts      ObjectStorage interface, StorageError and its closed reason vocabulary
  storage/config.ts     STORAGE_PROVIDER / SUPABASE_STORAGE_* / STORAGE_BUCKET parsing (names and rules, never values)
  storage/supabase.ts   Supabase Storage REST client over an injectable transport (apikey header only)
  storage/none.ts       the explicit "none" provider: every operation refuses as unconfigured
  storage/index.ts      createObjectStorage(config)
  db/retry.ts           classifyThrown and the single retry on 40001 / 40P01
  auth/policy.ts        password, scrypt, hashing-queue and rate-limit policy, cookie name, link paths
  auth/password.ts      NFC policy check, PHC format, scrypt hasher with dummy verification
  auth/blocklist.ts     offline common-password and context blocklist (commonPasswords.ts holds the list)
  auth/tokens.ts        opaque tokens: generate, parse, SHA-256
  auth/cookies.ts       session cookie set / clear / read
  auth/trustedOrigin.ts exact Origin / Referer check for state-changing routes
  auth/rateLimit.ts     bounded in-memory sliding-window limiters
  auth/validation.ts    zod request schemas and the VALIDATION_FAILED mapping
  auth/store.ts         AuthStore interface (what the services need from storage)
  auth/store.drizzle.ts Drizzle implementation: transactions, locks, outcome mapping
  auth/services.ts      registration, session and password-reset services
  auth/config.ts        LEGAL_* parsing (three versions) and the cookie Secure rule
  legal/requirements.ts legal documents, versions, compliance computation (explicit rows of the current version only)
  legal/validation.ts   declaration schemas and their fixed rules
  legal/errors.ts       LEGAL_ACCEPTANCE_REQUIRED (403) and LEGAL_VERSION_MISMATCH (409)
  legal/contracts.ts    public shapes of the requirements and of a member's standing
  legal/services.ts     requirements, status and the re-acceptance use case
  auth/module.ts        wires store, hasher, e-mail dispatcher, limiters into one AuthModule
  auth/workLimiter.ts   admission control for hashing
  email/                EmailSender interface, fake, file outbox, templates, EMAIL_* parsing,
                        bounded background dispatcher (dispatcher.ts)
  middleware/authenticate.ts
                        resolves the cookie into res.locals.auth; requireAuthenticated
  middleware/legalCompliance.ts
                        requireLegalCompliance: 403 LEGAL_ACCEPTANCE_REQUIRED in the restricted state
  lib/clock.ts          injectable clock (manual clock in tests)
  lib/logger.ts         pino logger factory and redaction paths
  lib/errors.ts         AppError and the error response type
  middleware/           requestId, httpLogger, corsPolicy, requireJson,
                        notFound, errorHandler
  modules/health/       GET /health
  api/v1/router.ts      /api/v1 mount point
db/migrations/          0001..0010 plain-SQL migrations + journal.json (authoritative schema; all ten applied and owner-verified)
db/maintenance/         owner-executed retention, export and account-deletion SQL (dry run first, apply scripts end in ROLLBACK) + runbook README
tests/                  offline node:test + supertest suites
                        (db-schema, db-migrations, errors-database cover Phase 7B3-B;
                        auth-*, email cover Phase 7C; profile-* cover Phase 7G step C;
                        storage-*, profile-picture-* cover Phase 7G.2;
                        legal-policy, legal-router and the legal parts of auth-* cover Phase 8A.2 step B)
tests/support/          offline network guard preloaded by npm test; memory auth and
                        profile stores, memory object storage, fake pg pool, fake hasher, shared SQL audit
tests/integration/      owner-run local database tests (npm run test:db, npm run test:db:schema)
```
