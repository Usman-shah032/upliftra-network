# Production operations: monitoring and dependency audit (owner-run)

Prepared 19 December 2026 (Phase 8B.1). The application exposes no
metrics endpoint and runs no agent; monitoring is built from what the
platforms already provide plus the structured logs the backend writes.
Nothing here is automated by the repository, and every command is run by
the owner.

## 1. What to watch, and where

| Signal | Source | Healthy | Act when |
|---|---|---|---|
| Process up | Render health check on `GET /ready` (set in `render.yaml`) | 200 | Render marks the deploy unhealthy or restarts the instance repeatedly |
| Database reachable with the right grants | the same probe | `{"status":"ready"}` | 503 `NOT_READY`: the log line names the failing check (table, column or privilege), never answered to the client |
| Edge boundary | Render logs, `"operation":"edge.auth"` | **no** lines for traffic through `upliftranetwork.com`; lines only for deliberate direct-host probes and for stray scanners hitting the Render host | refusal lines appear for site traffic (the Vercel variable or the live deployment is wrong: docs/DEPLOYMENT.md, section 6.3), or any line with `"outcome":"unresolved"` (the edge is not delivering the visitor address; such requests are refused in `enforce` and served with the socket identity in `observe`, never pooled) |
| Rate limiting | Render logs, `"code":"RATE_LIMITED"` responses | occasional | a burst from many identities (credential stuffing) or one identity hitting every limiter |
| Outbound e-mail | Render logs: `e-mail delivered`, `e-mail delivery failed`, `e-mail not queued` with `reason` | delivered; a rare `queue_full` | `budget_hour` or `budget_day` drops (address spraying or a too-low budget), repeated `delivery failed` (Resend outage, key revoked, domain problem) |
| Storage | Render logs for `profile.picture.*` operations and `503 STORAGE_UNAVAILABLE` | none | 503s on the picture routes (Supabase Storage outage or key problem) |
| Unexpected errors | Render logs, `"level":50` (error) and `"level":60` (fatal), `INTERNAL_ERROR` responses | none | any; the log carries the request id, the operation and the allow-listed error description, never the secret or the body |
| Shutdown | the log lines `shutdown started` and `shutdown complete` | `shutdown complete`, exit 0 on each deploy | `shutdown forced after timeout` and exit 1 (in-flight requests, the e-mail drain or the pool close hit `SHUTDOWN_TIMEOUT_MS`) |
| Edge availability | Vercel deployment status and the project's Logs tab | production deployment ready | a failed production build (the previous deployment stays live) |
| Database size, connections, egress | Supabase dashboard, Reports | far below the Free-plan limits | approaching a limit (the plan pauses or throttles projects at the limits) |
| Pool exhaustion | Render logs, `pool` errors and slow readiness | none | the Supabase Session Pooler refuses connections: `DATABASE_POOL_MAX` is 3 per instance by design |
| Certificates and DNS | Vercel domain settings; the Supabase CA file expiry (`prod-ca-2021.crt`) | valid | renewal warnings; the CA must be replaced in the Render Secret File before it expires |

Reading the logs: every line is one JSON object (pino). Useful filters in
the Render log search:

```
"operation":"edge.auth"
"reason":"budget_
"code":"RATE_LIMITED"
"level":50
"msg":"e-mail delivery failed"
```

Request headers are never logged; `authorization`, `cookie`, `x-api-key`,
`proxy-authorization`, `apikey`, `x-upliftra-edge-key` and `set-cookie`
are additionally redacted should a request object ever be passed to the
logger (`backend/src/lib/logger.ts`, `REDACTED_LOG_PATHS`).

## 2. Routine

* **Daily (two minutes):** Render log search for `"level":50`,
  `edge.auth`, `budget_` and `delivery failed`; Vercel deployment status;
  `GET /ready` through a browser on the Render host.
* **Weekly:** the backup of docs/BACKUP-AND-RESTORE.md; Supabase usage
  report; the dependency audit of section 3; review the rate-limit and
  edge lines for patterns.
* **On every deploy:** watch the Render deploy log until the health check
  passes, then run the smoke tests of docs/DEPLOYMENT.md, section 10.
* **Alerts:** Render and Vercel both e-mail the owner on failed deploys
  and (Render) on failed health checks; keep those notifications enabled
  on the owner's address. The Free plan on either platform offers no
  metric-based alerting; an external uptime check of
  `https://upliftranetwork.com/api/v1/legal/requirements` every few
  minutes (expected 200, body contains `"minimumAge":18`) is the
  recommended addition and is an owner decision (it creates an account
  with a third party).

## 3. Dependency audit

The lockfiles pin every version (`frontend/package-lock.json`,
`backend/package-lock.json`); both are preserved exactly, and nothing is
installed or upgraded without separate approval. The audit therefore only
**reports**; the fix is a reviewed change.

Run from each package folder (the commands read the lockfile and contact
the npm registry's advisory database; they do not change `node_modules`):

```powershell
cd backend; npm.cmd audit --omit=dev
```

```powershell
cd backend; npm.cmd audit
```

```powershell
cd frontend; npm.cmd audit --omit=dev
```

```powershell
cd frontend; npm.cmd audit
```

* `--omit=dev` shows what ships: for the backend the runtime
  dependencies (Express, pg, drizzle-orm, pino, helmet, cors, zod, sharp),
  for the frontend what is bundled (React, react-router, the font). A
  finding there is the one that matters for production.
* The full run includes the toolchain (TypeScript, Vite, ESLint, tsx,
  supertest). A finding there affects the build machine, not the deployed
  artefact, but is still fixed in turn.
* Never run `npm audit fix` (it rewrites the lockfile and may install
  different versions) and never `npm update`. For each advisory: note the
  package, the severity, whether the vulnerable code path is reachable
  (for example a dev-only transitive dependency is not), and the fixed
  version; then request approval for the specific upgrade, which is made
  by editing `package.json` and running `npm.cmd install <package>@<version>`
  on the owner's instruction, re-running the full offline suites, and
  committing the lockfile with the change.
* Record the date and the result (clean, or the advisory ids) outside the
  repository. A clean run is the normal result; the audit is run **weekly**
  and before every deploy.

Related: `npm.cmd outdated` in each folder lists newer versions without
installing anything; it is informational only (newer is not a reason to
upgrade). Node itself is pinned by `backend/.node-version` (22.23.5) on
Render and `22.x` on Vercel; follow Node's release schedule for security
releases of the 22 line and update the pin by a reviewed change.

## 4. Incident checklist

1. Confirm from the signals above what is failing (edge, backend, database,
   storage, e-mail) before changing anything.
2. For a suspected secret exposure: rotate that secret first (Resend and
   Supabase from their dashboards; the edge secret per docs/DEPLOYMENT.md,
   section 6.4), then investigate.
3. For a refused-site condition after an edge change: docs/DEPLOYMENT.md,
   section 6.3 (drop to `observe`, never unset).
4. For data loss or corruption: docs/BACKUP-AND-RESTORE.md, section 5, after
   putting the site into maintenance.
5. Write down what happened, when, and what was done, outside the
   repository; if member data was affected, the Privacy Policy's breach
   notification commitments apply.
