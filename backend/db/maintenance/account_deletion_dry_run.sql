-- Upliftra Network: account deletion preview for ONE verified account (READ ONLY).
-- Owner-executed in the Supabase SQL Editor only after the identity of the
-- requester has been verified from the registered address (see README.md).
--
-- Edit exactly two values, in the request CTE AND in the guard block: the
-- verified e-mail address and the account id (read from the export, or from
-- the preview's first run with the id left as the placeholder, which lists
-- the id that matches the address). The script is wrapped in an explicit
-- transaction that always ends in ROLLBACK and creates no objects. It
-- reports what account_deletion_apply.sql would remove and the Storage
-- folder the owner must empty by hand afterwards. Changes nothing.

BEGIN;

DO $$
DECLARE
  v_email text := lower(btrim('REPLACE_WITH_VERIFIED_EMAIL'));
  v_id text := btrim('REPLACE_WITH_ACCOUNT_ID');
  v_count integer;
BEGIN
  IF (SELECT count(*) FROM upliftra.schema_migrations) <> 10 THEN
    RAISE EXCEPTION 'preview refused: this database does not hold the ten applied migrations';
  END IF;
  IF v_email = 'replace_with_verified_email' THEN
    RAISE EXCEPTION 'preview refused: replace the e-mail placeholder with the verified address first (in both places)';
  END IF;
  SELECT count(*) INTO v_count FROM upliftra.accounts WHERE email = v_email;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'preview refused: % account(s) match the address; exactly one is required', v_count;
  END IF;
  IF v_id = 'REPLACE_WITH_ACCOUNT_ID' THEN
    RAISE NOTICE 'account id for this address: % (enter it in both places, then run the preview again)', (SELECT id FROM upliftra.accounts WHERE email = v_email);
  ELSIF NOT EXISTS (SELECT 1 FROM upliftra.accounts WHERE email = v_email AND id = v_id::uuid) THEN
    RAISE EXCEPTION 'preview refused: the account id does not belong to the account registered under that address';
  END IF;
END $$;

WITH request AS (
  SELECT lower(btrim('REPLACE_WITH_VERIFIED_EMAIL')) AS email, btrim('REPLACE_WITH_ACCOUNT_ID') AS id
),
target AS (
  SELECT a.id, a.email, a.status, a.created_at, a.deletion_requested_at
  FROM upliftra.accounts a JOIN request r ON a.email = r.email
  WHERE r.id = 'REPLACE_WITH_ACCOUNT_ID' OR a.id::text = r.id
)
SELECT 'database' AS item, current_database() AS value, 'as ' || current_user AS detail
UNION ALL SELECT 'account id', t.id::text, 'status ' || t.status || ', created ' || t.created_at::text || coalesce(', deletion requested ' || t.deletion_requested_at::text, '') FROM target t
UNION ALL SELECT 'storage folder to empty by hand', t.id::text || '/', 'private bucket; every object under this folder, after the commit' FROM target t
UNION ALL SELECT 'current picture object', pp.object_key, 'earlier versions may remain under the same folder; the folder is emptied, not only this key' FROM upliftra.profile_pictures pp JOIN target t ON pp.account_id = t.id
UNION ALL SELECT 'rows: account_passwords', count(*)::text, 'cascade' FROM upliftra.account_passwords x JOIN target t ON x.account_id = t.id
UNION ALL SELECT 'rows: account_roles', count(*)::text, 'cascade' FROM upliftra.account_roles x JOIN target t ON x.account_id = t.id
UNION ALL SELECT 'rows: admin_roles', count(*)::text, 'cascade' FROM upliftra.admin_roles x JOIN target t ON x.account_id = t.id
UNION ALL SELECT 'rows: sessions', count(*)::text, 'cascade; ' || count(*) FILTER (WHERE x.revoked_at IS NULL AND x.expires_at > now())::text || ' currently live, all end with the deletion' FROM upliftra.sessions x JOIN target t ON x.account_id = t.id
UNION ALL SELECT 'rows: account_tokens', count(*)::text, 'cascade' FROM upliftra.account_tokens x JOIN target t ON x.account_id = t.id
UNION ALL SELECT 'rows: profiles', count(*)::text, 'cascade' FROM upliftra.profiles x JOIN target t ON x.account_id = t.id
UNION ALL SELECT 'rows: profile_education', count(*)::text, 'cascade' FROM upliftra.profile_education x JOIN target t ON x.account_id = t.id
UNION ALL SELECT 'rows: profile_experience', count(*)::text, 'cascade' FROM upliftra.profile_experience x JOIN target t ON x.account_id = t.id
UNION ALL SELECT 'rows: profile_skills', count(*)::text, 'cascade' FROM upliftra.profile_skills x JOIN target t ON x.account_id = t.id
UNION ALL SELECT 'rows: profile_achievements', count(*)::text, 'cascade' FROM upliftra.profile_achievements x JOIN target t ON x.account_id = t.id
UNION ALL SELECT 'rows: profile_pictures', count(*)::text, 'cascade' FROM upliftra.profile_pictures x JOIN target t ON x.account_id = t.id
UNION ALL SELECT 'rows: legal_acceptances', count(*)::text, 'cascade' FROM upliftra.legal_acceptances x JOIN target t ON x.account_id = t.id
UNION ALL SELECT 'rows: account_events (own, as subject or actor)', count(*)::text, 'deleted explicitly' FROM upliftra.account_events x JOIN target t ON x.account_id = t.id OR x.actor_account_id = t.id
UNION ALL SELECT 'rows: account_roles decided by this account', count(*)::text, 'decided_by set to NULL on other accounts'' rows' FROM upliftra.account_roles x JOIN target t ON x.decided_by = t.id
UNION ALL SELECT 'rows: registration_intents for the address', count(*)::text, 'not removed here; expires on its own and is removed by the retention run' FROM upliftra.registration_intents x JOIN target t ON x.email = t.email;

-- Read-only: nothing to keep.
ROLLBACK;
