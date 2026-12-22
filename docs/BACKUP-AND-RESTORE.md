# Backup and restore (owner-run)

Prepared 19 December 2026 (Phase 8B.1). Everything here is executed by the
owner, from the owner's machine or the provider dashboards; nothing in the
application performs a backup or a restore, and no script in this
repository connects to the production database. **Do not run any restore
against the production project except in a declared incident**, and never
run a backup or restore procedure for the first time on production: drill
it on a disposable Supabase project first (section 6).

Two facts drive this document, both stated by Supabase's documentation as
the owner read it on 19 December 2026 (re-check them when the plan or the
documentation changes):

* **Free-plan projects receive no automatic daily backups.** The only
  backups that exist are the ones the owner takes.
* **Database backups never include Storage objects.** The profile pictures
  in the private bucket must be backed up separately, and a database
  restore without the matching objects leaves `profile_pictures` rows that
  point at nothing.

## 1. What must be backed up

| Asset | Where it lives | Backed up by |
|---|---|---|
| Schema and data of the `upliftra` schema (sixteen tables, indexes, constraints, the `schema_migrations` history) | PostgreSQL in the approved Supabase project | `pg_dump` (section 2) |
| Custom roles `upliftra_migrator` and `upliftra_app` and their attributes | PostgreSQL cluster (roles are cluster-wide, not in a schema dump) | `pg_dumpall --roles-only` (section 2.3), plus the role definition in `backend/db/migrations/0001_schema_migrations.sql` |
| Grants and default privileges for the runtime role (table-level and column-level, per the privilege matrix in backend/README.md) | PostgreSQL; `pg_dump` includes `GRANT` statements for the dumped objects | the schema dump (section 2.2) |
| Migration history | `upliftra.schema_migrations` rows **and** `backend/db/migrations/journal.json` with the ten files | the data dump and this Git repository |
| Profile pictures | Supabase Storage, private bucket `upliftra-user-profile-pictures`, keys `<account id>/<32 hex>.jpg` | a Storage copy (section 3) |
| Configuration and secrets | Render and Vercel environment variables, the Render Secret File (CA certificate) | the owner's password manager; never a file in this repository (section 4) |
| Application code | this Git repository | GitHub (push is owner-run) |

Not backed up, by design: sessions (members sign in again), rate-limit
counters (in memory), the e-mail queue (in memory; a member requests a new
link).

## 2. PostgreSQL

### 2.1 Connection and role

Dump through the Supabase **Session Pooler** (`aws-1-ap-northeast-1.pooler.supabase.com`,
port 5432, database `postgres`) with **verify-full TLS** and the CA
certificate already held for the backend. Use the `postgres` (owner)
role or `upliftra_migrator` for the dump: the runtime role
`upliftra_app` cannot read every table (it has no SELECT on
`schema_migrations`, for example) and must never be used. The password is
entered interactively or through `PGPASSWORD` in the same shell session
only; it is never written to a file in this repository.

```powershell
$env:PGSSLMODE = "verify-full"
$env:PGSSLROOTCERT = "<absolute path to prod-ca-2021.crt>"
```

Every command below is run from a folder **outside** this repository (for
example `D:\Users\AnusD\Backups\upliftra\<date>`), so that no dump can be
committed by accident.

The `ap-northeast-1` label in the pooler hostname is an AWS region name
(Supabase's region list maps it to Northeast Asia, Tokyo). The project's
actual region is read from the project's settings in the Supabase
dashboard and is **not** inferred from the hostname; it is an
owner-confirmation item for the Privacy Policy (Phase 8B.2).

### 2.2 Schema and data

```powershell
pg_dump "host=aws-1-ap-northeast-1.pooler.supabase.com port=5432 dbname=postgres user=postgres.<project-ref>" --schema=upliftra --format=custom --no-owner --file=upliftra-<yyyy-mm-dd>.dump
```

* `--schema=upliftra` limits the dump to the application schema; the
  Supabase-managed schemas (`auth`, `storage`, `extensions`, …) are not
  ours to restore.
* `--format=custom` gives a compressed archive that `pg_restore` can
  replay selectively (schema only, data only, one table).
* `--no-owner` is deliberate: ownership is reassigned explicitly on
  restore (section 5.2), because the restoring role may differ.
* `GRANT` statements are included by default; do **not** pass
  `--no-privileges`, or the runtime grants are lost.

Verify the archive immediately:

```powershell
pg_restore --list upliftra-<yyyy-mm-dd>.dump | Select-String "TABLE DATA" | Measure-Object
```

Expected: sixteen `TABLE DATA` entries (one per table). Also confirm that
`pg_restore --list` shows `ACL` entries for the runtime role.

### 2.3 Roles

Roles are cluster-wide, so a schema dump does not contain them:

```powershell
pg_dumpall "host=aws-1-ap-northeast-1.pooler.supabase.com port=5432 dbname=postgres user=postgres.<project-ref>" --roles-only --file=roles-<yyyy-mm-dd>.sql
```

On Supabase this file lists every role in the cluster, including
Supabase's own; only `upliftra_migrator` and `upliftra_app` are ours. The
file contains password hashes for roles that have them: treat it as a
secret (section 4). What migration 0001 asserts about both roles (they can log in and are
not superuser, not `CREATEDB`, not `CREATEROLE`, not `REPLICATION`, not
`BYPASSRLS`, and are members of no privileged role) is the definition to
restore to; backend/README.md, "Verifying the applied schema", describes
the checks; the
owner-created role statements are kept outside this repository with the
other owner material.

### 2.4 Migration history

The `schema_migrations` rows are in the data dump. Keep, with the dump,
the output of this read-only query from the SQL Editor, so a restore can
be checked against it:

```sql
SELECT version, checksum, applied_at FROM upliftra.schema_migrations ORDER BY version;
```

Expected: ten rows, 0001 to 0010, whose checksums equal the ones in
`backend/db/migrations/journal.json` at the backed-up revision (the
digest-check command in backend/README.md, "Migrations", verifies the
files against the journal). A backup whose history does not match the
journal is a backup of an unknown schema; investigate before relying on it.

### 2.5 Schedule and retention (proposed policy)

This is the **proposed** operational policy. It is not yet a practised one:
no dump has been taken as of 22 December 2026. It becomes practice at the
first verified dump and restore rehearsal (section 6), which precede the
legal publication; the Privacy Policy and the Data Rights policy describe
exactly this policy and must stay consistent with it.

Until the plan includes automatic backups: a full dump (2.2) **weekly**
and before every database change (a migration or an owner-run maintenance
script from `backend/db/maintenance/`), a roles dump (2.3) whenever a role
changes, and the history query (2.4) with each dump. Keep the last four
weekly dumps and every pre-change dump for ninety days, then delete them
with the same care as any other personal data: the dumps contain member
records. Every dump and every Storage copy (section 3) is stored
**encrypted**: on an encrypted disk, and as an archive encrypted with a
strong password held in the owner's password manager when copied off the
machine. Where the copies are kept is an owner decision recorded outside
the repository.

### 2.6 Owner actions on the current Supabase plan

Read against Supabase's pricing and backups pages on 19 December 2026;
re-check them before relying on any of this.

1. Confirm the plan and the region in the project's settings.
2. On the Free plan there are no automatic backups and no point-in-time
   recovery: the weekly dump of section 2.2 is the only database backup.
   Take the first dump, verify it (2.2 and 2.4) and rehearse the restore
   (section 6) before the legal publication and before the first retention
   or deletion run, and put the weekly dump in the calendar.
3. Supabase pauses Free projects after a week without activity. A paused
   project makes `GET /ready` answer 503 and every member request fail.
   Confirm from Supabase's definition of activity whether the readiness
   probe's queries count; if the project is ever paused, restore it from
   the dashboard, check `GET /ready`, and consider the paid plan.
4. If the project is moved to a paid plan, Supabase states daily backups
   (seven days of retention on Pro) and point-in-time recovery as a paid
   add-on. The owner's dumps remain necessary for Storage objects (never
   included in Supabase's backups on any plan) and for retention beyond the
   provider's window.
5. Install a `pg_dump`/`pg_restore` client of the same major version as
   the project's PostgreSQL (shown in the dashboard), and run the whole of
   sections 2 and 5 once on the disposable project of section 6 before the
   first production dump is relied on.
6. Decide where the dumps and the Storage copy are stored (an encrypted
   disk and an encrypted off-site copy) and record it outside the
   repository; the retention figures of section 2.5 are what the Privacy
   Policy and the Data Rights policy quote.

## 3. Storage objects (profile pictures)

The bucket is private and holds one folder per account id, each with the
current picture and possibly a superseded one. The application never
deletes an object except its own superseded version (best-effort); the
owner's deletion procedure empties a folder by hand.

Backup options, in order of preference:

1. **Supabase CLI or S3-compatible client** with the project's Storage S3
   credentials (Project Settings → Storage), syncing the whole bucket to a
   local encrypted folder:
   the bucket is small (one JPEG of at most 512 KB per member after
   processing), so a full copy each week is affordable. Record the number
   of objects copied and compare it with
   `SELECT count(*) FROM upliftra.profile_pictures;` (read-only, SQL
   Editor): the copy must hold at least that many objects (more is normal,
   because of superseded versions not yet cleaned up).
2. **Dashboard download** of each folder when the member count is small.

Store the Storage copy next to the database dump of the same day: a
restore of one without the other is inconsistent (section 5.4).

The backend's `SUPABASE_STORAGE_KEY` is a project-wide secret key and is
**not** used for backups; create separate, scoped S3 credentials for the
backup client and revoke them when they are no longer needed.

## 4. Configuration and secrets

Environment variables are the deployment, not the code. Keep an
up-to-date inventory (names and where each value is held, never the
values) and the values themselves in the owner's password manager:

* Render: every variable in `docs/DEPLOYMENT.md`, section 9, and the
  Secret File `prod-ca-2021.crt` (the Supabase CA certificate, which is
  public and can be downloaded again from the Supabase dashboard).
* Vercel: `EDGE_SHARED_SECRET` (Production).
* Supabase: the `postgres` password, the `upliftra_migrator` and
  `upliftra_app` passwords, the Storage secret key, the backup S3
  credentials.
* Resend: the API key (sending-only).

A restore that recreates the Render service needs all of them; a lost
secret is rotated, never recovered from a dump (the roles dump holds
hashes, not passwords, and the application secrets are not in the
database at all).

## 5. Restore

Only in a declared incident, and only after the drill of section 6 has
been performed on a disposable project at least once. Put the site into
maintenance first (set `EDGE_PROTECTION=enforce` and remove the Vercel
variable, or scale the Render service to zero) so that no writes arrive
during the restore.

### 5.1 Database, into an empty project (full loss)

1. Create the roles. Run the owner's role statements (section 2.3), then
   check them against migration 0001's assertions by running
   `0001_schema_migrations.sql` exactly as backend/README.md, "Migrations"
   describes (with `--single-transaction`, the runtime role and the
   journal checksum): it refuses if the roles are not as expected.
2. Restore the schema and data:

   ```powershell
   pg_restore "host=<new pooler host> port=5432 dbname=postgres user=postgres.<new-project-ref>" --schema=upliftra --no-owner --role=upliftra_migrator --exit-on-error upliftra-<yyyy-mm-dd>.dump
   ```

   `--role=upliftra_migrator` makes the restored objects owned by the
   migrator, which is what every migration asserts (every table owned by
   `upliftra_migrator`; the runtime role owns nothing).
3. Re-check grants: run the owner-run runtime-role verification
   (`npm run test:db:schema`, backend/README.md, "Verifying the applied
   schema") against the restored database, with the runtime role's
   credentials. It must pass every check of the privilege matrix. If a
   grant is missing (for example because the dump was taken with
   `--no-privileges`), re-apply the `GRANT` statements of the migration
   that created the table; they are idempotent.
4. Check the migration history: the query of section 2.4 must return the
   same ten rows as the saved output. Do **not** re-run migrations 0001 to
   0010 on a restored database; they refuse when their history row exists.
5. Point the backend at the new project: the pinned production identity
   in `backend/src/db/config.ts` (`APPROVED_PRODUCTION_PROJECT_REFS`)
   accepts only the approved project reference. A restore into a
   **different** Supabase project therefore needs a code change adding the
   new reference to that list, reviewed and approved like any other, before
   the backend can start against it. This is deliberate: the backend never
   follows a database it was not approved for.

### 5.2 Database, into the existing project (partial loss, bad maintenance run)

Prefer restoring **one table** or a set of rows into a scratch schema and
copying across with explicit SQL reviewed in the SQL Editor, rather than
replaying the whole dump over live data:

```powershell
pg_restore --schema=upliftra --table=profiles --data-only --file=profiles-only.sql upliftra-<yyyy-mm-dd>.dump
```

Review `profiles-only.sql`, change the target schema to a scratch schema
created for the purpose, run it in a transaction, reconcile, and only
then move rows. Foreign keys (`ON DELETE CASCADE` from `accounts`) mean a
table is rarely restorable in isolation; `accounts` first, then its
dependants.

### 5.3 Roles and grants only

If the roles exist but a grant was revoked by mistake: re-run the `GRANT`
and `ALTER DEFAULT PRIVILEGES` statements of the relevant migration in the
SQL Editor as the owner, inside a transaction, then run the runtime-role
verification. Never grant more than the matrix states.

### 5.4 Storage objects

Upload the Storage copy back into the private bucket **with the same
object keys** (`<account id>/<32 hex>.jpg`); the key is what
`profile_pictures.object_key` points at and the backend never rewrites
it. After the upload, compare: every `object_key` in `profile_pictures`
must exist in the bucket (read-only query, then a bucket listing). A row
whose object is missing shows as a broken avatar for that member; the
member can upload a new picture, or the owner can delete the row with a
reviewed statement.

### 5.5 After any restore

* `GET /ready` must answer 200 (it checks every table and every grant
  the runtime role needs).
* Sign in with the owner's test account; open the profile and the
  picture.
* Every member's sessions were in the restored data; **revoke them all**
  (`DELETE FROM upliftra.sessions;` as the owner, reviewed) so that no
  session issued before the incident survives it.
* Record the incident, the dump used, and the checks performed, outside
  the repository.

### 5.6 Deletions completed after the backup was taken

A restore must never bring back an account whose deletion the owner has
confirmed to the person. Before the service resumes after any restore of
data (5.1 or 5.2): read the request register (backend/db/maintenance/
README.md, checklist) for every deletion completed after the dump's
timestamp; for each, run `account_deletion_dry_run.sql` and
`account_deletion_apply.sql` again with the address from the mailbox
thread and the account id from the register, commit, and empty the
Storage folder again (section 3 copies may hold the pictures too: delete
them from the restored bucket). Only then reopen. The register therefore
records, for every completed deletion, the date and the deleted account
id, and nothing else about the person.

## 6. Restore drill (disposable project)

Once before the legal publication and then quarterly: create a throw-away
Supabase project, perform sections 5.1, 5.4 and 5.6 with the latest
backup, run the runtime-role verification and the readiness probe of a
locally built backend against it (`npm run test:db` and
`npm run test:db:schema` are the owner-run tools), record the time taken
and anything that did not work, then **delete the throw-away project**,
because it holds member data. The first rehearsal is a prerequisite of
the publication sequence (Phase 8B.2 report, section 9).
The drill is what makes the backup real; a dump that has never been
restored is a hope, not a backup.
