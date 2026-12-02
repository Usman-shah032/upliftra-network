# Upliftra Network API

Express 5 + TypeScript backend for Upliftra Network. At this stage it is a
foundation only: a hardened HTTP layer with configuration validation,
structured logging, request identifiers, an explicit CORS policy, bounded
JSON parsing, a JSON error contract and graceful shutdown.

**Not available yet:** database connectivity, accounts, sessions,
authentication, authorization, email, dashboards. The `/api/v1` prefix is
mounted but has no endpoints. Nothing here should be described as
production-ready until those pieces exist with their own protections
(CSRF, rate limiting, password hashing, session security).

## Commands

Run inside `backend/`:

| Command | What it does |
|---|---|
| `npm run dev` | Start with `tsx watch src/index.ts`; restarts on source changes |
| `npm run typecheck` | Type-check `src/` and `tests/` without emitting |
| `npm run build` | Compile `src/` to `dist/` |
| `npm start` | Run the compiled server (`node dist/index.js`) |
| `npm test` | Run the automated tests with Node's built-in `node:test` runner |

The tests need no database, network access, credentials or running server;
they build their own application instances and bind ephemeral loopback ports.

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

## Endpoints

| Method and path | Purpose |
|---|---|
| `GET /health` | Liveness: `200 { "success": true, "message": "Upliftra Network API is running." }`. It proves the process serves HTTP and nothing more; it does not check a database. |
| `/api/v1/*` | Reserved for versioned endpoints. Currently every path returns the JSON 404 below. |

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
| `kind` | classification by application logic: `app`, `parser`, `client`, `unexpected`, `nonError` |
| `code` | `AppError.code`, a body-parser type from a closed list, or a Node system code from a closed list (for example `EADDRINUSE`) |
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

## Lifecycle

`src/app.ts` exports `createApp()`, which builds the application without
listening; importing it has no side effects. `src/server.ts` binds a port and
returns a `shutdown()` that stops accepting connections, lets in-flight
requests finish within `SHUTDOWN_TIMEOUT_MS`, then closes what remains.
`src/index.ts` is the process entry: it loads `.env`, validates configuration,
starts the server and shuts down on `SIGINT`/`SIGTERM` (and `SIGBREAK` on
Windows) or on an uncaught error, exiting 1 in the latter case.

## Layout

```
src/
  index.ts              process entry: env, logger, listen, signals
  app.ts                createApp(): middleware order and routes
  server.ts             startServer(): listen and graceful shutdown
  config/env.ts         validated configuration (parseEnv)
  lib/logger.ts         pino logger factory and redaction paths
  lib/errors.ts         AppError and the error response type
  middleware/           requestId, httpLogger, corsPolicy, requireJson,
                        notFound, errorHandler
  modules/health/       GET /health
  api/v1/router.ts      /api/v1 mount point (no endpoints yet)
tests/                  node:test + supertest suites
```
