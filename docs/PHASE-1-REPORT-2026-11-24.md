# Upliftra Network — Phase 1 Report: Baseline, Git Safety & Tooling

Date: 24 November 2026
Status: **all tasks done except the commit, which waits for your approval of the plan in §1.**

---

## 1. Git safety findings and proposed commit plan

### What was inspected
- `git status`, `git diff --stat`, `git diff --cached --stat`, untracked list.
- Secrets scan over every tracked and untracked text file (patterns: api key, secret, token, password, private key blocks, AWS/OpenAI/Google key shapes). **No credentials found.** Hits were documentation text and UI labels only.
- `.env` files: none exist on disk. The only `.env.example` files in git history belong to the deleted legacy folder.
- Legacy folder `upliftra-network/`: deleted from disk; 70 files show as unstaged deletions. **Confirmed intentional** (your instruction on 12 Nov, re-confirmed in Phase 0). Nothing from it is referenced by the current code.

### Current working tree (as of this report)
| Group | Files | State |
|---|---|---|
| Legacy prototype removal | 70 under `upliftra-network/` | unstaged deletions |
| Frontend restructure (12 Nov) | 8 staged (6 deletions, 2 renames) + 9 modified + 24 new under `frontend/src` | mixed |
| Landing rebuild (12 Nov) | `components/landing/*`, `HomePage.tsx`, layout, config, data, hooks | new / modified |
| Docs and brand | `docs/AUDIT…`, `docs/CHANGES…`, `docs/PHASE-0…`, `docs/brand/upliftra-logo-original.png` | new |
| Phase 1 tooling (today) | `README.md`, `.gitignore`, `backend/.env.example`, `frontend/.env.example`, `frontend/package-lock.json`, `backend/package-lock.json`, `docs/PHASE-1-REPORT…` | new / modified |
| Tool config | `.claude/launch.json` | new |

### Files that must be preserved
Everything listed above. Nothing should be discarded, reset or cleaned. In particular: the renames of `Navbar.tsx` and `index.css` (already staged with history preserved), the resized logo (original kept in `docs/brand/`), and both lockfiles (audit fixes).

### Proposed commits (three, in this order)
Three commits keep the history readable: removal, restructure, tooling. Each is a complete, working state.

**Commit 1 — `chore: remove legacy upliftra-network prototype`**
```bash
git add -A upliftra-network
```
70 deletions. Message body: prototype superseded by `frontend/` + `backend/`; contained mock data and fake statistics that conflict with the project's no-fake-data rule.

**Commit 2 — `feat(frontend): restructure project and rebuild landing page`**
```bash
git add -A frontend/src frontend/index.html frontend/package.json docs/AUDIT-2026-11-12.md docs/CHANGES-2026-11-12-structure-and-landing.md docs/brand package.json package-lock.json .claude/launch.json
```
Includes: folder reorganisation, design tokens, self-hosted Inter, mobile navigation, 404 page, ten landing sections, optimised logo, root scripts, 12 Nov docs.

**Commit 3 — `chore: phase 1 baseline, env examples, docs and audit fixes`**
```bash
git add README.md .gitignore backend/.env.example frontend/.env.example frontend/package-lock.json backend/package-lock.json docs/PHASE-0-ANALYSIS-2026-11-24.md docs/PHASE-1-REPORT-2026-11-24.md
```
Note: `frontend/package-lock.json` carries both the 12 Nov font install and today's audit fix; it lands in commit 3 so commit 2's `package.json` and commit 3's lockfile are consistent at HEAD. If you prefer a strictly consistent lockfile per commit, say so and I will split the lockfile by hand.

Alternative if you prefer one baseline commit: `git add -A` then a single `chore: baseline – remove prototype, restructure frontend, phase 1 tooling`.

**No commit has been created. No push will ever be made by me.**

---

## 2. Files created
- `README.md` (root)
- `backend/.env.example`
- `frontend/.env.example`
- `docs/PHASE-1-REPORT-2026-11-24.md` (this file)

## 3. Files modified
- `.gitignore` (rewritten; see §7)
- `frontend/package-lock.json` (audit fix only; `package.json` unchanged today)
- `backend/package-lock.json` (audit fix only)

No application source, UI component, route, layout, landing section or `HomePage.tsx` was touched. `frontend/README.md` (Vite template text) was left as is; it is inaccurate for this project and can be replaced in a later phase if you want.

## 4. Dependencies added, removed or updated
- **Added:** none.
- **Removed:** none.
- **Updated (lockfile only, within existing semver ranges, via `npm audit fix` without `--force`):**
  - backend: `zod` 4.6.5 → 4.6.7, `body-parser` → 2.4.0, `qs` → 6.17.1 (transitive via express)
  - frontend: `zod` and `minimatch`/typescript-eslint transitive chain updated; 18 packages changed, 1 added (transitive)
- **Not updated (require approval, major versions):** `concurrently` 9 → 10, `typescript` 6 → 7 (frontend), `@types/node` 24 → 26 (frontend). Everything else is already at its wanted minor.
- **Temporary, not saved:** `@rolldown/binding-win32-x64-msvc@1.2.12` was reinstalled with `--no-save` so builds work on this machine today. See §5.

## 5. Node.js compatibility status
| Item | Value |
|---|---|
| Installed | Node 22.11.0, npm 11.6.2, managed by nvm-windows 1.2.2 (only 22.11.0 installed) |
| Required by Vite 8 | `^20.19.0 \|\| >=22.12.0` |
| Required by `@rolldown/binding-win32-x64-msvc` | `^20.19.0 \|\| >=22.12.0` |
| Declared in root `package.json` | `>=22.12.0` (frontend and backend `package.json` declare no engines) |
| Compatible? | **No.** Builds work only because the binding was force-installed. |

**Root cause of the rolldown problem (verified today):** npm treats a dependency whose `engines` range the current Node fails as a *failed optional dependency* and skips it silently. A plain `npm install` in `frontend/` on Node 22.11 removed the binding (tested). The lockfile already contains the correct binding entry, so no `package.json` change, override or extra dependency is needed. The reproducible fix is a compliant Node version; adding the binding as a hard dependency would break installs on macOS/Linux and was deliberately not done.

**Exact upgrade instructions (not executed; needs your approval):**
```bash
nvm install 22.12.0
```
```bash
nvm use 22.12.0
```
```bash
node -v
```
Then in `frontend/` run `npm install` once; the binding installs normally. Any 22.x release at or above 22.12 is fine.

**Cannot verify on this machine:** that a plain `npm install` keeps the binding on Node ≥ 22.12, because no such version is installed. I did not install one, as that modifies your Node setup. With approval I can `nvm install 22.12.0` without switching the default and test in isolation.

## 6. Security audit results
| Project | Before | After `npm audit fix` | Remaining |
|---|---|---|---|
| root | 0 | 0 | none |
| frontend | 10 (9 moderate, 1 high: zod memory exhaustion; minimatch / typescript-eslint chain) | **0** | none |
| backend | 3 (high: zod, body-parser DoS; moderate: qs) | **0** | none |

No `--force` was used, no major versions changed. Outdated majors listed in §4 were left alone.

## 7. Environment configuration
Verified actual usage: the backend reads only `process.env.PORT` (`backend/src/index.ts`). The frontend reads no environment variables (no `import.meta.env` in `src/`).

- `backend/.env.example`: `PORT=5000`, `NODE_ENV=development` (server-only). Planned-but-unused variables (`CORS_ORIGIN`, `DATABASE_URL`, `SESSION_SECRET`) are present as commented placeholders with no values, clearly marked as not read yet.
- `frontend/.env.example`: explains that every `VITE_` variable is public and must never hold secrets; `VITE_API_URL` is commented out as planned.
- `.gitignore` now excludes: `node_modules`, `.env` and `.env.*` (keeping `.env.example`), `dist`, `build`, `.next`, `coverage`, `*.tsbuildinfo`, logs (`*.log`, npm/yarn/pnpm debug logs), OS/editor files, and `.claude/settings.local.json` / `.claude/*.local.*`. Verified with `git check-ignore` for each case.
- `.claude/launch.json` stays tracked on purpose: it only tells the Claude desktop app how to start the frontend dev server, holds no secrets, and is harmless for anyone not using that app. If you prefer, add `.claude/` to `.gitignore` and the file stays local only.

## 8. Validation results (every command below was actually run)
| Check | Command | Result |
|---|---|---|
| Frontend install | `npm install` in `frontend/` | OK (and demonstrated the binding removal on Node 22.11) |
| Backend install | `npm audit fix` ran a full install in `backend/` | OK |
| Root install | `npm install` at root (12 Nov) + `npx concurrently --version` today | OK, 9.2.5 |
| Frontend lint | `npm run lint` | 0 errors |
| Frontend TypeScript | `npx tsc -b` | OK |
| Frontend production build | `npm run build` | OK, 494.9 kB JS / 74.3 kB CSS |
| Backend TypeScript | `npm run typecheck` | OK |
| Backend production build | `npm run build` → `dist/index.js` | OK |
| Backend compiled run | `PORT=5055 node dist/index.js` + `curl /health` | HTTP 200, helmet headers present |
| Backend dev entry | `PORT=5056 npx tsx src/index.ts` (what `npm run dev` runs, without watch) + `curl /health` | `{"success":true,"message":"Upliftra Network API is running."}` |
| Frontend dev server | `npm run dev --prefix frontend` via the app's launch config | Served on port 5174; homepage renders |
| Root `npm run dev` (concurrently) | **not executed** as a long-running pair on this machine; both halves were executed individually | partial |

## 9. Remaining issues
1. **Node 22.11 must be upgraded** (§5). Until then every `npm install` in `frontend/` breaks the build and the `--no-save` workaround must be repeated.
2. **Commit pending your approval** (§1).
3. `frontend/README.md` still contains the Vite template text.
4. Major-version updates available but not applied: `concurrently` 10, `typescript` 7 (frontend), `@types/node` 26 (frontend).
5. Known from Phase 0, out of Phase 1 scope: dead `/privacy` and `/terms` links in the auth layout, stale events, raw hex on secondary pages, no tests/CI.

## 10. Functionality preserved
No source file under `frontend/src` or `backend/src` was modified in Phase 1. Lint, typecheck, both builds and both runtime smoke tests pass with the same output as before the phase (frontend bundle size unchanged). The homepage renders in the dev server.

---

## Completed vs pending
**Completed:** git inspection and secrets scan; Node compatibility analysis with exact upgrade steps; rolldown root-cause analysis and verification; security audits with safe fixes (0 vulnerabilities across all three projects); `.env.example` files; `.gitignore`; root README; full validation run.

**Pending (need your decision):**
1. Approve the three-commit plan (or the single-commit alternative) so I can create the baseline commit(s).
2. Approve `nvm install 22.12.0` (and whether to `nvm use` it) so the binding problem is fixed properly and verifiable.
3. Optional: replace `frontend/README.md` template text with a short pointer to the root README.

Phase 2 will not start until you approve it.
