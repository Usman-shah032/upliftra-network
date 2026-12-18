-- Upliftra Network: retention dry run (READ ONLY).
-- Owner-executed in the Supabase SQL Editor. Reports how many rows are
-- ELIGIBLE under each approved retention threshold right now; nothing is
-- removed until retention_apply.sql is committed (same predicates). Changes
-- nothing. Run daily for the registration intents, monthly for everything.

SELECT 'database: ' || current_database() || ' as ' || current_user AS rule, (SELECT count(*) FROM upliftra.schema_migrations) AS rows_affected, NULL::timestamptz AS oldest, NULL::timestamptz AS newest

UNION ALL

SELECT 'registration_intents: abandoned, expired more than 24 hours ago' AS rule,
       count(*) AS rows_affected,
       min(expires_at) AS oldest,
       max(expires_at) AS newest
FROM upliftra.registration_intents
WHERE expires_at < now() - interval '24 hours'

UNION ALL

SELECT 'sessions: expired or revoked more than 30 days ago',
       count(*),
       min(least(expires_at, coalesce(revoked_at, expires_at))),
       max(least(expires_at, coalesce(revoked_at, expires_at)))
FROM upliftra.sessions
WHERE expires_at < now() - interval '30 days'
   OR revoked_at < now() - interval '30 days'

UNION ALL

SELECT 'account_tokens: expired, consumed or superseded more than 30 days ago',
       count(*),
       min(least(expires_at, coalesce(consumed_at, expires_at), coalesce(superseded_at, expires_at))),
       max(least(expires_at, coalesce(consumed_at, expires_at), coalesce(superseded_at, expires_at)))
FROM upliftra.account_tokens
WHERE expires_at < now() - interval '30 days'
   OR consumed_at < now() - interval '30 days'
   OR superseded_at < now() - interval '30 days'

UNION ALL

SELECT 'account_events: IP addresses on events older than 90 days (to be cleared)',
       count(*),
       min(occurred_at),
       max(occurred_at)
FROM upliftra.account_events
WHERE ip IS NOT NULL
  AND occurred_at < now() - interval '90 days'

UNION ALL

SELECT 'account_events: records older than 12 months (to be deleted)',
       count(*),
       min(occurred_at),
       max(occurred_at)
FROM upliftra.account_events
WHERE occurred_at < now() - interval '12 months';
