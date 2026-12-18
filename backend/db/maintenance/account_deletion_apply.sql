-- Upliftra Network: account deletion apply for ONE verified account.
-- Owner-executed in the Supabase SQL Editor AFTER account_deletion_dry_run.sql
-- and only for a request verified from the registered address (README.md).
--
-- Edit exactly two values, in the deletion_target definition: the verified
-- e-mail address and the confirmed account id (both from the preview). The
-- whole script is one explicit transaction that ENDS IN ROLLBACK, so running
-- it as written changes nothing. Review the summary it prints, then change
-- the final ROLLBACK to COMMIT and run it again.
--
-- Safeguards, each of which aborts the transaction when it fails:
--   1. explicit transaction (a savepoint must be possible), with lock and
--      statement timeouts so the run never hangs on a busy row;
--   2. the right database: the ten applied migrations must be present;
--   3. placeholders replaced; the address matches exactly one account AND
--      that account has the given id;
--   4. the account row is locked FOR UPDATE and revalidated after the lock
--      (address and id unchanged, exactly one row). While the row lock is
--      held, every runtime insert into a dependent table for this account
--      (sessions, tokens, profile records, pictures, acceptances) waits on
--      the row and then fails, because inserting a child row takes a
--      key-share lock on the parent row that FOR UPDATE excludes;
--   5. after the delete, no row may remain for the account in any table.
-- The deletion itself is DELETE FROM accounts; every dependent row cascades
-- (migrations 0002-0010), which is also the session revocation. After the
-- commit the owner empties the Storage folder <account id>/ by hand and only
-- then confirms the deletion (README.md).

BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- 1. Explicit transaction: a savepoint is only possible inside one.
SAVEPOINT deletion_guard;
RELEASE SAVEPOINT deletion_guard;

-- 2 and 3. Database identity and the target, defined once, read everywhere.
CREATE TEMP TABLE deletion_target ON COMMIT DROP AS
SELECT lower(btrim('REPLACE_WITH_VERIFIED_EMAIL')) AS email,
       btrim('REPLACE_WITH_ACCOUNT_ID') AS id_text,
       NULL::uuid AS id;

DO $$
DECLARE
  v_email text;
  v_id_text text;
  v_count integer;
BEGIN
  IF (SELECT count(*) FROM upliftra.schema_migrations) <> 10 THEN
    RAISE EXCEPTION 'deletion refused: this database does not hold the ten applied migrations (found %)', (SELECT count(*) FROM upliftra.schema_migrations);
  END IF;
  SELECT email, id_text INTO v_email, v_id_text FROM deletion_target;
  IF v_email = 'replace_with_verified_email' OR v_id_text = 'REPLACE_WITH_ACCOUNT_ID' THEN
    RAISE EXCEPTION 'deletion refused: replace both placeholders (verified e-mail address and confirmed account id) first';
  END IF;
  SELECT count(*) INTO v_count FROM upliftra.accounts WHERE email = v_email;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'deletion refused: % account(s) match the address; exactly one is required', v_count;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM upliftra.accounts WHERE email = v_email AND id = v_id_text::uuid) THEN
    RAISE EXCEPTION 'deletion refused: the account id does not belong to the account registered under that address';
  END IF;
  UPDATE deletion_target SET id = v_id_text::uuid;
END $$;

-- 4. Lock the account row and revalidate it under the lock.
DO $$
DECLARE
  v_target record;
  v_locked record;
BEGIN
  SELECT email, id INTO v_target FROM deletion_target;
  SELECT id, email INTO v_locked FROM upliftra.accounts WHERE id = v_target.id FOR UPDATE;
  IF v_locked.id IS NULL OR v_locked.email <> v_target.email THEN
    RAISE EXCEPTION 'deletion refused: the account changed before it could be locked';
  END IF;
  IF (SELECT count(*) FROM upliftra.accounts WHERE id = v_target.id) <> 1 THEN
    RAISE EXCEPTION 'deletion refused: exactly one account must be targeted';
  END IF;
END $$;

CREATE TEMP TABLE deletion_run (step text, rows_affected bigint) ON COMMIT DROP;

-- The picture objects to remove from Storage after the commit: the current
-- key (recorded before the row is cascaded away) and the folder, which may
-- also hold earlier versions that a replacement or removal left behind.
INSERT INTO deletion_run
SELECT 'storage: current picture object ' || coalesce(pp.object_key, '(none)'), 0
FROM deletion_target t LEFT JOIN upliftra.profile_pictures pp ON pp.account_id = t.id;
INSERT INTO deletion_run
SELECT 'storage: empty folder ' || t.id::text || '/ by hand after COMMIT', 0 FROM deletion_target t;

-- A count-only record that a deletion happened: no account id, no actor, no IP
-- (account_events.account_id has no foreign key and allows NULL; 'account_deleted'
-- is in account_events_event_type_check).
INSERT INTO upliftra.account_events (account_id, actor_account_id, event_type, ip)
VALUES (NULL, NULL, 'account_deleted', NULL);
INSERT INTO deletion_run VALUES ('account_deleted event recorded (count-only)', 1);

-- The account's own security events, as subject or as actor.
WITH removed AS (
  DELETE FROM upliftra.account_events e
  USING deletion_target t
  WHERE e.account_id = t.id OR e.actor_account_id = t.id
  RETURNING 1
)
INSERT INTO deletion_run SELECT 'account_events deleted', count(*) FROM removed;

-- The account row; every dependent row cascades: account_passwords,
-- account_roles (and decided_by -> NULL on other rows), admin_roles, sessions,
-- account_tokens, profiles, profile_education, profile_experience,
-- profile_skills, profile_achievements, profile_pictures, legal_acceptances.
WITH removed AS (
  DELETE FROM upliftra.accounts a
  USING deletion_target t
  WHERE a.id = t.id AND a.email = t.email
  RETURNING 1
)
INSERT INTO deletion_run SELECT 'accounts deleted', count(*) FROM removed;

-- 5. Nothing may remain for the account in any table.
INSERT INTO deletion_run
SELECT 'remaining rows (must be 0)',
       (SELECT count(*) FROM upliftra.accounts x, deletion_target t WHERE x.id = t.id)
     + (SELECT count(*) FROM upliftra.account_passwords x, deletion_target t WHERE x.account_id = t.id)
     + (SELECT count(*) FROM upliftra.account_roles x, deletion_target t WHERE x.account_id = t.id OR x.decided_by = t.id)
     + (SELECT count(*) FROM upliftra.admin_roles x, deletion_target t WHERE x.account_id = t.id)
     + (SELECT count(*) FROM upliftra.sessions x, deletion_target t WHERE x.account_id = t.id)
     + (SELECT count(*) FROM upliftra.account_tokens x, deletion_target t WHERE x.account_id = t.id)
     + (SELECT count(*) FROM upliftra.profiles x, deletion_target t WHERE x.account_id = t.id)
     + (SELECT count(*) FROM upliftra.profile_education x, deletion_target t WHERE x.account_id = t.id)
     + (SELECT count(*) FROM upliftra.profile_experience x, deletion_target t WHERE x.account_id = t.id)
     + (SELECT count(*) FROM upliftra.profile_skills x, deletion_target t WHERE x.account_id = t.id)
     + (SELECT count(*) FROM upliftra.profile_achievements x, deletion_target t WHERE x.account_id = t.id)
     + (SELECT count(*) FROM upliftra.profile_pictures x, deletion_target t WHERE x.account_id = t.id)
     + (SELECT count(*) FROM upliftra.legal_acceptances x, deletion_target t WHERE x.account_id = t.id)
     + (SELECT count(*) FROM upliftra.account_events x, deletion_target t WHERE x.account_id = t.id OR x.actor_account_id = t.id);

DO $$
BEGIN
  IF (SELECT rows_affected FROM deletion_run WHERE step = 'remaining rows (must be 0)') <> 0 THEN
    RAISE EXCEPTION 'deletion refused: rows remain for the account; nothing is committed';
  END IF;
  IF (SELECT rows_affected FROM deletion_run WHERE step = 'accounts deleted') <> 1 THEN
    RAISE EXCEPTION 'deletion refused: exactly one account row must have been deleted; nothing is committed';
  END IF;
END $$;

-- Review before committing.
SELECT step, rows_affected FROM deletion_run;

-- Change to COMMIT; only after reviewing the summary above. The deletion is
-- not complete, and must not be confirmed to the person, until the Storage
-- folder named above has been emptied and checked (README.md).
ROLLBACK;
