-- Upliftra Network - migration 0005_account_tokens
-- Version:    0005
-- Name:       account_tokens
-- Purpose:    Single-use account-bound tokens (password reset; hash only).
-- Creates:    upliftra.account_tokens, index idx_account_tokens_account_id, partial unique index account_tokens_one_live_per_purpose
-- Grants:     account_tokens SELECT, INSERT, DELETE, UPDATE(consumed_at, superseded_at)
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
SET LOCAL upliftra.migration_version = '0005';
SET LOCAL upliftra.migration_name = 'account_tokens';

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
    RAISE EXCEPTION 'migration 0005 refused: upliftra.schema_migrations is missing; apply 0001 first';
  END IF;
  SELECT count(*) INTO v_missing
    FROM (VALUES
      ('0001', 'schema_migrations', 'b2bd2877920380e5041da23ca98e9088abc572789e88794b774fa7f3c4414428'),
      ('0002', 'accounts', '85c286632801f83c6ae090a3949414bca8abc5b0dcb6d8ee4d4610c6995db4e2'),
      ('0003', 'roles', '0db75e8b52e958c89c1f267c921773c5f02bfc60d6d9d607ed1bf6ca82fa1a36'),
      ('0004', 'sessions', '96a20cc682796c447936106df01845ac4a47b8386e9d0a587f1de3039558463c')
    ) AS expected(version, name, checksum)
    WHERE NOT EXISTS (SELECT 1 FROM upliftra.schema_migrations m
                      WHERE m.version = expected.version AND m.name = expected.name AND m.checksum = expected.checksum);
  SELECT count(*) INTO v_extra FROM upliftra.schema_migrations m WHERE m.version NOT IN ('0001', '0002', '0003', '0004');
  IF v_missing <> 0 OR v_extra <> 0 THEN
    RAISE EXCEPTION 'migration 0005 refused: history mismatch (% expected entries missing or altered, % unexpected entries); compare upliftra.schema_migrations with journal.json',
      v_missing, v_extra;
  END IF;
  IF to_regclass('upliftra.account_tokens') IS NOT NULL THEN
    RAISE EXCEPTION 'migration 0005 refused: a relation it creates already exists in schema upliftra';
  END IF;
END $history$;

-- ===== Objects =============================================================
-- email is a snapshot of the address the token was sent to; same canonical form and collation as accounts.email.
-- Only account-bound purposes live here; registration proof is upliftra.registration_intents (migration 0007).
CREATE TABLE upliftra.account_tokens (
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    account_id uuid NOT NULL,
    purpose text NOT NULL,
    token_hash bytea NOT NULL,
    email text COLLATE "C" NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    consumed_at timestamptz,
    superseded_at timestamptz,
    CONSTRAINT account_tokens_pkey PRIMARY KEY (id),
    CONSTRAINT account_tokens_account_id_fkey FOREIGN KEY (account_id) REFERENCES upliftra.accounts (id) ON DELETE CASCADE,
    CONSTRAINT account_tokens_token_hash_key UNIQUE (token_hash),
    CONSTRAINT account_tokens_token_hash_length_check CHECK (octet_length(token_hash) = 32),
    CONSTRAINT account_tokens_purpose_check CHECK (purpose IN ('password_reset')),
    CONSTRAINT account_tokens_email_lowercase_check CHECK (email = lower(email)),
    CONSTRAINT account_tokens_email_ascii_check CHECK (email ~ '^[\x21-\x7e]+$'),
    CONSTRAINT account_tokens_email_length_check CHECK (char_length(email) BETWEEN 6 AND 254),
    CONSTRAINT account_tokens_email_shape_check CHECK (email ~ '^[^@]+@[^@]+\.[^@]+$'),
    CONSTRAINT account_tokens_expires_after_created_check CHECK (expires_at > created_at),
    CONSTRAINT account_tokens_lifetime_check CHECK (purpose = 'password_reset' AND expires_at - created_at <= interval '30 minutes'),
    CONSTRAINT account_tokens_consumed_at_check CHECK (consumed_at IS NULL OR consumed_at >= created_at),
    CONSTRAINT account_tokens_consumed_before_expiry_check CHECK (consumed_at IS NULL OR consumed_at <= expires_at),
    CONSTRAINT account_tokens_superseded_at_check CHECK (superseded_at IS NULL OR superseded_at >= created_at),
    CONSTRAINT account_tokens_single_outcome_check CHECK (consumed_at IS NULL OR superseded_at IS NULL)
);
CREATE INDEX idx_account_tokens_account_id ON upliftra.account_tokens (account_id);
-- At most one token per account and purpose that is neither consumed nor superseded.
-- An expired token still occupies this slot until it is superseded, so issuance supersedes first.
CREATE UNIQUE INDEX account_tokens_one_live_per_purpose ON upliftra.account_tokens (account_id, purpose) WHERE consumed_at IS NULL AND superseded_at IS NULL;

-- ===== Runtime grants (least privilege; identifier quoted by psql from -v runtime_role) =====
GRANT SELECT, INSERT, DELETE ON upliftra.account_tokens TO :"runtime_role";
GRANT UPDATE (consumed_at, superseded_at) ON upliftra.account_tokens TO :"runtime_role";

-- ===== Post-conditions: ownership, effective ACLs and the exact privilege matrix =====
DO $postcheck$
DECLARE
  v_runtime     text := current_setting('upliftra.runtime_role');
  v_owner_oid   oid  := (SELECT oid FROM pg_roles WHERE rolname = current_user);
  v_runtime_oid oid  := (SELECT oid FROM pg_roles WHERE rolname = current_setting('upliftra.runtime_role'));
  r record;
BEGIN
  FOR r IN SELECT c.oid, c.relname FROM pg_class c
           WHERE c.relnamespace = 'upliftra'::regnamespace AND c.relname IN ('account_tokens') LOOP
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
  IF (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'upliftra'::regnamespace AND c.relname IN ('account_tokens')) <> 1 THEN
    RAISE EXCEPTION 'postcheck: expected 1 relation(s) (account_tokens) in schema upliftra';
  END IF;
  -- account_tokens
  IF NOT has_table_privilege(v_runtime, 'upliftra.account_tokens', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_tokens is missing'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.account_tokens', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_tokens is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_tokens', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_tokens must not be granted'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.account_tokens', 'DELETE') THEN RAISE EXCEPTION 'postcheck: runtime DELETE on account_tokens is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_tokens', 'id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_tokens.id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_tokens', 'account_id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_tokens.account_id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_tokens', 'purpose', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_tokens.purpose must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_tokens', 'token_hash', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_tokens.token_hash must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_tokens', 'email', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_tokens.email must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_tokens', 'created_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_tokens.created_at must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_tokens', 'expires_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_tokens.expires_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_tokens', 'consumed_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_tokens.consumed_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_tokens', 'superseded_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_tokens.superseded_at is missing'; END IF;

END $postcheck$;

-- ===== History (same transaction as the schema changes and grants above) =====
INSERT INTO upliftra.schema_migrations (version, name, checksum) VALUES ('0005', 'account_tokens', :'checksum');

-- ===== DOWN (documentation only; owner-executed after review, never automatically) =====
--   DROP TABLE upliftra.account_tokens;
--   DELETE FROM upliftra.schema_migrations WHERE version = '0005';
