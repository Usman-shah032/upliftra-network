# Upliftra Network API

Express 5 + TypeScript backend for Upliftra Network. At this stage it is a
foundation only: a hardened HTTP layer with configuration validation,
structured logging, request identifiers, an explicit CORS policy, bounded
JSON parsing, a JSON error contract and graceful shutdown.

Phase 7B2 added the PostgreSQL connection layer: validated database
configuration, verified TLS, a managed node-postgres pool with Drizzle ORM
on top, a readiness probe and database-aware shutdown. There are still no
tables, migrations or data access: Drizzle is initialised but unused until
Phase 7B3.

**Not available yet:** application schema, accounts, sessions,
authentication, authorization, email, dashboards. The `/api/v1` prefix is
mounted but has no endpoints. Nothing here should be described as
production-ready until those pieces exist with their own protections
(CSRF, rate limiting, password hashing, session security).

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
| `NODE_ENV` | `development` | `development`, `test` or `production` |
| `PORT` | `5000` | integer 1-65535 |
| `HOST` | `127.0.0.1` | bind address; loopback by default |
| `APP_ORIGIN` | `http://localhost:5173` in development/test; **required in production** | exact origin, no credentials, path, query or trailing slash; **must be `https://` in production** |
| `LOG_LEVEL` | `info` | pino level or `silent` |
| `TRUST_PROXY` | `false` | `false` or a hop count; `true` is rejected |
| `SHUTDOWN_TIMEOUT_MS` | `10000` | 1000-120000 |

Validation happens once at startup (`src/config/env.ts`). Empty values count
as unset. An invalid value aborts startup with exit code 1 and a log line
listing the offending variable names and rules, never the values.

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

The five values together must form one of two **approved runtime
identities**; anything else is rejected by variable name:

| Identity | `NODE_ENV` | Host, port, database, user | TLS |
|---|---|---|---|
| cloud (development) | development | the Supabase Session Pooler host, 5432, `postgres`, `upliftra_app.<project-ref>` | `verify-full` with CA |
| local-test | test | `127.0.0.1`, 5432, `upliftra_test`, `upliftra_test_user` | `disable` or `verify-full` |

The provisioned Supabase project is the **development** environment. No
production database identity has been approved, so `NODE_ENV=production`
refuses to start regardless of the values supplied; a production identity
will be added to the allowlist when one is provisioned. Administrator,
migration and service roles can never be used by the running API. Passing
validation proves the configuration names an approved identity; what the
server actually grants is checked separately by the integration test
against server-reported identity.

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
| `GET /ready` | Readiness: one bounded `SELECT 1` through the managed pool. `200 {"status":"ready","checks":{"database":"ok"}}` on success; `503` with the standard error body and code `NOT_READY` when the check fails, times out (2 s), the server is shutting down, or no database is attached. Both responses carry `Cache-Control: no-store` and never include host, user, version, SQL or exception text. |
| `/api/v1/*` | Reserved for versioned endpoints. Currently every path returns the JSON 404 below. |

Startup does not query the database. An unreachable database therefore
shows as `503` on `/ready` rather than a failed start, so the process can
be observed and the database fixed without a restart.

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

Helmet defaults apply (`X-Content-Type-Options: nosniff`, `X-Frame-Options:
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

## Database layer

| Topic | Implementation |
|---|---|
| Driver and ORM | node-postgres `Pool` created by `src/db/pool.ts` from the validated config; Drizzle (`drizzle-orm/node-postgres`) initialised over the same pool. One pool per process; nothing connects on import or construction. |
| TLS (`src/db/tls.ts`) | The CA file is read once at startup, every PEM block must parse as an X.509 certificate (bundles allowed), and the pool gets `{ ca, rejectUnauthorized: true, servername: host }`. No connection string is ever built, so no `sslmode` parameter can override this. Unencrypted TCP exists only for the local-test identity. Live handshake behaviour is verified by the owner-run integration steps, not offline. |
| Pool defaults | `max` 3 (cloud, Supabase Free quota) or 2 (test); connect timeout 5 s; server `statement_timeout` 5 s and client `query_timeout` 5 s; idle timeout 30 s; `application_name` `upliftra-api`; no retries; no query logging. |
| Readiness probe | Exactly one underlying operation (acquire, `SELECT 1`, release) exists at a time. Every `/ready` request attaches to it and races it against its own 2 s deadline, so a request that times out returns 503 while the operation finishes on its own and the next request attaches to that same operation rather than acquiring another client. Pool acquisitions therefore never accumulate, results are never cached, and once the operation settles the next request starts a fresh one. The operation itself is bounded by pg's connect timeout, the server `statement_timeout` and the client `query_timeout`; a failed or timed-out query releases the client with an error so the pool destroys it. node-postgres has no cancellation API; whether the server actually stops an abandoned statement depends on `statement_timeout` and is not verified offline. |
| Shutdown | `SHUTDOWN_TIMEOUT_MS` is the single overall deadline. HTTP drain gets the deadline minus a reserve (2 s at most, a quarter of the deadline at most); the pool then gets only what the HTTP phase left, with a hard stop at that remainder, and reports `forced` honestly if it could not drain. Total duration never exceeds the deadline by more than timer scheduling jitter (tested at 150 ms tolerance). Shutdown is deduplicated, and a startup failure after pool creation closes the pool before exit. |
| Diagnostics | Database errors go through the same safe serializer: `kind: "database"` plus a SQLSTATE from a closed allowlist (authentication, privilege, connection, timeout and shutdown codes). `message`, `detail`, `hint`, `where`, `query`, parameters, pool options and credentials are never logged. |
| Versions | Supabase runs PostgreSQL 17; the local test server is PostgreSQL 18. Keep SQL and features within PostgreSQL 17. |
| Schema | None. No tables, migrations or Drizzle schema files exist yet (Phase 7B3). No migration tool is installed: `drizzle-kit` was evaluated and set aside because its current release pulls a vulnerable esbuild through `@esbuild-kit`; migration tooling selection is deferred to Phase 7B3. |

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
Drizzle and through the readiness probe, and finally closes the pool. It is
read-only and never contacts Supabase. Any failure is reported as the step
name plus safe diagnostic fields; driver messages, connection details and
stacks are never printed.

## Lifecycle

`src/app.ts` exports `createApp()`, which builds the application without
listening; importing it has no side effects, and the database probe is
injected rather than created. `src/server.ts` binds a port and returns a
`shutdown()` that stops accepting connections, lets in-flight requests
finish, closes resources and reports whether any phase was forced.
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
  db/tls.ts             verified-TLS options from a CA file
  db/pool.ts            pool, Drizzle, readiness probe, close
  db/testGuard.ts       fail-closed identity checks for the integration test
  modules/readiness/    GET /ready
  lib/logger.ts         pino logger factory and redaction paths
  lib/errors.ts         AppError and the error response type
  middleware/           requestId, httpLogger, corsPolicy, requireJson,
                        notFound, errorHandler
  modules/health/       GET /health
  api/v1/router.ts      /api/v1 mount point (no endpoints yet)
tests/                  offline node:test + supertest suites
tests/support/          offline network guard preloaded by npm test
tests/integration/      owner-run local database test (npm run test:db)
```
