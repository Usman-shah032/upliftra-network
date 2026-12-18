-- Upliftra Network: data access / export for ONE verified account (READ ONLY).
-- Owner-executed in the Supabase SQL Editor only after the identity of the
-- requester has been verified from the registered address (see README.md).
--
-- Edit exactly one line: the address in the request CTE at the top of the
-- SELECT. The script is wrapped in an explicit transaction that always ends in
-- ROLLBACK, creates no objects, and refuses the placeholder and any address
-- that does not match exactly one account. Every exported field is named
-- explicitly (no whole-row serialisation): nothing is exported by accident
-- when a column is added later. The password hash is never exported.
-- Send the JSON result, and the picture file(s) it names (downloaded from the
-- private bucket), to the registered address only.

BEGIN;

-- Safeguard: the right database (the ten applied migrations must be present).
DO $$
BEGIN
  IF (SELECT count(*) FROM upliftra.schema_migrations) <> 10 THEN
    RAISE EXCEPTION 'export refused: this database does not hold the ten applied migrations (found %)', (SELECT count(*) FROM upliftra.schema_migrations);
  END IF;
END $$;

-- Safeguard: the placeholder must have been replaced, and exactly one account must match.
DO $$
DECLARE
  v_email text := lower(btrim('REPLACE_WITH_VERIFIED_EMAIL'));
  v_count integer;
BEGIN
  IF v_email = 'replace_with_verified_email' THEN
    RAISE EXCEPTION 'export refused: replace the placeholder with the verified e-mail address first (in both places)';
  END IF;
  SELECT count(*) INTO v_count FROM upliftra.accounts WHERE email = v_email;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'export refused: % account(s) match the address; exactly one is required', v_count;
  END IF;
END $$;

WITH request AS (
  SELECT lower(btrim('REPLACE_WITH_VERIFIED_EMAIL')) AS email
),
target AS (
  SELECT a.id FROM upliftra.accounts a JOIN request r ON a.email = r.email
)
SELECT jsonb_pretty(jsonb_build_object(
  'exported_at', now(),
  'database', current_database(),
  'account', (
    SELECT jsonb_build_object(
      'email', a.email,
      'display_name', a.display_name,
      'category', a.category,
      'status', a.status,
      'status_changed_at', a.status_changed_at,
      'email_verified_at', a.email_verified_at,
      'terms_version', a.terms_version,
      'terms_accepted_at', a.terms_accepted_at,
      'privacy_version', a.privacy_version,
      'privacy_acknowledged_at', a.privacy_acknowledged_at,
      'deletion_requested_at', a.deletion_requested_at,
      'created_at', a.created_at,
      'updated_at', a.updated_at)
    FROM upliftra.accounts a WHERE a.id = (SELECT id FROM target)
  ),
  'profile', (
    SELECT jsonb_build_object(
      'headline', p.headline,
      'about', p.about,
      'location', p.location,
      'visibility', p.visibility,
      'created_at', p.created_at,
      'updated_at', p.updated_at)
    FROM upliftra.profiles p WHERE p.account_id = (SELECT id FROM target)
  ),
  'education', (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'position', e.position, 'institution', e.institution, 'qualification', e.qualification, 'field_of_study', e.field_of_study,
      'start_year', e.start_year, 'end_year', e.end_year, 'is_current', e.is_current, 'description', e.description) ORDER BY e.position), '[]'::jsonb)
    FROM upliftra.profile_education e WHERE e.account_id = (SELECT id FROM target)
  ),
  'experience', (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'position', x.position, 'organization', x.organization, 'title', x.title, 'location', x.location,
      'start_year', x.start_year, 'start_month', x.start_month, 'end_year', x.end_year, 'end_month', x.end_month,
      'is_current', x.is_current, 'description', x.description) ORDER BY x.position), '[]'::jsonb)
    FROM upliftra.profile_experience x WHERE x.account_id = (SELECT id FROM target)
  ),
  'skills', (
    SELECT coalesce(jsonb_agg(jsonb_build_object('position', s.position, 'skill', s.skill, 'level', s.level) ORDER BY s.position), '[]'::jsonb)
    FROM upliftra.profile_skills s WHERE s.account_id = (SELECT id FROM target)
  ),
  'achievements', (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'position', c.position, 'kind', c.kind, 'title', c.title, 'issuer', c.issuer, 'issued_year', c.issued_year,
      'issued_month', c.issued_month, 'description', c.description) ORDER BY c.position), '[]'::jsonb)
    FROM upliftra.profile_achievements c WHERE c.account_id = (SELECT id FROM target)
  ),
  'profile_picture', (
    SELECT jsonb_build_object(
      'object_key', pp.object_key, 'content_type', pp.content_type, 'byte_size', pp.byte_size,
      'width', pp.width, 'height', pp.height, 'created_at', pp.created_at, 'updated_at', pp.updated_at)
    FROM upliftra.profile_pictures pp WHERE pp.account_id = (SELECT id FROM target)
  ),
  'role_requests', (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'role', r.role, 'status', r.status, 'requested_at', r.requested_at, 'decided_at', r.decided_at) ORDER BY r.requested_at), '[]'::jsonb)
    FROM upliftra.account_roles r WHERE r.account_id = (SELECT id FROM target)
  ),
  'legal_acceptances', (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'document', l.document, 'version', l.version, 'origin', l.origin, 'accepted_at', l.accepted_at) ORDER BY l.accepted_at, l.document), '[]'::jsonb)
    FROM upliftra.legal_acceptances l WHERE l.account_id = (SELECT id FROM target)
  ),
  'sessions', (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'created_at', s.created_at, 'last_seen_at', s.last_seen_at, 'expires_at', s.expires_at,
      'revoked_at', s.revoked_at, 'revoked_reason', s.revoked_reason, 'remembered', s.remembered, 'user_agent', s.user_agent) ORDER BY s.created_at), '[]'::jsonb)
    FROM upliftra.sessions s WHERE s.account_id = (SELECT id FROM target)
  ),
  'security_events', (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'event_type', ev.event_type, 'occurred_at', ev.occurred_at, 'ip', host(ev.ip)) ORDER BY ev.occurred_at), '[]'::jsonb)
    FROM upliftra.account_events ev WHERE ev.account_id = (SELECT id FROM target)
  )
)) AS export_json;

-- Read-only: nothing to keep.
ROLLBACK;
