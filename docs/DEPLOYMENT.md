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
                     ├── /api/*  ──route + x-upliftra-edge-key──> Render web service (backend/, Node)
                     └── every other path ──> /index.html (SPA fallback)
Render web service ──verify-full TLS──> Supabase Session Pooler (PostgreSQL)
                   ──HTTPS──> Supabase Storage (private pictures bucket)
                   ──HTTPS──> Resend API (registration and reset e-mails)
```

The browser talks to one origin only. The session cookie is set and read
on `upliftranetwork.com`, the backend's CSRF check compares the `Origin`
header with `APP_ORIGIN`, and the frontend calls `/api/v1/...` with
relative paths (it reads no environment variables and has no API base URL).
The Render service also has its own `*.onrender.com` address; once edge
authentication is enforced, `/api` on it answers 403 to anything that
did not come through Vercel (section 6).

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

Configuration files: `frontend/vercel.json` (routes with the edge-key
transform, the SPA rewrite and headers including the Content Security
Policy) and `render.yaml` at the repository root (Render Blueprint). The root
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
7. Activate edge authentication in stages (section 6.2), then re-run the
   smoke tests and the identity tests (section 6.5).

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

## 6. Edge authentication, trusted client identity and direct access

Phase 8B.1 (19 December 2026) closes the direct path to the Render host
with a shared secret between Vercel and Render, and takes the client
identity from the edge instead of from `TRUST_PROXY` arithmetic. Nothing
in this section assumes how Render handles `X-Forwarded-For`; that
behaviour was never verified from Render's documentation and is not relied
on.

### 6.1 Mechanism

* `frontend/vercel.json` routes `/api/(.*)` to the Render service with a
  documented `routes` transform (`request.headers`, `op: set`) that sets
  the request header `x-upliftra-edge-key` to the Vercel environment
  variable `EDGE_SHARED_SECRET`. Vercel's documentation on restricting an
  origin to Vercel traffic is the source of this pattern; `set` replaces
  any value a visitor supplied, so a client can never choose the header,
  and the origin is told to reject a mismatch with a timing-safe
  comparison. No Routing Middleware, no dependency.
* The backend (`backend/src/middleware/edgeAuthentication.ts`, mounted on
  `/api` before the JSON parser, every router and every limiter) refuses
  a request whose header is missing, repeated, malformed or wrong with
  `403 EDGE_AUTHENTICATION_REQUIRED` when `EDGE_PROTECTION=enforce`, and
  logs the outcome but serves the request when `EDGE_PROTECTION=observe`.
  `/health` and `/ready` are outside `/api` and unaffected. The
  comparison is `timingSafeEqual` over SHA-256 digests; two secrets are
  accepted during rotation. Details: backend/README.md, "Edge
  authentication".
* Client identity: after a successful check the client address is the
  first entry of `X-Forwarded-For`, which Vercel's documentation states it
  overwrites on every forwarded request (it does not forward external
  values, to prevent spoofing). A request that did not pass the check never
  gets that identity. Every per-client limiter and every security-event
  record use this one identity (`clientKey()` and `clientIp()`), so they
  always agree. `TRUST_PROXY` stays `false` in production: with
  enforcement on, it decides nothing for `/api`, and nothing is gained by
  guessing a hop count.
* Previews: `EDGE_SHARED_SECRET` is set for the **Production** environment
  only. In a preview deployment the variable is unset, and Vercel's
  documentation states that an unset `$VAR` reference stays as the literal
  string; the backend refuses `$EDGE_SHARED_SECRET` as a mismatch (and the
  configuration parser refuses any secret starting with `$`). So once
  `enforce` is on, previews cannot reach the production API. While still
  in `observe`, they can, as today. A preview deployment is one built from
  a branch or a non-production commit and served on a unique
  `*.vercel.app` URL. The project's **production alias** (also a
  `*.vercel.app` host) is the production deployment under another name:
  it carries the Production variable and the key, so it is **not** a
  preview and must not be used to test preview isolation; on it, API
  calls reach the backend and only state-changing requests are refused
  (`403 ORIGIN_NOT_TRUSTED`, because the origin is not `APP_ORIGIN`).
* Unresolved identity: a request whose key validates but whose forwarded
  address cannot be resolved is refused in `enforce` with
  `403 EDGE_CLIENT_UNRESOLVED` and served with the un-authenticated identity
  in `observe`; it is never pooled under a shared limiter key, and it is
  logged on every occurrence (`outcome: unresolved`,
  `forwardedResolved: false`).

### 6.2 Staged activation (one push; Vercel deploys automatically, Render by hand)

Facts this sequence rests on: the frontend and backend changes land in
**one commit on `main` and one push**; the Vercel project deploys
production automatically from every push to `main`, so the `routes`
transform and the Content Security Policy go live minutes after the push;
the Render service has auto-deploy **off**, so the backend revision goes
live only when the owner deploys it from the dashboard. The backend that
is running at the moment of the push (baseline `895c5c8`) knows nothing
of the header and ignores it, so the push itself changes nothing for the
API. Registration stays closed (`REGISTRATION_OPEN=false`) throughout.
Every Render change is a redeploy (the server reads its configuration at
startup only).

**Before the push (both dashboards, no deploy yet):**

1. Generate the secret on the owner's machine: `openssl rand -hex 32`
   (64 hexadecimal characters). Never paste it into this repository, a
   chat, a ticket or a log.
2. Vercel: add `EDGE_SHARED_SECRET` with that value, **Production
   environment only**, marked sensitive. It takes effect on the next
   production deployment (the push).
3. Render: add `EDGE_PROTECTION=off` and `EDGE_SHARED_SECRET` with the
   same value. Do **not** deploy yet; the running baseline does not read
   them. `off` is mandatory here: the new revision refuses to start in
   production without a mode, and `observe` or `enforce` on the first
   deploy would be an unverified switch.

**The push:**

4. Push `main`. Vercel builds and deploys production. Watch the build log
   to the end: this is where Vercel validates `vercel.json` (section 7.3);
   a successful Vite build earlier in the same log is not that
   validation. If the deployment fails, the previous production deployment
   stays live and nothing has changed for visitors; fix and push again.
5. Once the Vercel deployment is ready: smoke tests of section 10 (the
   API is served by the baseline backend, which ignores the header, so
   everything behaves as before) and the browser console check of
   section 7.1 for the Content Security Policy.

**Render, by hand:**

6. Deploy the new backend revision on Render with `EDGE_PROTECTION=off`.
   `/ready` must be 200; the startup log must show
   `edgeProtection: "off"` and `edgeSecrets: 1` (the secret was accepted
   by shape; a paste error fails startup here, not later). No behaviour
   changes. Section 10 again.
7. **Observe.** Set `EDGE_PROTECTION=observe`, redeploy. Use the site
   (sign in with the owner's existing account, `/me`, sign out) and run
   the controlled identity tests of section 6.5 that are possible while
   the legal registry is still draft (section 6.6). In the Render logs,
   `"operation":"edge.auth"` lines must appear **only** for the
   deliberate direct-host and forged-key checks, never for traffic through
   `upliftranetwork.com`. Two kinds of line block the next step: a refusal
   outcome (`missing`, `mismatch`, …) for site traffic means Vercel is not
   sending the header on that path or method (check the variable's
   environment scope, the deployment that is live and the route match);
   `"outcome":"unresolved"` for site traffic means the key validated but no
   usable `X-Forwarded-For` arrived, and `enforce` would refuse those
   requests. Stay in `observe` until neither appears over a period of
   normal use and the section 6.5 evidence shows distinct client
   addresses.
8. **Enforce.** Set `EDGE_PROTECTION=enforce`, redeploy. Repeat section
   6.5: the direct-host checks and a preview deployment now answer 403.
9. Record the date of activation in the deployment notes outside the
   repository. The profile and picture checks of section 6.6 follow once
   the legal documents are published.

### 6.3 Rollback (explicit, never by unsetting)

`EDGE_PROTECTION=observe` or `enforce` without `EDGE_SHARED_SECRET` is a
startup failure, so protection can never fail open by a missing variable;
rollback is therefore always a mode change:

* **Site traffic refused after step 5** (403s through the domain): set
  `EDGE_PROTECTION=observe` on Render and redeploy; the site is served
  again within one deploy while the logs show which requests fail. Do not
  remove the secret.
* **Need to remove the Vercel transform** (for example to deploy an older
  frontend revision): set `EDGE_PROTECTION=off` first, then deploy the
  frontend. Reverse the order when restoring.
* `off` is the complete rollback to the pre-8B.1 behaviour; the secret may
  stay set on both platforms for the next attempt.

### 6.4 Secret rotation (zero refusals)

Vercel's documented rotation is "have your origin accept both the old and
new values, update the environment variable, redeploy, then remove the old
value from your origin". Mapped onto this backend:

1. Generate a new secret (`openssl rand -hex 32`).
2. On Render set `EDGE_SHARED_SECRET_PREVIOUS` to the **current** value
   and `EDGE_SHARED_SECRET` to the **new** value (the two must differ);
   redeploy. Both are now accepted.
3. On Vercel change `EDGE_SHARED_SECRET` (Production) to the new value and
   redeploy production.
4. Confirm from the logs that no `edge.auth` line appears for site traffic,
   then remove `EDGE_SHARED_SECRET_PREVIOUS` on Render and redeploy.

If the secret is ever exposed, rotate immediately with the same steps; a
few minutes with both values accepted is the cost of zero refusals. To
revoke without a grace period, skip `EDGE_SHARED_SECRET_PREVIOUS` and
accept that requests fail between the two redeploys (or drop to `observe`
for that window).

### 6.5 Controlled identity and rate-limit verification (owner-run)

Nothing in this repository runs these tests, and they were not run as part
of this phase. The owner runs them during `observe` and again in `enforce`,
with synthetic identities and a bounded number of requests, so that no
real member, mailbox or quota is touched. Two facts shape the procedure:

* `POST /api/v1/auth/login` is limited **per client address** (20 attempts
  per 15 minutes, `attemptsPerIp`) **and per e-mail address** (10 per 15
  minutes, `loginPerEmail`). Repeating one address therefore hits the
  per-e-mail limit first, and a `429` obtained that way proves nothing
  about client identity. Every request below uses a **different**
  synthetic address, so only the per-client limiter can answer `429`.
* A failed sign-in for an unknown address records one `account_events`
  row (`event_type = 'login_failed'`, `account_id IS NULL`) with the
  trusted client address as `ip`, sends no e-mail, and answers
  `401 INVALID_CREDENTIALS`. Those rows are the audit evidence; they fall
  under the normal retention run.

Synthetic identities: `edge-check-<n>@example.invalid` (the `.invalid`
top-level domain never resolves) with any syntactically valid password.
Record the `X-Request-Id` of every response: each one matches a Render
log line (`"requestId"`), which is the request-correlated evidence that a
given refusal or audit row belongs to a given request.

One request from network A (a desktop on the home connection), with `n`
replaced per request:

```powershell
curl.exe -sS -i -X POST https://upliftranetwork.com/api/v1/auth/login -H "Content-Type: application/json" -H "Origin: https://upliftranetwork.com" --data "{\"email\":\"edge-check-n@example.invalid\",\"password\":\"Correct-Horse-Battery-1\"}"
```

| Step | From | Requests | Expected | Proves |
|---|---|---|---|---|
| 1 | A | 20, `n` = 1…20 | `401 INVALID_CREDENTIALS` each | nothing yet; fills A's per-client window |
| 2 | A | 1, `n` = 21 | `429 RATE_LIMITED` | A's identity is one key |
| 3 | B (a phone on mobile data, Wi-Fi off) | 1, `n` = 22 | `401`, **not** `429` | B's identity differs from A's; if `429`, every visitor shares one key |
| 4 | A, adding `-H "X-Forwarded-For: 198.51.100.9"` | 1, `n` = 23 | `429` | a forged header through the site does not change A's identity; if `401`, the client chose its own key |
| 5 | A, directly against `https://upliftra-network-api.onrender.com`, with and without the forged header | 2, `n` = 24, 25 | `observe`: `401`/`429` and an `edge.auth` log line; `enforce`: `403 EDGE_AUTHENTICATION_REQUIRED` both times, no limiter reached | the direct path is refused before any limiter |
| 6 | A, direct host, with the header `x-upliftra-edge-key` set to a wrong value, and once set twice | 2 | `enforce`: `403`; log outcomes `mismatch` and `duplicate` | the key check classes |
| 7 | the latest **preview** deployment URL (not the production alias; section 6.1) | 1, `GET /api/v1/legal/requirements` | `enforce`: `403 EDGE_AUTHENTICATION_REQUIRED` | previews send the literal placeholder |
| 8 | SQL Editor, read-only | 0 | see below | audit rows carry the visitors' addresses |

Audit evidence (owner-run, read-only, in the SQL Editor; `account_id IS
NULL` and the synthetic addresses mean no member row is involved):

```sql
SELECT occurred_at, ip
FROM upliftra.account_events
WHERE event_type = 'login_failed' AND account_id IS NULL
  AND occurred_at > now() - interval '30 minutes'
ORDER BY occurred_at;
```

Expected: 20 rows for step 1 with A's public address (compare with
`https://upliftranetwork.com`'s own view of A, for example the address a
public "what is my IP" page shows on that connection), 1 row for step 3
with B's address, no row for the `429`s (refused before the service runs),
and in `observe` 1 or 2 rows for step 5 whose `ip` is the direct
connection's address or a Render-side address, which is exactly the
difference enforcement removes. If every row shows the same address, or
`NULL`, the identity is not the visitor's: do not enforce (section 6.2,
step 7). Then wait 15 minutes before any further sign-in from A, so the
window clears.

Also required before `enforce`: the key never appears in any response
header, log line or the built frontend (it is set at the edge and read
by the backend; `grep` of `dist/` for the value is by construction
negative), and a `grep` of the Render logs for the value is negative too.

### 6.6 What can be verified while the legal registry is draft

The frontend's legal registry is still marked draft and the three
`LEGAL_*_VERSION` values on Render are the owner's identifiers for the
approved documents. Until the documents are published, every member must
still accept the current versions before using member functionality, and
the frontend withholds the re-acceptance form while its registry says
draft; the backend refuses the profile routes for such a member with
`403 LEGAL_ACCEPTANCE_REQUIRED`. Nothing here bypasses that, and nothing
here changes `REGISTRATION_OPEN`.

Possible now (sections 6.5 and 10): every unauthenticated check
(`/legal/requirements`, registration closed, origin refusal, unknown
path, direct host, forged key, preview isolation, the two-network and
forged-header rate-limit tests, the Content Security Policy on the public
pages), and the signed-in checks that do not need legal compliance: sign
in with the owner's existing account, `GET /me` (it reports the
outstanding documents), sign out, password recovery to the owner's own
mailbox.

Only after the documents are published and accepted by the test account:
the profile page, the picture chooser under the Content Security Policy,
the near-5 MiB and over-5 MiB uploads of section 7.2 and the avatar
`?v=` load. Until then those remain **[pending publication]** in the
report, not failures and not skipped on purpose.

## 7. Vercel

1. `Add New` → `Project`, import the GitHub repository.
2. Root Directory: `frontend`. Framework Preset: Vite. Build Command:
   `npm run build`. Output Directory: `dist`. Install Command: `npm ci`.
   Node.js Version: 22.x.
3. Environment variables: exactly one, `EDGE_SHARED_SECRET`, Production
   environment only, sensitive (section 6.2). It is read by the `routes`
   transform at the edge; it is not a `VITE_` variable and never enters
   the bundle. Nothing else; anything prefixed `VITE_` would be public.
4. Deploy. On the production alias (`<project>.vercel.app`, the production
   deployment under another host) API reads work and sign-in posts are
   refused with `403 ORIGIN_NOT_TRUSTED` because `APP_ORIGIN` is the
   canonical domain. On a **preview** deployment (a unique URL for a
   branch or a non-production commit) the Production variable is absent,
   so once `EDGE_PROTECTION=enforce` is on every preview API call is
   refused with `403 EDGE_AUTHENTICATION_REQUIRED` (section 6.1).

`frontend/vercel.json` does four things:

* **`routes`**: `/api/(.*)` → `https://upliftra-network-api.onrender.com/api/$1`
  with the `request.headers` `set` transform for `x-upliftra-edge-key`
  (section 6). This is the documented `routes` syntax with `transforms`;
  the previous `rewrites` entry for `/api` is replaced by it so that
  `/api` is defined once. Whether `routes` may share a file with
  `rewrites` and `headers` is the subject of section 7.3.
* **`rewrites`**: every path not under `/api/` → `/index.html`, so deep
  links such as `/terms` load the application (existing static files are
  served first, so assets are unaffected).
* **`headers`** on `/api/(.*)`: `Cache-Control: no-store` at the edge in
  addition to the backend's own header.
* **`headers`** on every response: `X-Content-Type-Options: nosniff`,
  `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`,
  a `Permissions-Policy` that disables camera, microphone, geolocation,
  payment and USB, and the Content Security Policy below.

### 7.1 Content Security Policy

```
default-src 'self'; script-src 'self'; style-src 'self';
img-src 'self' data: blob:; font-src 'self'; connect-src 'self';
media-src 'self'; worker-src 'self' blob:; manifest-src 'self';
object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'
```

Why it fits the existing assets (checked against the production build of
19 December 2026): the built `index.html` has one `<script type="module">`
from `/assets/` and no inline script; styles are one `/assets/*.css` file
and the React `style` attributes that two components set, which the
browser applies through the CSSOM and CSP does not block; the Inter font
is bundled under `/assets/` (`font-src 'self'`); the favicon and hero video
are same-origin (`media-src 'self'`); avatars load from
`/api/v1/profile/me/picture?v=…` on the same origin, and the picture
chooser previews the selected file through `URL.createObjectURL`
(`blob:`), hence `img-src 'self' data: blob:` (`data:` covers any inline
SVG a stylesheet may embed). API calls are same-origin fetches
(`connect-src 'self'`). The two external links (WhatsApp, Google Forms)
are navigations, which CSP does not govern. Nothing is embedded in a
frame and nothing from a third-party origin is loaded. There is no
`report-uri`; after deploying, open the home page, `/portal` and the
profile picture chooser with the browser console open: a violation would
show as a `Content Security Policy` error there. If one appears, the
rollback is to remove the `Content-Security-Policy` entry from
`frontend/vercel.json` and redeploy; the rest of the file stands.

### 7.2 Profile picture uploads and the Vercel body limit

Vercel's documentation gives Routing Middleware a 4 MB request body
limit. The application accepts pictures up to 5 MiB
(`backend/src/db/constants.ts`, `PROFILE_PICTURE_LIMITS.maxUploadBytes`,
mirrored in `frontend/src/lib/profile/types.ts`). The limit is avoided
rather than reduced: this design uses no Routing Middleware. The `/api`
path is an external rewrite through `routes`, for which Vercel's
documentation states no request body limit; it also does not state that
there is none, so this is an owner-run check, not a proven fact:

* After activation, upload a JPEG of just under 5 MiB (for example a
  4.9 MB photo) from the profile page. Expected: `200`, the avatar updates.
  Also upload one just over 5 MiB: expected `413 PICTURE_TOO_LARGE` from
  the backend, proving the request reached it.
* If the near-5 MiB upload fails at the edge instead (a Vercel error page
  or a `413` without the backend's JSON body), the limit must be reduced
  **consistently** in one change: `maxUploadBytes` in both constants
  files, the computed "up to N MB" messages (they derive from the
  constant), `frontend/README.md` ("at most 5 MB"), the backend and
  frontend tests that use the constant, and this section. That change is
  not made pre-emptively, because nothing documented requires it.

Image validation, bounded admission (`PROFILE_PICTURE_UPLOAD`,
`PROFILE_PICTURE_PROCESSING`), the private bucket and the `no-store`
picture responses are unchanged by this phase. The upload checks need a
member who has accepted the published legal documents (section 6.6).

### 7.3 Vercel routing validation: what is verified and what is not

**Conflicting guidance.** Vercel's current `vercel.json` reference (read
19 December 2026) states that `routes` can be used alongside `rewrites`,
`redirects`, `headers`, `cleanUrls` and `trailingSlash`, and that for
common cases the higher-level properties are the recommended, more
concise form; only the route properties `handle`, `important` and
`override` are marked deprecated. Vercel's documentation for restricting
an origin to Vercel traffic uses `routes` with `transforms` as the
mechanism. Against that, Vercel's build tooling historically refused the
combination with the error "If rewrites, redirects, headers, cleanUrls or
trailingSlash are used, then routes cannot be present", and older
guidance described `routes` as the legacy form that excludes the others.
Which rule the current build pipeline applies to this project is **not
something the repository can prove**; it is decided when Vercel parses
`vercel.json` during the deployment build.

**What was verified offline, without a dependency or a deployment:**

* `frontend/vercel.json` parses as JSON and declares the schema
  `https://openapi.vercel.sh/vercel.json`.
* That schema (read in full on 19 December 2026) defines, at the top
  level, `routes`, `rewrites` and `headers` as independent properties
  with `additionalProperties: false` at the root, and contains **no**
  constraint (`not`, `oneOf`, `allOf`, `dependencies`,
  `dependentSchemas`, `if`/`then`) that makes `routes` exclusive with
  `rewrites`, `redirects`, `headers`, `cleanUrls` or `trailingSlash`. The
  only such constraints in the file concern transform internals.
* The route object is `additionalProperties: false` and lists `src`,
  `dest`, `transforms` (and `headers`, `methods`, `has`, `missing`, `env`,
  `status`, `continue`, …); this file's route uses only `src`, `dest` and
  `transforms`. The transform item requires `type` and `op`, requires
  `target` for `request.headers` and `args` for `set`, restricts a string
  `target.key` to letters, digits, hyphens and underscores
  (`x-upliftra-edge-key` complies), and allows `args` as a string and
  `env` as an array of at most 64 names: this file's transform complies
  with each rule. A deprecated alternative route shape (`handle`) exists
  in the schema; it is not used.
* Hand-checked, not machine-validated: no JSON Schema validator is
  installed in this repository and none was added.

**What a successful Vite build does not prove.** `npm run build`
(`tsc -b && vite build`) never reads `vercel.json`. It proves the
application compiles; Vercel's own validation of the routing
configuration happens afterwards, in the deployment build, and shows in
the Vercel build log for that deployment. A failed validation fails the
deployment and leaves the previous production deployment live, so the
site is not affected; it would show as a failed deployment in the Vercel
dashboard and in the owner's notification e-mail.

**Contingency if the combination is refused.** Express the SPA fallback
and the headers as `routes` too and drop `rewrites` and `headers`, in a
separate reviewed change. The documented shape of that file is: the
`/api/(.*)` route with the transform and a `headers` object for
`Cache-Control`; a second route `{ "handle": "filesystem" }` (deprecated
in the reference but still in the schema) so that existing static files
are served first; then `{ "src": "/(.*)", "dest": "/index.html" }`; and
the security headers as the `headers` object of each route. It is not
applied pre-emptively because the current reference says the present
file is valid.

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
| `TRUST_PROXY` | `false` | owner decision | required, `true` refused; with edge authentication enforced the identity comes from the edge (section 6.1) |
| `EDGE_PROTECTION` | `off` → `observe` → `enforce` | staged (section 6.2) | required; `observe`/`enforce` refuse to start without the secret |
| `EDGE_SHARED_SECRET` | `<openssl rand -hex 32>` | secret | same value as the Vercel Production variable; shape-validated at startup |
| `EDGE_SHARED_SECRET_PREVIOUS` | (unset) | secret, rotation only | section 6.4; remove after rotation |
| `EMAIL_BUDGET_PER_HOUR` / `EMAIL_BUDGET_PER_DAY` | (unset: `60` / `300`) | optional | process-wide outbound e-mail budget; see backend/README.md, "E-mail" |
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
| `REGISTRATION_CATEGORIES` | `student` | owner decision | student-first launch: `POST /register/complete` refuses any other category (`403 REGISTRATION_CATEGORY_CLOSED`) and the completion form offers students only; widen the comma-separated list when mentor or recruiter onboarding opens; existing accounts unaffected |
| `EMAIL_PROVIDER` | `resend` | fixed | |
| `EMAIL_FROM` | `<no-reply address on the verified Resend domain>` | owner decision | bare ASCII address |
| `RESEND_API_KEY` | `re_…` | secret | sending permission only |
| `STORAGE_PROVIDER` | `supabase` | fixed | |
| `SUPABASE_STORAGE_URL` | `https://<project-ref>.supabase.co` | owner decision | no path or trailing slash |
| `SUPABASE_STORAGE_KEY` | `sb_secret_…` | secret | project-wide secret key; rotate independently |
| `STORAGE_BUCKET` | `upliftra-user-profile-pictures` | fixed | existing private bucket |
| Secret File `prod-ca-2021.crt` | PEM of the Supabase CA | file | section 5.2 |

Vercel: exactly one environment variable, `EDGE_SHARED_SECRET`, Production
environment only, sensitive (section 7).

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
`/api` route reached Render with the edge key (in `enforce`, a `403
EDGE_AUTHENTICATION_REQUIRED` here would mean the key did not arrive:
section 6.3).

```powershell
curl.exe -sS -i https://upliftra-network-api.onrender.com/api/v1/legal/requirements
```

Expected in `enforce`: `403` with `error.code`
`EDGE_AUTHENTICATION_REQUIRED` (section 6.5 has the controlled identity
and rate-limit procedure; the near-5 MiB upload of section 7.2 waits for
the legal publication, section 6.6).

```powershell
curl.exe -sS -i https://upliftranetwork.com/terms
```

Expected: `200 text/html` (the SPA entry); in a browser `/terms`,
`/privacy`, `/cookies`, `/community-guidelines` and `/data-rights` show the
documents marked "Draft, pending approval", `/register` shows "Registration
is not open yet", and the footer links to all five documents.

On the Render host: `/health` and `/ready` as in section 5.4.

Browser checks on `https://upliftranetwork.com`: no mixed-content,
Content-Security-Policy or other console errors on the home page, `/portal`
and the profile picture chooser (section 7.1); the font and the hero video load from
`/assets/` and `/hero-background.mp4`; `GET /api/v1/legal/requirements` in
the Network panel shows `cache-control: no-store`. Once a test account is
created by the owner after registration opens: the session cookie
`upliftra_session` is `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`, with
no `Domain`; `/portal` loads; sign-out clears it.

## 11. After launch

* Rotate `RESEND_API_KEY` and `SUPABASE_STORAGE_KEY` from their dashboards
  if either is ever exposed; the server reads them only at startup.
* Keep the retention runs on schedule (backend/db/maintenance/README.md).
* Any change to `APP_ORIGIN`, `TRUST_PROXY`, `EDGE_PROTECTION`, the
  secrets or the legal versions is a redeploy; the server validates them
  at startup only.
* Rotate `EDGE_SHARED_SECRET` as in section 6.4; it is the only secret
  that lives on two platforms.
* Backups and restore drills: `docs/BACKUP-AND-RESTORE.md` (the Supabase
  Free plan takes no automatic daily backups, and database backups never
  include Storage objects).
* Monitoring and the dependency audit: `docs/OPERATIONS.md`.
