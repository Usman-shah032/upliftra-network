# Owner-operated privacy maintenance (retention, access, export, deletion)

These scripts and procedures implement the retention commitments and the
data-rights processes described in the Privacy Policy and the Data Rights
and Account Deletion Policy. They are **owner-executed only**, in the
Supabase SQL Editor as the project owner, exactly like the migrations
(`db/migrations/`). The application's runtime role cannot run them: it holds
no `DELETE` on `accounts` or `account_events`, no `UPDATE` on
`account_events.ip`, and no `DELETE` on `legal_acceptances`, by design.
Nothing in the application performs any of this automatically, and no
member-facing self-service deletion or export exists.

Every procedure is **dry-run first** and **rollback by default**: the
read-only scripts are wrapped in a transaction that always ends in
`ROLLBACK` and create no objects; the apply scripts do their work inside
one explicit transaction and also end with `ROLLBACK;`, so running any
script as written changes nothing. The owner changes the last line of an
apply script to `COMMIT;` only after the counts shown by the transaction
match the dry run and look right. Scripts are plain SQL with no `psql`
variables, so they run unchanged in the SQL Editor. Each apply script
checks, and aborts otherwise, that it runs inside an explicit transaction,
against a database holding the ten applied migrations, with lock and
statement timeouts set.

| File | Purpose |
|---|---|
| `retention_dry_run.sql` | Read-only: counts the rows eligible under each retention threshold |
| `retention_apply.sql` | Removes and redacts them in one transaction, ending in `ROLLBACK` until the owner commits |
| `account_export.sql` | Read-only: everything held about one verified account, as JSON with an explicit field allowlist, for an access or export request |
| `account_deletion_dry_run.sql` | Read-only: what deleting one verified account would remove, the current picture object and the Storage folder to empty by hand |
| `account_deletion_apply.sql` | Deletes the account and everything that cascades from it under a row lock, records a count-only event; ends in `ROLLBACK` until the owner commits |

## Retention: thresholds, eligibility and the schedule

The approved thresholds say when a record becomes **eligible** for removal.
Removal happens only when the owner commits `retention_apply.sql`; a record
therefore remains for its threshold plus the time until the next run. The
public policies describe exactly this (eligibility plus a manual run), not a
guaranteed maximum, and state the schedule below, so the schedule must be
kept:

| Data | Eligible | Run | Where and how |
|---|---|---|---|
| Abandoned registration intents | 24 hours after expiry | **daily** | `registration_intents`: `DELETE WHERE expires_at < now() - interval '24 hours'` (a completed registration already deleted its row) |
| Expired or revoked sessions | 30 days after expiry or revocation | monthly | `sessions`: `DELETE WHERE expires_at < now() - 30 days OR revoked_at < now() - 30 days` |
| Password reset tokens | 30 days after expiry, consumption or supersession | monthly | `account_tokens`: `DELETE WHERE expires_at < … OR consumed_at < … OR superseded_at < …` |
| IP addresses on security events | 90 days after the event | monthly | `account_events.ip`: `UPDATE … SET ip = NULL WHERE ip IS NOT NULL AND occurred_at < now() - interval '90 days'` |
| Security event records | 12 months after the event | monthly | `account_events`: `DELETE WHERE occurred_at < now() - interval '12 months'` |

Daily run: `retention_dry_run.sql`, then `retention_apply.sql` with only
step 1 kept (delete steps 2 to 5 from the copy you run, or run the full
script: the other steps simply remove what is eligible). Monthly run: both
scripts in full. Keep a private note of each run date and the counts; the
policies commit to the schedule, so a missed run is a gap to record.

What the application does by itself, for context: registration intents
expire 60 minutes after issue (ceiling 2 hours); normal sessions end after
2 hours idle or 24 hours in all, remembered ones after 7 days idle or 30
days in all; password reset links expire after 30 minutes. Expiry stops the
row from being usable; only these scripts remove it.

Not covered here, and stated as such in the policies: the hosting
providers' own infrastructure logs (Vercel, Render) and the database
provider's backups (Supabase), which expire under those providers' own
schedules. Their retention periods are not known to this repository and
must be confirmed by the owner from the providers' documentation if a
figure is ever to be published.

## Data access, correction, export and deletion requests

Requests arrive at the approved contact address, upliftranetwork@gmail.com.
No request is acted on without identity verification, and no personal data
is ever sent to an address that is not the account's registered address.

1. **Receive.** Note the date received: the policies commit to completing
   the request within 30 days of that date, or sooner where the law that
   applies to the person requires it, and verification does not stop the
   clock. Acknowledge within a few days and ask for verification at once.
2. **Verify identity.** Every request must be confirmed from the e-mail
   address registered on the account:
   * If the request came from that address, reply to it (never to a
     different reply-to) asking the person to confirm the request in a
     reply. The confirming reply from the registered address is the
     verification.
   * If the request came from another address, reply only to the
     registered address with a one-time confirmation phrase chosen for
     that request; act only when the registered address replies with the
     phrase. Never confirm whether an account exists to the other address.
   * Never act on a request made on someone else's behalf without the
     registered address confirming it, and never by phone or chat. No
     identity documents are requested.
3. **Correction.** Display name, headline, about, location, visibility,
   education, experience, skills, achievements and the picture are editable
   by the member in the portal; tell them so. The e-mail address is not
   editable anywhere; a change of address is handled as a deletion plus a
   new registration, and the policies say so.
4. **Access or export.** Run `account_export.sql` with the verified address
   (entered in both places). The profile picture, if any, is the object named
   in the result, downloaded from the private Storage bucket in the Supabase
   dashboard. Put the JSON and the picture in an archive encrypted with a
   strong password (for example 7-Zip's AES-256 format), attach it to a
   reply in the verified request thread, to the registered address only, and
   send the password to the same address in a separate message. Never send
   an export before step 2 is complete, and never to any other address.
5. **Deletion.** Follow "Account deletion" below, in order. The deletion is
   not complete, and is not confirmed to the person, until the Storage
   cleanup has been checked.
6. **Record.** Keep the request and confirmation e-mails in the mailbox as
   the record of the request; nothing about the request is stored in the
   database beyond the count-only `account_deleted` event.

## Account deletion: the procedure

1. **Preview, first pass.** Run `account_deletion_dry_run.sql` with the
   verified address entered in both places and the account id left as the
   placeholder. It refuses unless exactly one account matches and prints a
   notice with that account's id.
2. **Preview, second pass.** Enter the id in both places and run it again.
   It refuses if the id does not belong to the account under that address.
   Read the summary: status, row counts per table, the current picture
   object key, the Storage folder `<account id>/`, and any registration
   intent for the address.
3. **Apply, dry.** Enter the same address and id in `account_deletion_apply.sql`
   and run it as written (it ends in `ROLLBACK`). It aborts unless: it runs
   inside an explicit transaction; the database holds the ten migrations;
   both placeholders are replaced; the address matches exactly one account
   and that account has the id; the account row can be locked `FOR UPDATE`
   within the lock timeout and still has the same address and id under the
   lock; exactly one account row is deleted; and no row remains for the
   account in any table afterwards. Compare its summary with the preview.
4. **Apply, commit.** Change the final `ROLLBACK;` to `COMMIT;` and run it
   again. In the one committed transaction it: inserts one `account_events`
   row of type `account_deleted` with `account_id`, `actor_account_id` and
   `ip` all `NULL` (a count-only record linked to nobody); deletes the
   account's own events (as subject or actor); deletes the `accounts` row,
   which cascades to `account_passwords`, `account_roles` (other accounts'
   `decided_by` becomes `NULL`), `admin_roles`, `sessions` (this is the
   revocation: a cookie for a deleted session no longer resolves),
   `account_tokens`, `profiles`, `profile_education`, `profile_experience`,
   `profile_skills`, `profile_achievements`, `profile_pictures` and
   `legal_acceptances` (all `ON DELETE CASCADE` in migrations 0002 to 0010).
   While the account row is locked, runtime inserts of dependent rows for
   this account wait on the lock and then fail, because a child insert
   takes a key-share lock on the parent row.
5. **Storage cleanup.** In the Supabase dashboard, Storage, the private
   bucket: open the folder named by the account id and delete **every
   object in it**, not only the current key. The application deletes a
   replaced or removed picture's previous object best-effort, so an earlier
   version can remain in the folder; the folder is the complete set. Then
   open the folder again (or search the bucket for the account id prefix)
   and check that nothing is left.
6. **Confirm.** Only now reply to the registered address that the account
   and its data have been deleted, and note the date in the mailbox record.

What is **not** removed, and the policies say so:

* The count-only `account_deleted` event (no identifier, no address, no IP).
* E-mail correspondence about the request in the operator's mailbox.
* Copies in the database provider's backups and entries in the hosting
  providers' infrastructure logs until those expire under the providers'
  schedules. The operator does not restore deleted accounts from backups.
* Messages already delivered through the e-mail provider.
* A registration intent for the same address, if the person started a new
  registration: it expires on its own and the daily retention run removes
  it.

Re-registration with the same address afterwards creates a new, unrelated
account.

## Daily and monthly checklist (Phase 8B.2)

Everything below is owner-run; nothing is automated. Keep a **request
register** outside the repository (a private spreadsheet: date received,
kind of request, date verified from the registered address, date completed,
what was done, e.g. "export sent", "deletion committed; Storage folder
emptied and checked") as the index to the mailbox record; the policies
promise completion within 30 days of receipt, and the register is how that
is checked.

**Daily (a few minutes)**

1. Mailbox: read upliftranetwork@gmail.com for data-rights requests,
   reports under the Community Guidelines and security notices. Enter new
   requests in the register, acknowledge them and ask for verification the
   same day (step 2 of "Data access, correction, export and deletion
   requests").
2. Deadlines: any open request received 25 or more days ago is finished
   today; the 30-day clock runs from receipt, verification included.
3. Retention, registration intents: run `retention_dry_run.sql`; if the
   first row shows eligible intents, run `retention_apply.sql` with only
   step 1 kept, as written (rollback), then with `COMMIT;`, and note the
   count and date.
4. The daily platform checks of docs/OPERATIONS.md, section 2.

**Weekly**

1. The database and Storage backups of docs/BACKUP-AND-RESTORE.md,
   sections 2 and 3, and the history query of section 2.4.
2. The dependency audit of docs/OPERATIONS.md, section 3.

**Monthly (first working day)**

1. Take a backup first (docs/BACKUP-AND-RESTORE.md, section 2.2): every
   apply run is preceded by a dump.
2. Run `retention_dry_run.sql` in full and read all five counts; then
   `retention_apply.sql` in full as written (rollback), compare, then with
   `COMMIT;`. Record the five counts and the date in the register.
3. Private Storage cleanup: run, read-only, `SELECT account_id, object_key
   FROM upliftra.profile_pictures ORDER BY account_id;` and list the
   bucket's folders in the dashboard. Delete every folder whose account id
   has no `accounts` row (a deletion whose Storage step was missed) and,
   inside each remaining folder, every object other than the current
   `object_key` (a superseded version the application's best-effort delete
   left behind). Note what was deleted.
4. Register review: every completed request has a completion date; no
   open request is older than 30 days; the mailbox still holds the
   confirmation e-mails for each.
5. Provider notices: read any subprocessor-change notice received from the
   providers (Supabase gives at least 30 days, Resend at least 14) and
   decide whether the Privacy Policy's provider list needs a new version.

**Quarterly**

1. The restore drill of docs/BACKUP-AND-RESTORE.md, section 6.
2. Re-read the providers' privacy, DPA and subprocessor pages and update
   the evidence table kept with the Phase 8B.2 report; any change that
   affects a statement in the Privacy Policy is a new published version.

## Open items the owner must settle before publication

* The Supabase project region, read from the project's settings in the
  Supabase dashboard, never inferred from the pooler hostname (Privacy
  Policy placeholder).
* Vercel: the website is confirmed to run on the **Hobby** plan. Vercel's
  data processing addendum states that it applies to Pro and Enterprise
  plans, and the Privacy Policy says so and relies on no Vercel safeguard.
  Vercel's Terms also limit Hobby to personal or non-commercial use. The
  plan eligibility and contractual review are a prerequisite for opening
  membership registration; no hosting upgrade is authorised by this note.
* Backups: the schedule in docs/BACKUP-AND-RESTORE.md, section 2.5 (the
  last four weekly dumps; pre-change dumps for ninety days; encrypted
  storage) is a proposed policy, not yet a practised one. The first verified
  backup and the isolated restore rehearsal (section 6 there) precede the
  final publication, and the bracketed owner notes in the Privacy Policy
  and the Data Rights policy are removed only then.
* Calendar reminders for the daily, weekly, monthly and quarterly items
  above.
* If a figure for infrastructure-log or e-mail-log retention is ever to be
  published, confirm it from the provider first; the policies state none.
