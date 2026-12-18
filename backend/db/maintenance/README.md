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
   (entered in both places); send the JSON result to the registered address
   only. The profile picture, if any, is the object named in the result,
   downloaded from the private Storage bucket in the Supabase dashboard and
   attached to the same reply.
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

## Open items the owner must settle before publication

* The Supabase project region (Privacy Policy placeholder).
* The transfer safeguard relied on for each provider (Vercel, Render,
  Supabase, Resend), from their data processing terms (Privacy Policy
  placeholder).
* Calendar reminders for the daily and monthly runs.
* If a figure for backup or infrastructure-log retention is ever to be
  published, confirm it from the provider first; the policies currently
  state none.
