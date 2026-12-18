# Deployment guide: Vercel, Render, Supabase, Resend

Prepared 18 December 2026 for the controlled public beta. Canonical public
origin: `https://upliftranetwork.com`. Everything here is owner-executed;
nothing in this repository contacts Vercel, Render, Supabase or Resend by
itself. Public registration stays closed (`REGISTRATION_OPEN=false`) and the
legal documents stay drafts until the owner publishes them separately.

## 1. Topology

```
browser ──HTTPS──> Vercel (upliftranetwork.com)
                     ├── static files: the Vite build of frontend/ (dist/)
                     ├── /api/*  ──rewrite──> Render web service (backend/, Node)
                     └── every other path ──> /index.html (SPA fallback)
Render web service ──verify-full TLS──> Supabase Session Pooler (PostgreSQL)
                   ──HTTPS──> Supabase Storage (private pictures bucket)
                   ──HTTPS──> Resend API (registration and reset e-mails)
```

The browser talks to one origin only. The session cookie is set and read
on `upliftranetwork.com`, the backend's CSRF check compares the `Origin`
header with `APP_ORIGIN`, and the frontend calls `/api/v1/...` with
relative paths (it reads no environment variables and has no API base URL).
The Render service also has its own `*.onrender.com` address, which stays
reachable (section 6).

## 2. Facts the platforms need (confirmed from the repository)

| | Frontend (Vercel) | Backend (Render) |
|---|---|---|
| Root directory | `frontend` | `backend` |
| Lockfile | `frontend/package-lock.json` | `backend/package-lock.json` |
| Node | 22.12 or newer (root `engines`); set **22.x** in the Vercel project settings | `backend/.node-version` = `22.23.5` (the version the offline suites ran on) |
| Install | `npm ci` | `npm ci --include=dev` (the build needs `tsc`, a devDependency, while `NODE_ENV=production` would otherwise skip devDependencies) |
| Build | `npm run build` (= `tsc -b && vite build`) | `npm run build` (= `tsc`, emits `dist/`) |
| Output | `dist` | `dist/index.js` |
| Start | static hosting, no process | `npm start` (= `node --env-file-if-exists=.env dist/index.js`; no `.env` exists on Render, so only Render's environment variables are read) |
| Listener | n/a | binds `HOST:PORT`; Render provides `PORT`, `HOST` must be `0.0.0.0` |
| Liveness / readiness | n/a | `GET /health` (process up) / `GET /ready` (database reachable with verified TLS and every required table present; `503 NOT_READY` otherwise) |
| Framework preset | Vite | none (Node) |

Configuration files: `frontend/vercel.json` (rewrites and headers) and
`render.yaml` at the repository root (Render Blueprint). The root
`package.json` is a convenience for local development only; neither
platform uses it.

## 3. Order of work

1. Push the repository to GitHub (section 4).
2. Create the Render service and bring `GET /ready` to 200 on the Render
   address (section 5). Note the service host.
3. Put the Render host into `frontend/vercel.json`, commit, push.
4. Create the Vercel project and deploy (section 7).
5. Attach the domain, DNS and HTTPS (section 8); set `APP_ORIGIN` on Render
   to the canonical origin if it is not already.
6. Run the smoke tests (section 10).

## 4. GitHub push

From the repository root, after the owner has staged and committed the
approved paths (the proposed list is in the deployment report):

```powershell
git remote -v
```

```powershell
git push origin main
```

Never push `backend/.env`, `backend/.env.test` or any file under
`backend/.outbox` (all Git-ignored). The CA certificate file is not
committed either; it is uploaded to Render as a Secret File.

## 5. Render

### 5.1 Create the service

Either apply the Blueprint (`New` → `Blueprint`, select the repository;
Render reads `render.yaml` and prompts for every `sync: false` value), or
create a Web Service by hand with exactly the values of section 2 and the
variables of section 9. Choose the instance plan and region in the
dashboard: the Blueprint sets neither. A free instance sleeps when idle and
the first request after that waits tens of seconds; the beta can start on
it, but members will notice.

### 5.2 Secret File: the Supabase CA certificate

`DATABASE_SSL_MODE=verify-full` requires the CA bundle as a file. In the
service's `Environment` → `Secret Files`, add a file named
`prod-ca-2021.crt` with the PEM content of the Supabase CA certificate
(downloaded from the Supabase dashboard, `Project Settings` → `Database`
→ SSL). Render mounts it at `/etc/secrets/prod-ca-2021.crt`, which is the
value of `DATABASE_SSL_CA_PATH`. The server reads it once at startup,
checks every PEM block parses, pins `rejectUnauthorized: true` and
verifies the hostname `aws-1-ap-northeast-1.pooler.supabase.com`. There is
no plaintext or unverified fallback: a missing or unreadable file stops
the start with a message naming `DATABASE_SSL_CA_PATH`.

### 5.3 Environment variables

Enter the section 9 values. The server validates all of them at startup and
refuses to start on any invalid or missing required value, naming the
variable but never echoing its value. Production additionally refuses:
`NODE_ENV` other than `production`; `APP_ORIGIN` not `https://`;
`TRUST_PROXY` unset or `true`; any `PG*`, `DATABASE_URL`, `POSTGRES_URL` or
`NODE_TLS_REJECT_UNAUTHORIZED` variable present; a database identity other
than the approved project; `EMAIL_PROVIDER=file`; `STORAGE_PROVIDER=none`;
any legal version containing `draft`.

### 5.4 First deploy and readiness

Deploy. Render marks the deploy live only when `GET /ready` answers 200,
so a wrong database password, a bad CA file or a missing table keeps the
previous version (or nothing) live; the deploy log shows the startup
validation message. Then, on the Render address:

```powershell
curl.exe -sS -i https://REPLACE_WITH_RENDER_SERVICE_HOST/health
```

```powershell
curl.exe -sS -i https://REPLACE_WITH_RENDER_SERVICE_HOST/ready
```

Expected: `200 {"success":true,"message":"Upliftra Network API is running."}`
and `200 {"status":"ready","checks":{"database":"ok"}}` with
`Cache-Control: no-store` on `/ready`.

### 5.5 Timeouts

The server keeps idle keep-alive connections for 65 s and bounds request
headers and bodies above that (backend/README.md, "Lifecycle"). Render's
proxy must close idle upstream connections before 65 s and must not hold a
request longer than the server's bounds; confirm the current figures in
Render's documentation. If Render's idle timeout is higher, the server's
bounds must be raised together (the server refuses inconsistent bounds).

## 6. Reverse proxy trust, forwarded headers and direct access

Every rate limit, the hashing admission control and the security-event IP
addresses key on `req.ip`, which `TRUST_PROXY` defines (backend/README.md,
"Reverse proxy"). The chain is browser → Vercel (rewrite proxy) → Render's
load balancer → the Node process, so `X-Forwarded-For` reaches the process
with entries added by up to two proxies. **The hop count is not guessed in
this repository**; `render.yaml` leaves `TRUST_PROXY` for the owner, and
the server refuses to start in production without it.

How to determine it:

1. Read Render's current documentation on the headers its load balancer
   sets or appends (`X-Forwarded-For`), and Vercel's on the headers a
   rewrite to an external destination forwards (`x-forwarded-for`,
   `x-real-ip`). A proxy that *appends* its peer's address is one hop; a
   proxy that *replaces* the header is the only hop that matters.
2. Set the resulting count. With the Vercel rewrite in front, the client
   is normally two entries from the right (Vercel appends the browser's
   address, Render appends Vercel's); with a direct call to the Render
   host it is one entry from the right. A single setting cannot be right
   for both paths, which is why direct access matters (below).
3. Verify empirically after deploy, without any code change:
   * from one network, repeat a failing sign-in on
     `https://upliftranetwork.com` until `429 RATE_LIMITED` appears, then
     from a second network (for example a phone on mobile data) sign in
     once: it must **not** be throttled. If it is, every client shares one
     address: the count is too low.
   * directly against the Render host, send the same failing sign-in with
     a forged header (`-H "X-Forwarded-For: 203.0.113.5"`) and then with a
     different forged value: if changing the value resets the limit, a
     client can choose its own address: the count is too high for that
     path.

Direct access to the Render host: Render does not offer an inbound
allowlist on standard web services, so `https://<service>.onrender.com`
stays reachable alongside the Vercel rewrite. What protects it: every
state-changing route requires `Origin` (or `Referer`) to equal
`APP_ORIGIN` exactly, so a browser on any other origin is refused with
`403 ORIGIN_NOT_TRUSTED`; CORS never allows credentials and only echoes
`APP_ORIGIN`; the session cookie is host-only, `HttpOnly`, `SameSite=Lax`
and `Secure`, so a cookie issued through `upliftranetwork.com` is never
sent to the Render host; `X-Forwarded-Proto` is never used for the cookie's
`Secure` decision. What is not protected: public `GET`s (`/health`,
`/ready`, `/api/v1/legal/requirements`) and the per-address limits on the
direct path per the arithmetic above. Do not publish the Render host;
treat its reachability as a known residual until an allowlist or a shared
secret between Vercel and Render exists (neither is configured here, and
Vercel rewrites cannot add a header).

## 7. Vercel

1. `Add New` → `Project`, import the GitHub repository.
2. Root Directory: `frontend`. Framework Preset: Vite. Build Command:
   `npm run build`. Output Directory: `dist`. Install Command: `npm ci`.
   Node.js Version: 22.x. No environment variables (the frontend reads
   none; anything prefixed `VITE_` would be public).
3. Before the first deploy, replace `REPLACE_WITH_RENDER_SERVICE_HOST` in
   `frontend/vercel.json` with the Render service host (the `*.onrender.com`
   host, or a custom API host if one is later attached), commit and push.
   Until it is replaced, `/api/*` answers an error and the rest of the
   site works.
4. Deploy. On the `*.vercel.app` preview the API calls already work (the
   rewrite is origin-independent), but sign-in posts are refused with
   `403 ORIGIN_NOT_TRUSTED` because `APP_ORIGIN` is the canonical domain:
   expected until the domain is attached.

`frontend/vercel.json` does three things: rewrites `/api/:path*` to the
Render service (first rule wins, so `/api` never falls through); rewrites
every other path to `/index.html` so deep links such as `/terms` or
`/legal/accept` load the application (Vercel serves existing static files
first, so assets are unaffected); and sets `Cache-Control: no-store` on
`/api/*` responses at the edge in addition to the backend's own header,
plus `X-Content-Type-Options`, `X-Frame-Options` and `Referrer-Policy` on
every response. No Content Security Policy is set for the application
pages; adding one is a separate change to test.

## 8. Domain, DNS and HTTPS

1. In the Vercel project, `Settings` → `Domains`: add `upliftranetwork.com`
   and `www.upliftranetwork.com`; set `www` to redirect to the apex (or the
   reverse, but then `APP_ORIGIN` must be the `www` origin: the two must be
   the same exact string).
2. At the DNS provider, create the records Vercel shows for the two names
   (an `A` record for the apex and a `CNAME` for `www`; use the values the
   Vercel dashboard displays at the time). Keep any existing `MX`, `TXT`,
   `SPF` and `DKIM` records.
3. Vercel issues and renews the TLS certificate automatically once the
   records resolve; the Render host has its own certificate. HTTP is
   redirected to HTTPS by Vercel.
4. Resend: in the Resend dashboard, verify the sending domain used by
   `EMAIL_FROM` (the example is `mail.upliftranetwork.com`) and create the
   DNS records Resend shows (`DKIM`, `SPF`, optional `DMARC`). The backend
   refuses a sender that is not a bare ASCII address.
5. Confirm `APP_ORIGIN` on Render equals the canonical origin exactly
   (`https://upliftranetwork.com`, no trailing slash) and redeploy if it
   changed.

## 9. Owner-only environment variable checklist (Render)

Values marked `secret` are entered in the Render dashboard only; never in
this repository, a chat, a log or a ticket. `fixed` values are in
`render.yaml`.

| Variable | Value | Kind | Notes |
|---|---|---|---|
| `NODE_ENV` | `production` | fixed | required; the server never assumes a mode |
| `HOST` | `0.0.0.0` | fixed | Render's proxy must reach the listener |
| `PORT` | (provided by Render) | platform | do not set by hand |
| `APP_ORIGIN` | `https://upliftranetwork.com` | fixed | exact origin; CSRF, CORS and cookie `Secure` depend on it |
| `LOG_LEVEL` | `info` | fixed | |
| `TRUST_PROXY` | `<hop count or false>` | owner decision | section 6; required, `true` refused |
| `SHUTDOWN_TIMEOUT_MS` | `10000` | fixed | |
| `DATABASE_HOST` | `aws-1-ap-northeast-1.pooler.supabase.com` | fixed | the only approved production host |
| `DATABASE_PORT` | `5432` | fixed | Session Pooler |
| `DATABASE_NAME` | `postgres` | fixed | |
| `DATABASE_USER` | `upliftra_app.<project-ref>` | secret-adjacent | the approved reference is checked by name in `src/db/config.ts` |
| `DATABASE_PASSWORD` | `<runtime role password>` | secret | |
| `DATABASE_SSL_MODE` | `verify-full` | fixed | the only mode accepted in production |
| `DATABASE_SSL_CA_PATH` | `/etc/secrets/prod-ca-2021.crt` | fixed | Secret File of section 5.2 |
| `DATABASE_POOL_MAX` | `3` | fixed | Supabase Free plan sizing |
| `LEGAL_TERMS_VERSION` | `1.0` | owner decision | required; must equal the published version in `frontend/src/data/legalDocuments.ts`; `draft` refused |
| `LEGAL_PRIVACY_VERSION` | `1.0` | owner decision | same |
| `LEGAL_ADULT_ELIGIBILITY_VERSION` | `1.0` | owner decision | same |
| `REGISTRATION_OPEN` | `false` | fixed for launch | set to `true` only after the legal documents are published and the three versions match |
| `EMAIL_PROVIDER` | `resend` | fixed | |
| `EMAIL_FROM` | `<no-reply address on the verified Resend domain>` | owner decision | bare ASCII address |
| `RESEND_API_KEY` | `re_…` | secret | sending permission only |
| `STORAGE_PROVIDER` | `supabase` | fixed | |
| `SUPABASE_STORAGE_URL` | `https://<project-ref>.supabase.co` | owner decision | no path or trailing slash |
| `SUPABASE_STORAGE_KEY` | `sb_secret_…` | secret | project-wide secret key; rotate independently |
| `STORAGE_BUCKET` | `upliftra-user-profile-pictures` | fixed | existing private bucket |
| Secret File `prod-ca-2021.crt` | PEM of the Supabase CA | file | section 5.2 |

Vercel: no environment variables.

Note on the legal versions: with the documents still drafts, setting the
three versions to `1.0` on Render is accepted by the server, and the
frontend keeps registration closed on its own because its registry still
says `draft`; the re-acceptance form is withheld too until the registry is
published (sign-in, sign-out and password recovery are unaffected). For the beta launch sequence (publish the texts, set the
versions, then open registration) see backend/README.md, "Registration
gate".

## 10. Production smoke tests

Through the canonical origin (after section 8):

```powershell
curl.exe -sS -i https://upliftranetwork.com/api/v1/legal/requirements
```

Expected: `200`, body with `minimumAge: 18`, the three versions and
`registrationOpen: false`; headers include `Cache-Control: no-store`,
`X-Request-Id`, `Vary: Origin`, helmet's `Strict-Transport-Security` and no
`Access-Control-Allow-Origin` (no `Origin` was sent).

```powershell
curl.exe -sS -i -X POST https://upliftranetwork.com/api/v1/auth/register/start -H "Content-Type: application/json" -H "Origin: https://upliftranetwork.com" --data "{\"email\":\"smoke@example.com\"}"
```

Expected: `403` with `error.code` `REGISTRATION_CLOSED` and no e-mail
sent. The same request with `-H "Origin: https://evil.example"` must answer
`403 ORIGIN_NOT_TRUSTED`.

```powershell
curl.exe -sS -i https://upliftranetwork.com/api/v1/nothing
```

Expected: JSON `404 NOT_FOUND` from the backend (not the SPA), proving the
`/api` rewrite reached Render.

```powershell
curl.exe -sS -i https://upliftranetwork.com/terms
```

Expected: `200 text/html` (the SPA entry); in a browser `/terms`,
`/privacy`, `/cookies`, `/community-guidelines` and `/data-rights` show the
documents marked "Draft, pending approval", `/register` shows "Registration
is not open yet", and the footer links to all five documents.

On the Render host: `/health` and `/ready` as in section 5.4.

Browser checks on `https://upliftranetwork.com`: no mixed-content or
console errors on the home page; the font and the hero video load from
`/assets/` and `/hero-background.mp4`; `GET /api/v1/legal/requirements` in
the Network panel shows `cache-control: no-store`. Once a test account is
created by the owner after registration opens: the session cookie
`upliftra_session` is `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`, with
no `Domain`; `/portal` loads; sign-out clears it.

## 11. After launch

* Rotate `RESEND_API_KEY` and `SUPABASE_STORAGE_KEY` from their dashboards
  if either is ever exposed; the server reads them only at startup.
* Keep the retention runs on schedule (backend/db/maintenance/README.md).
* Any change to `APP_ORIGIN`, `TRUST_PROXY` or the legal versions is a
  redeploy; the server validates them at startup only.
