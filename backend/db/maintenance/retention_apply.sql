-- Upliftra Network: retention apply.
-- Owner-executed in the Supabase SQL Editor AFTER retention_dry_run.sql.
-- Everything runs in one explicit transaction and the script ENDS IN
-- ROLLBACK, so running it as written changes nothing. Review the counts it
-- prints against the dry run, then change the final ROLLBACK to COMMIT and
-- run it again. Each statement uses exactly the predicate of the dry run.
--
-- The thresholds are when a row becomes ELIGIBLE for removal; the removal
-- happens when this script is committed. Run it daily for the registration
-- intents (step 1 alone is fine: delete the other steps for a daily run) and
-- monthly for everything (README.md).
--
-- Safeguards: explicit transaction (savepoint check), lock and statement
-- timeouts, the right database (ten applied migrations), and rollback by
-- default.

BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';

SAVEPOINT retention_guard;
RELEASE SAVEPOINT retention_guard;

DO $$
BEGIN
  IF (SELECT count(*) FROM upliftra.schema_migrations) <> 10 THEN
    RAISE EXCEPTION 'retention refused: this database does not hold the ten applied migrations (found %)', (SELECT count(*) FROM upliftra.schema_migrations);
  END IF;
END $$;

CREATE TEMP TABLE retention_run (step text, rows_affected bigint) ON COMMIT DROP;

INSERT INTO retention_run VALUES ('database: ' || current_database() || ' as ' || current_user, 0);

-- 1. Abandoned registration intents: eligible 24 hours after expiry (daily).
WITH removed AS (
  DELETE FROM upliftra.registration_intents
  WHERE expires_at < now() - interval '24 hours'
  RETURNING 1
)
INSERT INTO retention_run SELECT 'registration_intents deleted', count(*) FROM removed;

-- 2. Expired or revoked sessions: eligible 30 days after expiry or revocation (monthly).
WITH removed AS (
  DELETE FROM upliftra.sessions
  WHERE expires_at < now() - interval '30 days'
     OR revoked_at < now() - interval '30 days'
  RETURNING 1
)
INSERT INTO retention_run SELECT 'sessions deleted', count(*) FROM removed;

-- 3. Password reset tokens: eligible 30 days after expiry, consumption or supersession (monthly).
WITH removed AS (
  DELETE FROM upliftra.account_tokens
  WHERE expires_at < now() - interval '30 days'
     OR consumed_at < now() - interval '30 days'
     OR superseded_at < now() - interval '30 days'
  RETURNING 1
)
INSERT INTO retention_run SELECT 'account_tokens deleted', count(*) FROM removed;

-- 4. IP addresses on security events: eligible to be cleared 90 days after the event (monthly); the record stays.
WITH cleared AS (
  UPDATE upliftra.account_events
  SET ip = NULL
  WHERE ip IS NOT NULL
    AND occurred_at < now() - interval '90 days'
  RETURNING 1
)
INSERT INTO retention_run SELECT 'account_events ip cleared', count(*) FROM cleared;

-- 5. Security event records: eligible for removal 12 months after the event (monthly).
WITH removed AS (
  DELETE FROM upliftra.account_events
  WHERE occurred_at < now() - interval '12 months'
  RETURNING 1
)
INSERT INTO retention_run SELECT 'account_events deleted', count(*) FROM removed;

-- Review these counts against the dry run before committing.
SELECT step, rows_affected FROM retention_run;

-- Change to COMMIT; only after reviewing the counts above.
ROLLBACK;
