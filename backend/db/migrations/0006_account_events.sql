-- Upliftra Network - migration 0006_account_events
-- Version:    0006
-- Name:       account_events
-- Purpose:    Append-only security audit trail.
-- Creates:    upliftra.account_events (identity column; implicit sequence account_events_id_seq), index idx_account_events_account_time
-- Grants:     account_events INSERT only; no sequence privilege
-- Environments: database upliftra_test as upliftra_test_migrator (runtime upliftra_test_user);
--               database postgres as upliftra_migrator (runtime upliftra_app). Same bytes in both.
-- Transaction: none in this file. The owner runs it with
--   psql -X -v ON_ERROR_STOP=1 --single-transaction -v runtime_role=<role> -v checksum=<sha256> -f <this file>
--   so psql is the only transaction controller; any error aborts the whole file and nothing is recorded.
-- Variables:  runtime_role = PostgreSQL role name of the API (validated against the embedded mapping below);
--             checksum     = SHA-256 of this exact file from backend/db/migrations/journal.json, verified by the owner first.
-- Integrity:  this file never contains its own hash. Once applied anywhere it is immutable; fixes are new migrations.
-- Encoding:   UTF-8 without BOM, LF line endings, final newline (enforced by .gitattributes and the offline tests).
-- Features:   PostgreSQL 17 compatible only; no extensions, functions, triggers, RLS or non-transactional DDL.

-- ===== Preamble (byte-identical in every migration) =====================
-- psql settings repeated in the file: a forgotten -v ON_ERROR_STOP=1, or ON_ERROR_ROLLBACK from a
-- psqlrc read because -X was forgotten, must not turn a failed check into a skipped statement.
-- Both lines are psql meta-commands; any other client rejects them (and the :'variable' syntax
-- below) as a syntax error before executing anything, which is the intended fail-closed outcome.
\set ON_ERROR_STOP on
\set ON_ERROR_ROLLBACK off
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '15s';
SET LOCAL statement_timeout = '120s';
SET LOCAL upliftra.runtime_role = :'runtime_role';
SET LOCAL upliftra.checksum = :'checksum';
-- Transaction guard. SET LOCAL has no effect outside a transaction block, so the setting above is
-- absent (or reset to empty) exactly when psql runs without --single-transaction. With ON_ERROR_STOP
-- on, this raise ends the script before any DDL. It cannot distinguish --single-transaction from an
-- explicit BEGIN typed by the owner; both are transaction blocks and both are acceptable.
DO $txguard$
BEGIN
  IF coalesce(current_setting('upliftra.checksum', true), '') = '' THEN
    RAISE EXCEPTION 'migration refused: not inside a transaction block (SET LOCAL had no effect); run psql -X -v ON_ERROR_STOP=1 --single-transaction -v runtime_role=<role> -v checksum=<sha256> -f <file>';
  END IF;
END $txguard$;

-- ===== This migration =================================================
SET LOCAL upliftra.migration_version = '0006';
SET LOCAL upliftra.migration_name = 'account_events';

-- ===== Preconditions (byte-identical in every migration) ==================
-- Anonymous block: creates no function, trigger or persistent object; runs with
-- the invoker's privileges. PL/pgSQL BEGIN/END below is block syntax, not
-- transaction control. Every failure raises and therefore aborts the file.
DO $precheck$
DECLARE
  v_version      text := current_setting('upliftra.migration_version');
  v_runtime      text := current_setting('upliftra.runtime_role');
  v_checksum     text := current_setting('upliftra.checksum');
  v_migrator     text := current_user::text;
  v_database     text := current_database()::text;
  v_migrator_oid oid;
  v_runtime_oid  oid;
  v_schema_oid   oid;
  v_schema_owner oid;
BEGIN
  -- 1. Serialisation: exactly one migration at a time, never waiting for the lock.
  IF NOT pg_try_advisory_xact_lock(714300001) THEN
    RAISE EXCEPTION 'migration % refused: another session holds the upliftra migration lock', v_version;
  END IF;

  -- 2. Exact approved identity: (database, migrator role, runtime role) must be one approved row.
  IF (v_database, v_migrator, v_runtime) NOT IN (
       ('upliftra_test', 'upliftra_test_migrator', 'upliftra_test_user'),
       ('postgres', 'upliftra_migrator', 'upliftra_app')) THEN
    RAISE EXCEPTION 'migration % refused: database %, user % and runtime role % are not an approved combination',
      v_version, v_database, v_migrator, v_runtime;
  END IF;
  IF session_user::text <> v_migrator THEN
    RAISE EXCEPTION 'migration % refused: session_user % differs from current_user % (SET ROLE is not permitted)',
      v_version, session_user, v_migrator;
  END IF;
  SELECT oid INTO v_migrator_oid FROM pg_roles WHERE rolname = v_migrator;
  SELECT oid INTO v_runtime_oid  FROM pg_roles WHERE rolname = v_runtime;
  IF v_runtime_oid IS NULL THEN
    RAISE EXCEPTION 'migration % refused: runtime role % does not exist', v_version, v_runtime;
  END IF;

  -- 3. Role security properties (both roles): LOGIN, NOSUPERUSER, NOCREATEDB, NOCREATEROLE, NOREPLICATION, NOBYPASSRLS.
  IF NOT EXISTS (SELECT 1 FROM pg_roles
                 WHERE oid = v_migrator_oid AND rolcanlogin AND NOT rolsuper AND NOT rolcreatedb
                   AND NOT rolcreaterole AND NOT rolreplication AND NOT rolbypassrls) THEN
    RAISE EXCEPTION 'migration % refused: migrator role % is not LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS',
      v_version, v_migrator;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles
                 WHERE oid = v_runtime_oid AND rolcanlogin AND NOT rolsuper AND NOT rolcreatedb
                   AND NOT rolcreaterole AND NOT rolreplication AND NOT rolbypassrls) THEN
    RAISE EXCEPTION 'migration % refused: runtime role % is not LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS',
      v_version, v_runtime;
  END IF;
  -- 3b. Memberships held BY the approved roles: none at all. Every membership chain starts with a
  --     direct grant, so an empty pg_auth_members for both members excludes every indirect path too,
  --     whatever the INHERIT or SET option of the grant (PostgreSQL 16+ semantics).
  IF EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member IN (v_migrator_oid, v_runtime_oid)) THEN
    RAISE EXCEPTION 'migration % refused: % or % is a member of another role; the approved roles must hold no membership at all',
      v_version, v_migrator, v_runtime;
  END IF;
  --     Server-side resolution as a second opinion: no path of any kind (MEMBER = direct or indirect,
  --     regardless of INHERIT/SET) from either approved role to a superuser, to a role holding
  --     CREATEROLE, CREATEDB, REPLICATION or BYPASSRLS, to a predefined pg_* role, or to the other approved role.
  IF EXISTS (SELECT 1 FROM pg_roles r
             WHERE r.oid NOT IN (v_migrator_oid, v_runtime_oid)
               AND (r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolbypassrls OR r.rolname LIKE 'pg\_%')
               AND (pg_has_role(v_migrator_oid, r.oid, 'MEMBER') OR pg_has_role(v_runtime_oid, r.oid, 'MEMBER'))) THEN
    RAISE EXCEPTION 'migration % refused: % or % reaches a privileged or predefined role through role membership',
      v_version, v_migrator, v_runtime;
  END IF;
  IF pg_has_role(v_migrator_oid, v_runtime_oid, 'MEMBER') OR pg_has_role(v_runtime_oid, v_migrator_oid, 'MEMBER') THEN
    RAISE EXCEPTION 'migration % refused: % and % must not be members of each other, directly or indirectly',
      v_version, v_migrator, v_runtime;
  END IF;
  -- 3c. Memberships IN the approved roles (the other direction) are bounded, not forbidden: an
  --     administrator (SUPERUSER or CREATEROLE, including the creating role, which PostgreSQL 16+
  --     makes a member WITH ADMIN OPTION automatically) may be a member; any other role that could
  --     SET ROLE to, or inherit from, the migrator or the runtime role is an escalation path.
  IF EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.member
             WHERE m.roleid IN (v_migrator_oid, v_runtime_oid) AND NOT (r.rolsuper OR r.rolcreaterole)) THEN
    RAISE EXCEPTION 'migration % refused: a role that is neither SUPERUSER nor CREATEROLE is a member of % or %',
      v_version, v_migrator, v_runtime;
  END IF;

  -- 4. Schema existence, exact ownership and privileges.
  SELECT oid, nspowner INTO v_schema_oid, v_schema_owner FROM pg_namespace WHERE nspname = 'upliftra';
  IF v_schema_oid IS NULL THEN
    RAISE EXCEPTION 'migration % refused: schema upliftra does not exist', v_version;
  END IF;
  IF v_schema_owner <> v_migrator_oid THEN
    RAISE EXCEPTION 'migration % refused: schema upliftra is owned by %, not by %', v_version, v_schema_owner::regrole, v_migrator;
  END IF;
  IF NOT has_schema_privilege(v_migrator_oid, v_schema_oid, 'CREATE') OR NOT has_schema_privilege(v_migrator_oid, v_schema_oid, 'USAGE') THEN
    RAISE EXCEPTION 'migration % refused: % lacks CREATE or USAGE on schema upliftra', v_version, v_migrator;
  END IF;
  IF NOT has_schema_privilege(v_runtime_oid, v_schema_oid, 'USAGE') THEN
    RAISE EXCEPTION 'migration % refused: runtime role % lacks USAGE on schema upliftra', v_version, v_runtime;
  END IF;
  IF has_schema_privilege(v_runtime_oid, v_schema_oid, 'CREATE') THEN
    RAISE EXCEPTION 'migration % refused: runtime role % must not have CREATE on schema upliftra', v_version, v_runtime;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_namespace n CROSS JOIN LATERAL aclexplode(n.nspacl) a
             WHERE n.oid = v_schema_oid AND a.grantee NOT IN (v_migrator_oid, v_runtime_oid)) THEN
    RAISE EXCEPTION 'migration % refused: schema upliftra grants privileges to a role other than % and % (PUBLIC included)',
      v_version, v_migrator, v_runtime;
  END IF;

  -- 5. Default privileges: none may exist for the migrator (any schema) or for schema upliftra (any role).
  IF EXISTS (SELECT 1 FROM pg_default_acl d WHERE d.defaclrole = v_migrator_oid OR d.defaclnamespace = v_schema_oid) THEN
    RAISE EXCEPTION 'migration % refused: default privileges exist for % or for schema upliftra; review pg_default_acl before migrating',
      v_version, v_migrator;
  END IF;

  -- 6. Checksum variable format (the value itself is verified by the owner against journal.json).
  IF v_checksum !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'migration % refused: checksum variable is missing or not 64 lower-case hex characters', v_version;
  END IF;

  -- 7. Name resolution: only pg_catalog is searched; every application object below is schema-qualified.
  IF current_setting('search_path') <> 'pg_catalog' THEN
    RAISE EXCEPTION 'migration % refused: search_path is % instead of pg_catalog', v_version, current_setting('search_path');
  END IF;
END $precheck$;

-- ===== Expected history (complete prefix, with journal.json checksums) =====
DO $history$
DECLARE
  v_missing integer;
  v_extra   integer;
BEGIN
  IF to_regclass('upliftra.schema_migrations') IS NULL THEN
    RAISE EXCEPTION 'migration 0006 refused: upliftra.schema_migrations is missing; apply 0001 first';
  END IF;
  SELECT count(*) INTO v_missing
    FROM (VALUES
      ('0001', 'schema_migrations', 'b2bd2877920380e5041da23ca98e9088abc572789e88794b774fa7f3c4414428'),
      ('0002', 'accounts', '85c286632801f83c6ae090a3949414bca8abc5b0dcb6d8ee4d4610c6995db4e2'),
      ('0003', 'roles', '0db75e8b52e958c89c1f267c921773c5f02bfc60d6d9d607ed1bf6ca82fa1a36'),
      ('0004', 'sessions', '96a20cc682796c447936106df01845ac4a47b8386e9d0a587f1de3039558463c'),
      ('0005', 'account_tokens', '7673a9dee7b0118c25e903c1caa10fbbb4457d15d4de11c8db61f59b728f48c3')
    ) AS expected(version, name, checksum)
    WHERE NOT EXISTS (SELECT 1 FROM upliftra.schema_migrations m
                      WHERE m.version = expected.version AND m.name = expected.name AND m.checksum = expected.checksum);
  SELECT count(*) INTO v_extra FROM upliftra.schema_migrations m WHERE m.version NOT IN ('0001', '0002', '0003', '0004', '0005');
  IF v_missing <> 0 OR v_extra <> 0 THEN
    RAISE EXCEPTION 'migration 0006 refused: history mismatch (% expected entries missing or altered, % unexpected entries); compare upliftra.schema_migrations with journal.json',
      v_missing, v_extra;
  END IF;
  IF to_regclass('upliftra.account_events') IS NOT NULL THEN
    RAISE EXCEPTION 'migration 0006 refused: a relation it creates already exists in schema upliftra';
  END IF;
END $history$;

-- ===== Objects =============================================================
-- account_id and actor_account_id carry no foreign key on purpose: the audit trail keeps
-- its (pseudonymous, potentially linkable) identifiers for the retention window after deletion.
-- The identity column's sequence receives no runtime grant. An identity default is evaluated as a
-- NextValueExpr, which PostgreSQL documents as not requiring a privilege on the sequence, so the
-- INSERT-only runtime role is expected to succeed without one. This is NOT yet verified: the
-- owner-executed runtime INSERT test belongs to Phase 7B3-C under its own approval, and if it fails
-- the fix is a reviewed migration, never a silent sequence grant.
CREATE TABLE upliftra.account_events (
    id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
    account_id uuid,
    actor_account_id uuid,
    event_type text NOT NULL,
    ip inet,
    occurred_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT account_events_pkey PRIMARY KEY (id),
    CONSTRAINT account_events_event_type_check CHECK (event_type IN ('registered', 'registration_duplicate', 'registration_started', 'registration_resent', 'registration_rejected', 'login_succeeded', 'login_failed', 'logout', 'logout_all', 'password_reset_requested', 'password_reset_completed', 'password_changed', 'role_requested', 'role_approved', 'role_suspended', 'role_revoked', 'admin_role_granted', 'admin_role_revoked', 'account_suspended', 'account_reinstated', 'account_deactivated', 'account_reactivated', 'deletion_requested', 'deletion_cancelled', 'account_deleted'))
);
CREATE INDEX idx_account_events_account_time ON upliftra.account_events (account_id, occurred_at DESC);

-- ===== Runtime grants (least privilege; identifier quoted by psql from -v runtime_role) =====
GRANT INSERT ON upliftra.account_events TO :"runtime_role";

-- ===== Post-conditions: ownership, effective ACLs and the exact privilege matrix =====
DO $postcheck$
DECLARE
  v_runtime     text := current_setting('upliftra.runtime_role');
  v_owner_oid   oid  := (SELECT oid FROM pg_roles WHERE rolname = current_user);
  v_runtime_oid oid  := (SELECT oid FROM pg_roles WHERE rolname = current_setting('upliftra.runtime_role'));
  r record;
BEGIN
  FOR r IN SELECT c.oid, c.relname FROM pg_class c
           WHERE c.relnamespace = 'upliftra'::regnamespace AND c.relname IN ('account_events') LOOP
    IF (SELECT relowner FROM pg_class WHERE oid = r.oid) <> v_owner_oid THEN
      RAISE EXCEPTION 'postcheck: % is not owned by %', r.relname, current_user;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a
               WHERE c.oid = r.oid AND a.grantee NOT IN (v_owner_oid, v_runtime_oid)) THEN
      RAISE EXCEPTION 'postcheck: % grants a privilege to a role other than the owner and the runtime role (PUBLIC included)', r.relname;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_attribute att CROSS JOIN LATERAL aclexplode(att.attacl) a
               WHERE att.attrelid = r.oid AND att.attnum > 0 AND NOT att.attisdropped
                 AND a.grantee NOT IN (v_owner_oid, v_runtime_oid)) THEN
      RAISE EXCEPTION 'postcheck: a column of % grants a privilege to an unexpected role', r.relname;
    END IF;
    IF has_table_privilege(v_runtime, r.oid, 'TRUNCATE') OR has_table_privilege(v_runtime, r.oid, 'TRIGGER')
       OR has_table_privilege(v_runtime, r.oid, 'REFERENCES') THEN
      RAISE EXCEPTION 'postcheck: runtime role holds TRUNCATE, TRIGGER or REFERENCES on %', r.relname;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'upliftra'::regnamespace AND c.relname IN ('account_events')) <> 1 THEN
    RAISE EXCEPTION 'postcheck: expected 1 relation(s) (account_events) in schema upliftra';
  END IF;
  -- account_events
  IF has_table_privilege(v_runtime, 'upliftra.account_events', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_events must not be granted'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.account_events', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_events is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_events', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_events must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_events', 'DELETE') THEN RAISE EXCEPTION 'postcheck: runtime DELETE on account_events must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_events.id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'account_id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_events.account_id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'actor_account_id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_events.actor_account_id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'event_type', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_events.event_type must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'ip', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_events.ip must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'occurred_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_events.occurred_at must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'id', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_events.id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'account_id', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_events.account_id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'actor_account_id', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_events.actor_account_id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'event_type', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_events.event_type must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'ip', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_events.ip must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'occurred_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_events.occurred_at must not be granted'; END IF;
  IF to_regclass('upliftra.account_events_id_seq') IS NULL THEN RAISE EXCEPTION 'postcheck: identity sequence account_events_id_seq is missing'; END IF;
  IF has_sequence_privilege(v_runtime, 'upliftra.account_events_id_seq', 'USAGE') OR has_sequence_privilege(v_runtime, 'upliftra.account_events_id_seq', 'SELECT') OR has_sequence_privilege(v_runtime, 'upliftra.account_events_id_seq', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime role must hold no privilege on account_events_id_seq'; END IF;
END $postcheck$;

-- ===== History (same transaction as the schema changes and grants above) =====
INSERT INTO upliftra.schema_migrations (version, name, checksum) VALUES ('0006', 'account_events', :'checksum');

-- ===== DOWN (documentation only; owner-executed after review, never automatically) =====
--   DROP TABLE upliftra.account_events;
--   DELETE FROM upliftra.schema_migrations WHERE version = '0006';
