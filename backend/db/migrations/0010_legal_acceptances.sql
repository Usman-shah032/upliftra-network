-- Upliftra Network - migration 0010_legal_acceptances
-- Version:    0010
-- Name:       legal_acceptances
-- Purpose:    Append-only history of legal acceptances (terms, privacy policy, adult eligibility declaration) per account,
--             with the existing acceptance evidence of every account copied in as 'legacy' rows, unchanged.
-- Creates:    One table (composite primary key over account, document, version and origin) and one partial
--             unique index over account, document and version for explicit (non-legacy) acceptances.
-- Grants:     History: SELECT and column-level INSERT (append only, server-set timestamps).
--             accounts: column-level UPDATE on the four latest-accepted legal columns, for the re-acceptance transaction.
-- Environments: database upliftra_test as upliftra_test_migrator (runtime upliftra_test_user);
--               database postgres as upliftra_migrator (runtime upliftra_app). Same bytes in both.
-- Transaction: none in this file. The owner runs it with
--   psql -X -v ON_ERROR_STOP=1 --single-transaction -v runtime_role=<role> -v checksum=<sha256> -f <this file>
--   so psql is the only transaction controller; any error aborts the whole file and nothing is recorded.
-- Variables:  runtime_role = PostgreSQL role name of the API (validated against the embedded mapping below);
--             checksum     = SHA-256 of this exact file from backend/db/migrations/journal.json, verified by the owner first.
-- Integrity:  this file never contains its own hash. Once applied anywhere it is immutable; fixes are new migrations.
-- Encoding:   UTF-8 without BOM, LF line endings, final newline (enforced by .gitattributes and the offline tests).
-- Features:   PostgreSQL 17 compatible only; no extensions, functions, triggers or non-transactional DDL.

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
SET LOCAL upliftra.migration_version = '0010';
SET LOCAL upliftra.migration_name = 'legal_acceptances';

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
    RAISE EXCEPTION 'migration 0010 refused: upliftra.schema_migrations is missing; apply 0001 first';
  END IF;
  SELECT count(*) INTO v_missing
    FROM (VALUES
      ('0001', 'schema_migrations', 'b2bd2877920380e5041da23ca98e9088abc572789e88794b774fa7f3c4414428'),
      ('0002', 'accounts', '85c286632801f83c6ae090a3949414bca8abc5b0dcb6d8ee4d4610c6995db4e2'),
      ('0003', 'roles', '0db75e8b52e958c89c1f267c921773c5f02bfc60d6d9d607ed1bf6ca82fa1a36'),
      ('0004', 'sessions', '96a20cc682796c447936106df01845ac4a47b8386e9d0a587f1de3039558463c'),
      ('0005', 'account_tokens', '7673a9dee7b0118c25e903c1caa10fbbb4457d15d4de11c8db61f59b728f48c3'),
      ('0006', 'account_events', '4e8d4bfbc34b6e7eabdcca6dfdadd985b7dbd1e443ca580103df273219b65d59'),
      ('0007', 'registration_intents', 'd3b94f732efcf79568e3fb9f82f0022a7c7bcad1d149477fe0e19bbaac405273'),
      ('0008', 'profiles', '1fa821b5bb4cafeb87015a08e4cf13f812b41e763ee14f48f82c73115bb92fdd'),
      ('0009', 'profile_pictures', '5f2ade0fc598fca4e10db1e42fe5add4ff20a34cfe17117209290231b06eddff')
    ) AS expected(version, name, checksum)
    WHERE NOT EXISTS (SELECT 1 FROM upliftra.schema_migrations m
                      WHERE m.version = expected.version AND m.name = expected.name AND m.checksum = expected.checksum);
  SELECT count(*) INTO v_extra FROM upliftra.schema_migrations m WHERE m.version NOT IN ('0001', '0002', '0003', '0004', '0005', '0006', '0007', '0008', '0009');
  IF v_missing <> 0 OR v_extra <> 0 THEN
    RAISE EXCEPTION 'migration 0010 refused: history mismatch (% expected entries missing or altered, % unexpected entries); compare upliftra.schema_migrations with journal.json',
      v_missing, v_extra;
  END IF;
  IF to_regclass('upliftra.legal_acceptances') IS NOT NULL THEN
    RAISE EXCEPTION 'migration 0010 refused: a relation it creates already exists in schema upliftra';
  END IF;
END $history$;

DO $schemaguard$
DECLARE
  v_runtime     text := current_setting('upliftra.runtime_role');
  v_owner_oid   oid  := (SELECT oid FROM pg_roles WHERE rolname = current_user);
  v_runtime_oid oid  := (SELECT oid FROM pg_roles WHERE rolname = current_setting('upliftra.runtime_role'));
  r record;
BEGIN
  IF (SELECT count(*) FROM pg_class WHERE relnamespace = 'upliftra'::regnamespace AND relkind = 'r') <> 15
     OR EXISTS (SELECT 1 FROM pg_class WHERE relnamespace = 'upliftra'::regnamespace AND NOT ((relkind = 'r' AND relname IN ('schema_migrations', 'accounts', 'account_passwords', 'account_roles', 'admin_roles', 'sessions', 'account_tokens', 'account_events', 'registration_intents', 'profiles', 'profile_education', 'profile_experience', 'profile_skills', 'profile_achievements', 'profile_pictures')) OR (relkind = 'i' AND relname IN ('idx_accounts_deletion_due', 'idx_account_roles_decided_by', 'idx_sessions_account_id', 'idx_sessions_expires_at', 'idx_account_tokens_account_id', 'account_tokens_one_live_per_purpose', 'idx_account_events_account_time', 'schema_migrations_pkey', 'accounts_pkey', 'accounts_email_key', 'account_passwords_pkey', 'account_roles_pkey', 'admin_roles_pkey', 'sessions_pkey', 'sessions_token_hash_key', 'account_tokens_pkey', 'account_tokens_token_hash_key', 'account_events_pkey', 'registration_intents_pkey', 'registration_intents_email_key', 'registration_intents_token_hash_key', 'profiles_pkey', 'profile_education_pkey', 'profile_experience_pkey', 'profile_skills_pkey', 'profile_achievements_pkey', 'profile_education_position_key', 'profile_experience_position_key', 'profile_skills_position_key', 'profile_achievements_position_key', 'profile_pictures_pkey', 'profile_pictures_object_key_key')) OR (relkind = 'S' AND relname = 'account_events_id_seq'))) THEN
    RAISE EXCEPTION 'migration 0010 refused: unexpected relation set';
  END IF;
  IF (SELECT count(*) FROM pg_class WHERE relnamespace = 'upliftra'::regnamespace AND relkind = 'i') <> 32
     OR (SELECT count(*) FROM pg_class WHERE relnamespace = 'upliftra'::regnamespace AND relkind = 'S') <> 1 THEN
    RAISE EXCEPTION 'migration 0010 refused: unexpected index or sequence set';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class WHERE relnamespace = 'upliftra'::regnamespace AND (relrowsecurity OR relforcerowsecurity OR relowner <> v_owner_oid))
     OR EXISTS (SELECT 1 FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid WHERE c.relnamespace = 'upliftra'::regnamespace) THEN
    RAISE EXCEPTION 'migration 0010 refused: unexpected row security, policy or ownership';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'upliftra'::regnamespace)
     OR EXISTS (SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE c.relnamespace = 'upliftra'::regnamespace AND NOT t.tgisinternal)
     OR EXISTS (SELECT 1 FROM pg_rewrite rw JOIN pg_class c ON c.oid = rw.ev_class WHERE c.relnamespace = 'upliftra'::regnamespace) THEN
    RAISE EXCEPTION 'migration 0010 refused: unexpected routine, trigger or rule';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a WHERE c.relnamespace = 'upliftra'::regnamespace AND (a.grantee NOT IN (v_owner_oid, v_runtime_oid) OR (a.grantee = v_runtime_oid AND a.is_grantable)))
     OR EXISTS (SELECT 1 FROM pg_attribute att JOIN pg_class c ON c.oid = att.attrelid CROSS JOIN LATERAL aclexplode(att.attacl) a WHERE c.relnamespace = 'upliftra'::regnamespace AND (a.grantee NOT IN (v_owner_oid, v_runtime_oid) OR (a.grantee = v_runtime_oid AND a.is_grantable))) THEN
    RAISE EXCEPTION 'migration 0010 refused: unexpected ACL';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role') AND (has_schema_privilege(oid, 'upliftra', 'USAGE') OR has_schema_privilege(oid, 'upliftra', 'CREATE'))) THEN
    RAISE EXCEPTION 'migration 0010 refused: API role schema access';
  END IF;
  IF has_sequence_privilege(v_runtime, 'upliftra.account_events_id_seq', 'USAGE') OR has_sequence_privilege(v_runtime, 'upliftra.account_events_id_seq', 'SELECT') OR has_sequence_privilege(v_runtime, 'upliftra.account_events_id_seq', 'UPDATE') THEN
    RAISE EXCEPTION 'migration 0010 refused: runtime sequence access';
  END IF;
  IF has_table_privilege(v_runtime, 'upliftra.schema_migrations', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on schema_migrations must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.schema_migrations', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on schema_migrations must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.schema_migrations', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on schema_migrations must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.schema_migrations', 'DELETE') THEN RAISE EXCEPTION 'postcheck: runtime DELETE on schema_migrations must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.schema_migrations', 'TRUNCATE') THEN RAISE EXCEPTION 'postcheck: runtime TRUNCATE on schema_migrations must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.schema_migrations', 'TRIGGER') THEN RAISE EXCEPTION 'postcheck: runtime TRIGGER on schema_migrations must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.schema_migrations', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on schema_migrations must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.schema_migrations', 'MAINTAIN') THEN RAISE EXCEPTION 'postcheck: runtime MAINTAIN on schema_migrations must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.schema_migrations', 'version', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on schema_migrations.version must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.schema_migrations', 'version', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on schema_migrations.version must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.schema_migrations', 'version', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on schema_migrations.version must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.schema_migrations', 'version', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on schema_migrations.version must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.schema_migrations', 'name', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on schema_migrations.name must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.schema_migrations', 'name', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on schema_migrations.name must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.schema_migrations', 'name', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on schema_migrations.name must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.schema_migrations', 'name', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on schema_migrations.name must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.schema_migrations', 'checksum', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on schema_migrations.checksum must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.schema_migrations', 'checksum', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on schema_migrations.checksum must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.schema_migrations', 'checksum', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on schema_migrations.checksum must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.schema_migrations', 'checksum', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on schema_migrations.checksum must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.schema_migrations', 'applied_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on schema_migrations.applied_at must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.schema_migrations', 'applied_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on schema_migrations.applied_at must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.schema_migrations', 'applied_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on schema_migrations.applied_at must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.schema_migrations', 'applied_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on schema_migrations.applied_at must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.schema_migrations', 'applied_by', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on schema_migrations.applied_by must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.schema_migrations', 'applied_by', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on schema_migrations.applied_by must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.schema_migrations', 'applied_by', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on schema_migrations.applied_by must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.schema_migrations', 'applied_by', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on schema_migrations.applied_by must not be granted'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.accounts', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on accounts is missing'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.accounts', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on accounts is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.accounts', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on accounts must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.accounts', 'DELETE') THEN RAISE EXCEPTION 'postcheck: runtime DELETE on accounts must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.accounts', 'TRUNCATE') THEN RAISE EXCEPTION 'postcheck: runtime TRUNCATE on accounts must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.accounts', 'TRIGGER') THEN RAISE EXCEPTION 'postcheck: runtime TRIGGER on accounts must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.accounts', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on accounts must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.accounts', 'MAINTAIN') THEN RAISE EXCEPTION 'postcheck: runtime MAINTAIN on accounts must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.accounts', 'id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on accounts.id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'id', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on accounts.id is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'id', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on accounts.id is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.accounts', 'id', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on accounts.id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.accounts', 'email', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on accounts.email must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'email', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on accounts.email is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'email', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on accounts.email is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.accounts', 'email', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on accounts.email must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'display_name', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on accounts.display_name is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'display_name', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on accounts.display_name is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'display_name', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on accounts.display_name is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.accounts', 'display_name', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on accounts.display_name must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.accounts', 'category', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on accounts.category must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'category', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on accounts.category is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'category', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on accounts.category is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.accounts', 'category', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on accounts.category must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'status', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on accounts.status is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'status', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on accounts.status is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'status', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on accounts.status is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.accounts', 'status', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on accounts.status must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'status_changed_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on accounts.status_changed_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'status_changed_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on accounts.status_changed_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'status_changed_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on accounts.status_changed_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.accounts', 'status_changed_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on accounts.status_changed_at must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.accounts', 'email_verified_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on accounts.email_verified_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'email_verified_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on accounts.email_verified_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'email_verified_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on accounts.email_verified_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.accounts', 'email_verified_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on accounts.email_verified_at must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.accounts', 'terms_version', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on accounts.terms_version must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'terms_version', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on accounts.terms_version is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'terms_version', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on accounts.terms_version is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.accounts', 'terms_version', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on accounts.terms_version must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.accounts', 'terms_accepted_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on accounts.terms_accepted_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'terms_accepted_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on accounts.terms_accepted_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'terms_accepted_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on accounts.terms_accepted_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.accounts', 'terms_accepted_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on accounts.terms_accepted_at must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.accounts', 'privacy_version', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on accounts.privacy_version must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'privacy_version', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on accounts.privacy_version is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'privacy_version', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on accounts.privacy_version is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.accounts', 'privacy_version', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on accounts.privacy_version must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.accounts', 'privacy_acknowledged_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on accounts.privacy_acknowledged_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'privacy_acknowledged_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on accounts.privacy_acknowledged_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'privacy_acknowledged_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on accounts.privacy_acknowledged_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.accounts', 'privacy_acknowledged_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on accounts.privacy_acknowledged_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'deletion_requested_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on accounts.deletion_requested_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'deletion_requested_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on accounts.deletion_requested_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'deletion_requested_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on accounts.deletion_requested_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.accounts', 'deletion_requested_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on accounts.deletion_requested_at must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.accounts', 'created_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on accounts.created_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'created_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on accounts.created_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'created_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on accounts.created_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.accounts', 'created_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on accounts.created_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'updated_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on accounts.updated_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'updated_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on accounts.updated_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'updated_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on accounts.updated_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.accounts', 'updated_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on accounts.updated_at must not be granted'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.account_passwords', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_passwords is missing'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.account_passwords', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_passwords is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_passwords', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_passwords must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_passwords', 'DELETE') THEN RAISE EXCEPTION 'postcheck: runtime DELETE on account_passwords must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_passwords', 'TRUNCATE') THEN RAISE EXCEPTION 'postcheck: runtime TRUNCATE on account_passwords must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_passwords', 'TRIGGER') THEN RAISE EXCEPTION 'postcheck: runtime TRIGGER on account_passwords must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_passwords', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_passwords must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_passwords', 'MAINTAIN') THEN RAISE EXCEPTION 'postcheck: runtime MAINTAIN on account_passwords must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_passwords', 'account_id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_passwords.account_id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_passwords', 'account_id', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_passwords.account_id is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_passwords', 'account_id', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_passwords.account_id is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_passwords', 'account_id', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_passwords.account_id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_passwords', 'password_hash', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_passwords.password_hash is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_passwords', 'password_hash', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_passwords.password_hash is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_passwords', 'password_hash', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_passwords.password_hash is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_passwords', 'password_hash', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_passwords.password_hash must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_passwords', 'updated_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_passwords.updated_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_passwords', 'updated_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_passwords.updated_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_passwords', 'updated_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_passwords.updated_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_passwords', 'updated_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_passwords.updated_at must not be granted'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.account_roles', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_roles is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_roles', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_roles must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_roles', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_roles must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_roles', 'DELETE') THEN RAISE EXCEPTION 'postcheck: runtime DELETE on account_roles must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_roles', 'TRUNCATE') THEN RAISE EXCEPTION 'postcheck: runtime TRUNCATE on account_roles must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_roles', 'TRIGGER') THEN RAISE EXCEPTION 'postcheck: runtime TRIGGER on account_roles must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_roles', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_roles must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_roles', 'MAINTAIN') THEN RAISE EXCEPTION 'postcheck: runtime MAINTAIN on account_roles must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_roles', 'account_id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_roles.account_id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_roles', 'account_id', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_roles.account_id is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_roles', 'account_id', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_roles.account_id is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_roles', 'account_id', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_roles.account_id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_roles', 'role', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_roles.role must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_roles', 'role', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_roles.role is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_roles', 'role', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_roles.role is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_roles', 'role', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_roles.role must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_roles', 'status', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_roles.status must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_roles', 'status', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_roles.status must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_roles', 'status', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_roles.status is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_roles', 'status', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_roles.status must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_roles', 'requested_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_roles.requested_at must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_roles', 'requested_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_roles.requested_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_roles', 'requested_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_roles.requested_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_roles', 'requested_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_roles.requested_at must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_roles', 'decided_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_roles.decided_at must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_roles', 'decided_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_roles.decided_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_roles', 'decided_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_roles.decided_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_roles', 'decided_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_roles.decided_at must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_roles', 'decided_by', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_roles.decided_by must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_roles', 'decided_by', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_roles.decided_by must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_roles', 'decided_by', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_roles.decided_by is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_roles', 'decided_by', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_roles.decided_by must not be granted'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.admin_roles', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on admin_roles is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.admin_roles', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on admin_roles must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.admin_roles', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on admin_roles must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.admin_roles', 'DELETE') THEN RAISE EXCEPTION 'postcheck: runtime DELETE on admin_roles must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.admin_roles', 'TRUNCATE') THEN RAISE EXCEPTION 'postcheck: runtime TRUNCATE on admin_roles must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.admin_roles', 'TRIGGER') THEN RAISE EXCEPTION 'postcheck: runtime TRIGGER on admin_roles must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.admin_roles', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on admin_roles must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.admin_roles', 'MAINTAIN') THEN RAISE EXCEPTION 'postcheck: runtime MAINTAIN on admin_roles must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.admin_roles', 'account_id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on admin_roles.account_id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.admin_roles', 'account_id', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on admin_roles.account_id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.admin_roles', 'account_id', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on admin_roles.account_id is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.admin_roles', 'account_id', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on admin_roles.account_id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.admin_roles', 'role', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on admin_roles.role must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.admin_roles', 'role', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on admin_roles.role must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.admin_roles', 'role', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on admin_roles.role is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.admin_roles', 'role', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on admin_roles.role must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.admin_roles', 'granted_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on admin_roles.granted_at must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.admin_roles', 'granted_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on admin_roles.granted_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.admin_roles', 'granted_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on admin_roles.granted_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.admin_roles', 'granted_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on admin_roles.granted_at must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.admin_roles', 'revoked_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on admin_roles.revoked_at must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.admin_roles', 'revoked_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on admin_roles.revoked_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.admin_roles', 'revoked_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on admin_roles.revoked_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.admin_roles', 'revoked_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on admin_roles.revoked_at must not be granted'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.sessions', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on sessions is missing'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.sessions', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on sessions is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.sessions', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on sessions must not be granted'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.sessions', 'DELETE') THEN RAISE EXCEPTION 'postcheck: runtime DELETE on sessions is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.sessions', 'TRUNCATE') THEN RAISE EXCEPTION 'postcheck: runtime TRUNCATE on sessions must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.sessions', 'TRIGGER') THEN RAISE EXCEPTION 'postcheck: runtime TRIGGER on sessions must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.sessions', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on sessions must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.sessions', 'MAINTAIN') THEN RAISE EXCEPTION 'postcheck: runtime MAINTAIN on sessions must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.sessions', 'id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on sessions.id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.sessions', 'id', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on sessions.id is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.sessions', 'id', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on sessions.id is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.sessions', 'id', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on sessions.id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.sessions', 'account_id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on sessions.account_id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.sessions', 'account_id', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on sessions.account_id is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.sessions', 'account_id', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on sessions.account_id is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.sessions', 'account_id', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on sessions.account_id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.sessions', 'token_hash', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on sessions.token_hash must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.sessions', 'token_hash', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on sessions.token_hash is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.sessions', 'token_hash', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on sessions.token_hash is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.sessions', 'token_hash', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on sessions.token_hash must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.sessions', 'remembered', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on sessions.remembered must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.sessions', 'remembered', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on sessions.remembered is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.sessions', 'remembered', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on sessions.remembered is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.sessions', 'remembered', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on sessions.remembered must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.sessions', 'created_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on sessions.created_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.sessions', 'created_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on sessions.created_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.sessions', 'created_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on sessions.created_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.sessions', 'created_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on sessions.created_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.sessions', 'last_seen_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on sessions.last_seen_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.sessions', 'last_seen_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on sessions.last_seen_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.sessions', 'last_seen_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on sessions.last_seen_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.sessions', 'last_seen_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on sessions.last_seen_at must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.sessions', 'expires_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on sessions.expires_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.sessions', 'expires_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on sessions.expires_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.sessions', 'expires_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on sessions.expires_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.sessions', 'expires_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on sessions.expires_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.sessions', 'revoked_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on sessions.revoked_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.sessions', 'revoked_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on sessions.revoked_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.sessions', 'revoked_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on sessions.revoked_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.sessions', 'revoked_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on sessions.revoked_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.sessions', 'revoked_reason', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on sessions.revoked_reason is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.sessions', 'revoked_reason', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on sessions.revoked_reason is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.sessions', 'revoked_reason', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on sessions.revoked_reason is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.sessions', 'revoked_reason', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on sessions.revoked_reason must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.sessions', 'user_agent', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on sessions.user_agent must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.sessions', 'user_agent', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on sessions.user_agent is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.sessions', 'user_agent', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on sessions.user_agent is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.sessions', 'user_agent', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on sessions.user_agent must not be granted'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.account_tokens', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_tokens is missing'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.account_tokens', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_tokens is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_tokens', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_tokens must not be granted'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.account_tokens', 'DELETE') THEN RAISE EXCEPTION 'postcheck: runtime DELETE on account_tokens is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_tokens', 'TRUNCATE') THEN RAISE EXCEPTION 'postcheck: runtime TRUNCATE on account_tokens must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_tokens', 'TRIGGER') THEN RAISE EXCEPTION 'postcheck: runtime TRIGGER on account_tokens must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_tokens', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_tokens must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_tokens', 'MAINTAIN') THEN RAISE EXCEPTION 'postcheck: runtime MAINTAIN on account_tokens must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_tokens', 'id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_tokens.id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_tokens', 'id', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_tokens.id is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_tokens', 'id', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_tokens.id is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_tokens', 'id', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_tokens.id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_tokens', 'account_id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_tokens.account_id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_tokens', 'account_id', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_tokens.account_id is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_tokens', 'account_id', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_tokens.account_id is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_tokens', 'account_id', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_tokens.account_id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_tokens', 'purpose', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_tokens.purpose must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_tokens', 'purpose', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_tokens.purpose is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_tokens', 'purpose', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_tokens.purpose is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_tokens', 'purpose', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_tokens.purpose must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_tokens', 'token_hash', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_tokens.token_hash must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_tokens', 'token_hash', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_tokens.token_hash is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_tokens', 'token_hash', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_tokens.token_hash is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_tokens', 'token_hash', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_tokens.token_hash must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_tokens', 'email', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_tokens.email must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_tokens', 'email', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_tokens.email is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_tokens', 'email', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_tokens.email is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_tokens', 'email', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_tokens.email must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_tokens', 'created_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_tokens.created_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_tokens', 'created_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_tokens.created_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_tokens', 'created_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_tokens.created_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_tokens', 'created_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_tokens.created_at must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_tokens', 'expires_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_tokens.expires_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_tokens', 'expires_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_tokens.expires_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_tokens', 'expires_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_tokens.expires_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_tokens', 'expires_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_tokens.expires_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_tokens', 'consumed_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_tokens.consumed_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_tokens', 'consumed_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_tokens.consumed_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_tokens', 'consumed_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_tokens.consumed_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_tokens', 'consumed_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_tokens.consumed_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_tokens', 'superseded_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_tokens.superseded_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_tokens', 'superseded_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_tokens.superseded_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_tokens', 'superseded_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_tokens.superseded_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_tokens', 'superseded_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_tokens.superseded_at must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_events', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_events must not be granted'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.account_events', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_events is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_events', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_events must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_events', 'DELETE') THEN RAISE EXCEPTION 'postcheck: runtime DELETE on account_events must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_events', 'TRUNCATE') THEN RAISE EXCEPTION 'postcheck: runtime TRUNCATE on account_events must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_events', 'TRIGGER') THEN RAISE EXCEPTION 'postcheck: runtime TRIGGER on account_events must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_events', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_events must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_events', 'MAINTAIN') THEN RAISE EXCEPTION 'postcheck: runtime MAINTAIN on account_events must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_events.id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_events', 'id', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_events.id is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'id', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_events.id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'id', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_events.id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'account_id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_events.account_id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_events', 'account_id', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_events.account_id is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'account_id', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_events.account_id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'account_id', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_events.account_id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'actor_account_id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_events.actor_account_id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_events', 'actor_account_id', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_events.actor_account_id is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'actor_account_id', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_events.actor_account_id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'actor_account_id', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_events.actor_account_id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'event_type', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_events.event_type must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_events', 'event_type', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_events.event_type is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'event_type', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_events.event_type must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'event_type', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_events.event_type must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'ip', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_events.ip must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_events', 'ip', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_events.ip is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'ip', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_events.ip must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'ip', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_events.ip must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'occurred_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_events.occurred_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_events', 'occurred_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_events.occurred_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'occurred_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_events.occurred_at must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'occurred_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_events.occurred_at must not be granted'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.registration_intents', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on registration_intents is missing'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.registration_intents', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on registration_intents is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.registration_intents', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on registration_intents must not be granted'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.registration_intents', 'DELETE') THEN RAISE EXCEPTION 'postcheck: runtime DELETE on registration_intents is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.registration_intents', 'TRUNCATE') THEN RAISE EXCEPTION 'postcheck: runtime TRUNCATE on registration_intents must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.registration_intents', 'TRIGGER') THEN RAISE EXCEPTION 'postcheck: runtime TRIGGER on registration_intents must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.registration_intents', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on registration_intents must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.registration_intents', 'MAINTAIN') THEN RAISE EXCEPTION 'postcheck: runtime MAINTAIN on registration_intents must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.registration_intents', 'id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on registration_intents.id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.registration_intents', 'id', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on registration_intents.id is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.registration_intents', 'id', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on registration_intents.id is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.registration_intents', 'id', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on registration_intents.id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.registration_intents', 'email', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on registration_intents.email must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.registration_intents', 'email', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on registration_intents.email is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.registration_intents', 'email', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on registration_intents.email is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.registration_intents', 'email', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on registration_intents.email must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.registration_intents', 'token_hash', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on registration_intents.token_hash is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.registration_intents', 'token_hash', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on registration_intents.token_hash is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.registration_intents', 'token_hash', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on registration_intents.token_hash is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.registration_intents', 'token_hash', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on registration_intents.token_hash must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.registration_intents', 'created_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on registration_intents.created_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.registration_intents', 'created_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on registration_intents.created_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.registration_intents', 'created_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on registration_intents.created_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.registration_intents', 'created_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on registration_intents.created_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.registration_intents', 'issued_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on registration_intents.issued_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.registration_intents', 'issued_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on registration_intents.issued_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.registration_intents', 'issued_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on registration_intents.issued_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.registration_intents', 'issued_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on registration_intents.issued_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.registration_intents', 'expires_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on registration_intents.expires_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.registration_intents', 'expires_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on registration_intents.expires_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.registration_intents', 'expires_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on registration_intents.expires_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.registration_intents', 'expires_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on registration_intents.expires_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.registration_intents', 'issue_count', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on registration_intents.issue_count is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.registration_intents', 'issue_count', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on registration_intents.issue_count is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.registration_intents', 'issue_count', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on registration_intents.issue_count is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.registration_intents', 'issue_count', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on registration_intents.issue_count must not be granted'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.profiles', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profiles is missing'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.profiles', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profiles is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profiles', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profiles must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profiles', 'DELETE') THEN RAISE EXCEPTION 'postcheck: runtime DELETE on profiles must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profiles', 'TRUNCATE') THEN RAISE EXCEPTION 'postcheck: runtime TRUNCATE on profiles must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profiles', 'TRIGGER') THEN RAISE EXCEPTION 'postcheck: runtime TRIGGER on profiles must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profiles', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profiles must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profiles', 'MAINTAIN') THEN RAISE EXCEPTION 'postcheck: runtime MAINTAIN on profiles must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profiles', 'account_id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profiles.account_id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profiles', 'account_id', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profiles.account_id is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profiles', 'account_id', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profiles.account_id is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profiles', 'account_id', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profiles.account_id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profiles', 'headline', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profiles.headline is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profiles', 'headline', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profiles.headline is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profiles', 'headline', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profiles.headline is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profiles', 'headline', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profiles.headline must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profiles', 'about', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profiles.about is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profiles', 'about', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profiles.about is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profiles', 'about', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profiles.about is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profiles', 'about', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profiles.about must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profiles', 'location', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profiles.location is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profiles', 'location', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profiles.location is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profiles', 'location', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profiles.location is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profiles', 'location', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profiles.location must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profiles', 'visibility', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profiles.visibility is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profiles', 'visibility', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profiles.visibility is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profiles', 'visibility', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profiles.visibility is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profiles', 'visibility', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profiles.visibility must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profiles', 'created_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profiles.created_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profiles', 'created_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profiles.created_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profiles', 'created_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profiles.created_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profiles', 'created_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profiles.created_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profiles', 'updated_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profiles.updated_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profiles', 'updated_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profiles.updated_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profiles', 'updated_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profiles.updated_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profiles', 'updated_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profiles.updated_at must not be granted'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.profile_education', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_education is missing'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.profile_education', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_education is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_education', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_education must not be granted'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.profile_education', 'DELETE') THEN RAISE EXCEPTION 'postcheck: runtime DELETE on profile_education is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_education', 'TRUNCATE') THEN RAISE EXCEPTION 'postcheck: runtime TRUNCATE on profile_education must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_education', 'TRIGGER') THEN RAISE EXCEPTION 'postcheck: runtime TRIGGER on profile_education must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_education', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_education must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_education', 'MAINTAIN') THEN RAISE EXCEPTION 'postcheck: runtime MAINTAIN on profile_education must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_education', 'id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_education.id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'id', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_education.id is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'id', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_education.id is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_education', 'id', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_education.id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_education', 'account_id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_education.account_id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'account_id', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_education.account_id is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'account_id', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_education.account_id is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_education', 'account_id', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_education.account_id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'position', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_education.position is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'position', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_education.position is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'position', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_education.position is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_education', 'position', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_education.position must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'institution', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_education.institution is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'institution', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_education.institution is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'institution', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_education.institution is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_education', 'institution', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_education.institution must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'qualification', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_education.qualification is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'qualification', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_education.qualification is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'qualification', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_education.qualification is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_education', 'qualification', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_education.qualification must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'field_of_study', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_education.field_of_study is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'field_of_study', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_education.field_of_study is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'field_of_study', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_education.field_of_study is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_education', 'field_of_study', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_education.field_of_study must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'start_year', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_education.start_year is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'start_year', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_education.start_year is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'start_year', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_education.start_year is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_education', 'start_year', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_education.start_year must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'end_year', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_education.end_year is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'end_year', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_education.end_year is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'end_year', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_education.end_year is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_education', 'end_year', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_education.end_year must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'is_current', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_education.is_current is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'is_current', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_education.is_current is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'is_current', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_education.is_current is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_education', 'is_current', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_education.is_current must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'description', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_education.description is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'description', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_education.description is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'description', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_education.description is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_education', 'description', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_education.description must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_education', 'created_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_education.created_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'created_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_education.created_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'created_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_education.created_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_education', 'created_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_education.created_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'updated_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_education.updated_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'updated_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_education.updated_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'updated_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_education.updated_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_education', 'updated_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_education.updated_at must not be granted'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.profile_experience', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_experience is missing'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.profile_experience', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_experience is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_experience', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_experience must not be granted'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.profile_experience', 'DELETE') THEN RAISE EXCEPTION 'postcheck: runtime DELETE on profile_experience is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_experience', 'TRUNCATE') THEN RAISE EXCEPTION 'postcheck: runtime TRUNCATE on profile_experience must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_experience', 'TRIGGER') THEN RAISE EXCEPTION 'postcheck: runtime TRIGGER on profile_experience must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_experience', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_experience must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_experience', 'MAINTAIN') THEN RAISE EXCEPTION 'postcheck: runtime MAINTAIN on profile_experience must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_experience', 'id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_experience.id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'id', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_experience.id is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'id', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_experience.id is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_experience', 'id', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_experience.id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_experience', 'account_id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_experience.account_id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'account_id', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_experience.account_id is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'account_id', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_experience.account_id is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_experience', 'account_id', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_experience.account_id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'position', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_experience.position is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'position', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_experience.position is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'position', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_experience.position is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_experience', 'position', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_experience.position must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'organization', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_experience.organization is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'organization', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_experience.organization is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'organization', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_experience.organization is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_experience', 'organization', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_experience.organization must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'title', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_experience.title is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'title', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_experience.title is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'title', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_experience.title is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_experience', 'title', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_experience.title must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'location', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_experience.location is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'location', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_experience.location is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'location', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_experience.location is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_experience', 'location', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_experience.location must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'start_year', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_experience.start_year is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'start_year', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_experience.start_year is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'start_year', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_experience.start_year is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_experience', 'start_year', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_experience.start_year must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'start_month', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_experience.start_month is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'start_month', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_experience.start_month is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'start_month', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_experience.start_month is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_experience', 'start_month', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_experience.start_month must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'end_year', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_experience.end_year is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'end_year', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_experience.end_year is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'end_year', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_experience.end_year is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_experience', 'end_year', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_experience.end_year must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'end_month', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_experience.end_month is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'end_month', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_experience.end_month is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'end_month', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_experience.end_month is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_experience', 'end_month', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_experience.end_month must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'is_current', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_experience.is_current is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'is_current', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_experience.is_current is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'is_current', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_experience.is_current is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_experience', 'is_current', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_experience.is_current must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'description', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_experience.description is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'description', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_experience.description is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'description', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_experience.description is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_experience', 'description', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_experience.description must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_experience', 'created_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_experience.created_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'created_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_experience.created_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'created_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_experience.created_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_experience', 'created_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_experience.created_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'updated_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_experience.updated_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'updated_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_experience.updated_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'updated_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_experience.updated_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_experience', 'updated_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_experience.updated_at must not be granted'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.profile_skills', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_skills is missing'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.profile_skills', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_skills is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_skills', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_skills must not be granted'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.profile_skills', 'DELETE') THEN RAISE EXCEPTION 'postcheck: runtime DELETE on profile_skills is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_skills', 'TRUNCATE') THEN RAISE EXCEPTION 'postcheck: runtime TRUNCATE on profile_skills must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_skills', 'TRIGGER') THEN RAISE EXCEPTION 'postcheck: runtime TRIGGER on profile_skills must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_skills', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_skills must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_skills', 'MAINTAIN') THEN RAISE EXCEPTION 'postcheck: runtime MAINTAIN on profile_skills must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_skills', 'account_id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_skills.account_id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_skills', 'account_id', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_skills.account_id is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_skills', 'account_id', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_skills.account_id is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_skills', 'account_id', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_skills.account_id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_skills', 'skill_key', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_skills.skill_key must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_skills', 'skill_key', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_skills.skill_key is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_skills', 'skill_key', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_skills.skill_key is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_skills', 'skill_key', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_skills.skill_key must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_skills', 'skill', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_skills.skill must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_skills', 'skill', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_skills.skill is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_skills', 'skill', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_skills.skill is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_skills', 'skill', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_skills.skill must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_skills', 'level', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_skills.level must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_skills', 'level', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_skills.level is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_skills', 'level', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_skills.level is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_skills', 'level', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_skills.level must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_skills', 'position', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_skills.position must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_skills', 'position', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_skills.position is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_skills', 'position', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_skills.position is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_skills', 'position', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_skills.position must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_skills', 'created_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_skills.created_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_skills', 'created_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_skills.created_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_skills', 'created_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_skills.created_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_skills', 'created_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_skills.created_at must not be granted'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.profile_achievements', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_achievements is missing'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.profile_achievements', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_achievements is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_achievements', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_achievements must not be granted'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.profile_achievements', 'DELETE') THEN RAISE EXCEPTION 'postcheck: runtime DELETE on profile_achievements is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_achievements', 'TRUNCATE') THEN RAISE EXCEPTION 'postcheck: runtime TRUNCATE on profile_achievements must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_achievements', 'TRIGGER') THEN RAISE EXCEPTION 'postcheck: runtime TRIGGER on profile_achievements must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_achievements', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_achievements must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_achievements', 'MAINTAIN') THEN RAISE EXCEPTION 'postcheck: runtime MAINTAIN on profile_achievements must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_achievements.id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'id', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_achievements.id is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'id', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_achievements.id is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'id', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_achievements.id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'account_id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_achievements.account_id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'account_id', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_achievements.account_id is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'account_id', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_achievements.account_id is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'account_id', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_achievements.account_id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'position', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_achievements.position is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'position', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_achievements.position is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'position', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_achievements.position is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'position', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_achievements.position must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'kind', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_achievements.kind is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'kind', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_achievements.kind is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'kind', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_achievements.kind is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'kind', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_achievements.kind must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'title', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_achievements.title is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'title', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_achievements.title is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'title', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_achievements.title is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'title', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_achievements.title must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'issuer', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_achievements.issuer is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'issuer', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_achievements.issuer is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'issuer', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_achievements.issuer is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'issuer', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_achievements.issuer must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'issued_year', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_achievements.issued_year is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'issued_year', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_achievements.issued_year is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'issued_year', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_achievements.issued_year is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'issued_year', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_achievements.issued_year must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'issued_month', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_achievements.issued_month is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'issued_month', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_achievements.issued_month is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'issued_month', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_achievements.issued_month is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'issued_month', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_achievements.issued_month must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'description', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_achievements.description is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'description', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_achievements.description is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'description', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_achievements.description is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'description', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_achievements.description must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'created_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_achievements.created_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'created_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_achievements.created_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'created_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_achievements.created_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'created_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_achievements.created_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'updated_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_achievements.updated_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'updated_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_achievements.updated_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'updated_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_achievements.updated_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'updated_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_achievements.updated_at must not be granted'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.profile_pictures', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_pictures is missing'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.profile_pictures', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_pictures is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_pictures', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_pictures must not be granted'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.profile_pictures', 'DELETE') THEN RAISE EXCEPTION 'postcheck: runtime DELETE on profile_pictures is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_pictures', 'TRUNCATE') THEN RAISE EXCEPTION 'postcheck: runtime TRUNCATE on profile_pictures must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_pictures', 'TRIGGER') THEN RAISE EXCEPTION 'postcheck: runtime TRIGGER on profile_pictures must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_pictures', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_pictures must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_pictures', 'MAINTAIN') THEN RAISE EXCEPTION 'postcheck: runtime MAINTAIN on profile_pictures must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'account_id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_pictures.account_id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'account_id', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_pictures.account_id is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'account_id', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_pictures.account_id is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'account_id', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_pictures.account_id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'version', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_pictures.version is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'version', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_pictures.version is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'version', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_pictures.version is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'version', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_pictures.version must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'object_key', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_pictures.object_key is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'object_key', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_pictures.object_key is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'object_key', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_pictures.object_key is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'object_key', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_pictures.object_key must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'content_type', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_pictures.content_type must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'content_type', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_pictures.content_type is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'content_type', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_pictures.content_type is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'content_type', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_pictures.content_type must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'byte_size', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_pictures.byte_size is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'byte_size', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_pictures.byte_size is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'byte_size', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_pictures.byte_size is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'byte_size', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_pictures.byte_size must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'width', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_pictures.width is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'width', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_pictures.width is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'width', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_pictures.width is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'width', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_pictures.width must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'height', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_pictures.height is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'height', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_pictures.height is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'height', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_pictures.height is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'height', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_pictures.height must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'created_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_pictures.created_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'created_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_pictures.created_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'created_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_pictures.created_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'created_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_pictures.created_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'updated_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_pictures.updated_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'updated_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_pictures.updated_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'updated_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_pictures.updated_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'updated_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_pictures.updated_at must not be granted'; END IF;
  IF (SELECT count(*) FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid WHERE c.relnamespace = 'upliftra'::regnamespace AND c.relname IN ('profile_pictures_object_key_key') AND i.indisunique AND i.indisvalid AND i.indisready) <> 1 THEN
    RAISE EXCEPTION 'postcheck: expected one valid unique object-key index';
  END IF;
END $schemaguard$;

-- ===== Objects =============================================================
-- Append-only history of legal acceptances, one row per account, document and
-- version. `accepted_at` is when the member accepted (server clock) and
-- `recorded_at` when the row was written; the runtime role may insert neither,
-- so both take their defaults and are equal for every row it writes. A row with
-- origin 'legacy' is evidence copied from the account's existing columns and
-- must be retrospective (accepted strictly before it was recorded), which the
-- runtime role cannot produce; it may describe the terms or the privacy policy
-- only, never an adult eligibility declaration, because none was collected.
-- The primary key includes the origin, so legacy evidence and an explicit
-- acceptance of the same document version coexist; the partial unique index
-- below forbids a second explicit (registration or reacceptance) record of the
-- same document version, so retries cannot duplicate acceptance history and a
-- legacy row never stands in for the explicit acceptance step B will require.
CREATE TABLE upliftra.legal_acceptances (
    account_id uuid NOT NULL,
    document text NOT NULL,
    version text NOT NULL,
    origin text NOT NULL,
    accepted_at timestamptz NOT NULL DEFAULT now(),
    recorded_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT legal_acceptances_pkey PRIMARY KEY (account_id, document, version, origin),
    CONSTRAINT legal_acceptances_account_id_fkey FOREIGN KEY (account_id) REFERENCES upliftra.accounts (id) ON DELETE CASCADE,
    CONSTRAINT legal_acceptances_document_check CHECK (document IN ('terms', 'privacy', 'adult_eligibility')),
    CONSTRAINT legal_acceptances_version_check CHECK (version ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$'),
    CONSTRAINT legal_acceptances_origin_check CHECK (origin IN ('registration', 'reacceptance', 'legacy')),
    CONSTRAINT legal_acceptances_recorded_at_check CHECK (recorded_at >= accepted_at),
    CONSTRAINT legal_acceptances_legacy_document_check CHECK (origin <> 'legacy' OR document IN ('terms', 'privacy')),
    CONSTRAINT legal_acceptances_legacy_retrospective_check CHECK (origin <> 'legacy' OR accepted_at < recorded_at)
);

CREATE UNIQUE INDEX legal_acceptances_explicit_key ON upliftra.legal_acceptances (account_id, document, version) WHERE origin <> 'legacy';

-- Explicit private-schema state; only this newly created table is changed.
ALTER TABLE upliftra.legal_acceptances DISABLE ROW LEVEL SECURITY;

-- ===== Legacy evidence (copied verbatim from accounts, in the same transaction) =====
-- Every existing account keeps exactly what it recorded at registration: the
-- terms and privacy versions and timestamps as they stand on the row, marked
-- 'legacy'. Nothing is converted, invented or re-dated, and no adult eligibility
-- row is written, because that declaration did not exist before this migration.
INSERT INTO upliftra.legal_acceptances (account_id, document, version, origin, accepted_at)
SELECT a.id, 'terms', a.terms_version, 'legacy', a.terms_accepted_at FROM upliftra.accounts a
UNION ALL
SELECT a.id, 'privacy', a.privacy_version, 'legacy', a.privacy_acknowledged_at FROM upliftra.accounts a;

-- ===== Runtime grants (least privilege; identifier quoted by psql from -v runtime_role) =====
-- History: read and append only; the timestamps are not insertable, so they are always the server's.
GRANT SELECT ON upliftra.legal_acceptances TO :"runtime_role";
GRANT INSERT (account_id, document, version, origin) ON upliftra.legal_acceptances TO :"runtime_role";
-- Latest-accepted columns of accounts: the four columns the re-acceptance transaction must move
-- forward, nothing else; table-level UPDATE and DELETE on accounts remain ungranted.
GRANT UPDATE (terms_version, terms_accepted_at, privacy_version, privacy_acknowledged_at) ON upliftra.accounts TO :"runtime_role";

-- ===== Post-conditions: ownership, effective ACLs, the exact privilege matrix and the legacy evidence =====
DO $postcheck$
DECLARE
  v_runtime     text := current_setting('upliftra.runtime_role');
  v_owner_oid   oid  := (SELECT oid FROM pg_roles WHERE rolname = current_user);
  v_runtime_oid oid  := (SELECT oid FROM pg_roles WHERE rolname = current_setting('upliftra.runtime_role'));
  r record;
BEGIN
  FOR r IN SELECT c.oid, c.relname FROM pg_class c
           WHERE c.relnamespace = 'upliftra'::regnamespace AND c.relname IN ('legal_acceptances') LOOP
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
  IF (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'upliftra'::regnamespace AND c.relname IN ('legal_acceptances')) <> 1 THEN
    RAISE EXCEPTION 'postcheck: expected 1 legal acceptance relation in schema upliftra';
  END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.legal_acceptances', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on legal_acceptances is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.legal_acceptances', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on legal_acceptances must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.legal_acceptances', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on legal_acceptances must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.legal_acceptances', 'DELETE') THEN RAISE EXCEPTION 'postcheck: runtime DELETE on legal_acceptances must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.legal_acceptances', 'TRUNCATE') THEN RAISE EXCEPTION 'postcheck: runtime TRUNCATE on legal_acceptances must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.legal_acceptances', 'TRIGGER') THEN RAISE EXCEPTION 'postcheck: runtime TRIGGER on legal_acceptances must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.legal_acceptances', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on legal_acceptances must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.legal_acceptances', 'MAINTAIN') THEN RAISE EXCEPTION 'postcheck: runtime MAINTAIN on legal_acceptances must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.legal_acceptances', 'account_id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on legal_acceptances.account_id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.legal_acceptances', 'account_id', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on legal_acceptances.account_id is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.legal_acceptances', 'account_id', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on legal_acceptances.account_id is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.legal_acceptances', 'account_id', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on legal_acceptances.account_id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.legal_acceptances', 'document', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on legal_acceptances.document must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.legal_acceptances', 'document', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on legal_acceptances.document is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.legal_acceptances', 'document', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on legal_acceptances.document is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.legal_acceptances', 'document', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on legal_acceptances.document must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.legal_acceptances', 'version', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on legal_acceptances.version must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.legal_acceptances', 'version', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on legal_acceptances.version is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.legal_acceptances', 'version', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on legal_acceptances.version is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.legal_acceptances', 'version', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on legal_acceptances.version must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.legal_acceptances', 'origin', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on legal_acceptances.origin must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.legal_acceptances', 'origin', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on legal_acceptances.origin is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.legal_acceptances', 'origin', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on legal_acceptances.origin is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.legal_acceptances', 'origin', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on legal_acceptances.origin must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.legal_acceptances', 'accepted_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on legal_acceptances.accepted_at must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.legal_acceptances', 'accepted_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on legal_acceptances.accepted_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.legal_acceptances', 'accepted_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on legal_acceptances.accepted_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.legal_acceptances', 'accepted_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on legal_acceptances.accepted_at must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.legal_acceptances', 'recorded_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on legal_acceptances.recorded_at must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.legal_acceptances', 'recorded_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on legal_acceptances.recorded_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.legal_acceptances', 'recorded_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on legal_acceptances.recorded_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.legal_acceptances', 'recorded_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on legal_acceptances.recorded_at must not be granted'; END IF;
  IF (SELECT count(*) FROM pg_class WHERE relnamespace = 'upliftra'::regnamespace AND relkind = 'r') <> 16
     OR EXISTS (SELECT 1 FROM pg_class WHERE relnamespace = 'upliftra'::regnamespace AND NOT ((relkind = 'r' AND relname IN ('schema_migrations', 'accounts', 'account_passwords', 'account_roles', 'admin_roles', 'sessions', 'account_tokens', 'account_events', 'registration_intents', 'profiles', 'profile_education', 'profile_experience', 'profile_skills', 'profile_achievements', 'profile_pictures', 'legal_acceptances')) OR (relkind = 'i' AND relname IN ('idx_accounts_deletion_due', 'idx_account_roles_decided_by', 'idx_sessions_account_id', 'idx_sessions_expires_at', 'idx_account_tokens_account_id', 'account_tokens_one_live_per_purpose', 'idx_account_events_account_time', 'schema_migrations_pkey', 'accounts_pkey', 'accounts_email_key', 'account_passwords_pkey', 'account_roles_pkey', 'admin_roles_pkey', 'sessions_pkey', 'sessions_token_hash_key', 'account_tokens_pkey', 'account_tokens_token_hash_key', 'account_events_pkey', 'registration_intents_pkey', 'registration_intents_email_key', 'registration_intents_token_hash_key', 'profiles_pkey', 'profile_education_pkey', 'profile_experience_pkey', 'profile_skills_pkey', 'profile_achievements_pkey', 'profile_education_position_key', 'profile_experience_position_key', 'profile_skills_position_key', 'profile_achievements_position_key', 'profile_pictures_pkey', 'profile_pictures_object_key_key', 'legal_acceptances_pkey', 'legal_acceptances_explicit_key')) OR (relkind = 'S' AND relname = 'account_events_id_seq'))) THEN
    RAISE EXCEPTION 'migration 0010 refused: unexpected relation set';
  END IF;
  IF (SELECT count(*) FROM pg_class WHERE relnamespace = 'upliftra'::regnamespace AND relkind = 'i') <> 34
     OR (SELECT count(*) FROM pg_class WHERE relnamespace = 'upliftra'::regnamespace AND relkind = 'S') <> 1 THEN
    RAISE EXCEPTION 'migration 0010 refused: unexpected index or sequence set';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class WHERE relnamespace = 'upliftra'::regnamespace AND (relrowsecurity OR relforcerowsecurity OR relowner <> v_owner_oid))
     OR EXISTS (SELECT 1 FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid WHERE c.relnamespace = 'upliftra'::regnamespace) THEN
    RAISE EXCEPTION 'migration 0010 refused: unexpected row security, policy or ownership';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'upliftra'::regnamespace)
     OR EXISTS (SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE c.relnamespace = 'upliftra'::regnamespace AND NOT t.tgisinternal)
     OR EXISTS (SELECT 1 FROM pg_rewrite rw JOIN pg_class c ON c.oid = rw.ev_class WHERE c.relnamespace = 'upliftra'::regnamespace) THEN
    RAISE EXCEPTION 'migration 0010 refused: unexpected routine, trigger or rule';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a WHERE c.relnamespace = 'upliftra'::regnamespace AND (a.grantee NOT IN (v_owner_oid, v_runtime_oid) OR (a.grantee = v_runtime_oid AND a.is_grantable)))
     OR EXISTS (SELECT 1 FROM pg_attribute att JOIN pg_class c ON c.oid = att.attrelid CROSS JOIN LATERAL aclexplode(att.attacl) a WHERE c.relnamespace = 'upliftra'::regnamespace AND (a.grantee NOT IN (v_owner_oid, v_runtime_oid) OR (a.grantee = v_runtime_oid AND a.is_grantable))) THEN
    RAISE EXCEPTION 'migration 0010 refused: unexpected ACL';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role') AND (has_schema_privilege(oid, 'upliftra', 'USAGE') OR has_schema_privilege(oid, 'upliftra', 'CREATE'))) THEN
    RAISE EXCEPTION 'migration 0010 refused: API role schema access';
  END IF;
  IF has_sequence_privilege(v_runtime, 'upliftra.account_events_id_seq', 'USAGE') OR has_sequence_privilege(v_runtime, 'upliftra.account_events_id_seq', 'SELECT') OR has_sequence_privilege(v_runtime, 'upliftra.account_events_id_seq', 'UPDATE') THEN
    RAISE EXCEPTION 'migration 0010 refused: runtime sequence access';
  END IF;
  IF has_table_privilege(v_runtime, 'upliftra.schema_migrations', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on schema_migrations must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.schema_migrations', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on schema_migrations must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.schema_migrations', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on schema_migrations must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.schema_migrations', 'DELETE') THEN RAISE EXCEPTION 'postcheck: runtime DELETE on schema_migrations must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.schema_migrations', 'TRUNCATE') THEN RAISE EXCEPTION 'postcheck: runtime TRUNCATE on schema_migrations must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.schema_migrations', 'TRIGGER') THEN RAISE EXCEPTION 'postcheck: runtime TRIGGER on schema_migrations must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.schema_migrations', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on schema_migrations must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.schema_migrations', 'MAINTAIN') THEN RAISE EXCEPTION 'postcheck: runtime MAINTAIN on schema_migrations must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.schema_migrations', 'version', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on schema_migrations.version must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.schema_migrations', 'version', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on schema_migrations.version must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.schema_migrations', 'version', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on schema_migrations.version must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.schema_migrations', 'version', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on schema_migrations.version must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.schema_migrations', 'name', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on schema_migrations.name must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.schema_migrations', 'name', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on schema_migrations.name must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.schema_migrations', 'name', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on schema_migrations.name must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.schema_migrations', 'name', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on schema_migrations.name must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.schema_migrations', 'checksum', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on schema_migrations.checksum must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.schema_migrations', 'checksum', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on schema_migrations.checksum must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.schema_migrations', 'checksum', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on schema_migrations.checksum must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.schema_migrations', 'checksum', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on schema_migrations.checksum must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.schema_migrations', 'applied_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on schema_migrations.applied_at must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.schema_migrations', 'applied_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on schema_migrations.applied_at must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.schema_migrations', 'applied_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on schema_migrations.applied_at must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.schema_migrations', 'applied_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on schema_migrations.applied_at must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.schema_migrations', 'applied_by', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on schema_migrations.applied_by must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.schema_migrations', 'applied_by', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on schema_migrations.applied_by must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.schema_migrations', 'applied_by', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on schema_migrations.applied_by must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.schema_migrations', 'applied_by', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on schema_migrations.applied_by must not be granted'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.accounts', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on accounts is missing'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.accounts', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on accounts is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.accounts', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on accounts must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.accounts', 'DELETE') THEN RAISE EXCEPTION 'postcheck: runtime DELETE on accounts must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.accounts', 'TRUNCATE') THEN RAISE EXCEPTION 'postcheck: runtime TRUNCATE on accounts must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.accounts', 'TRIGGER') THEN RAISE EXCEPTION 'postcheck: runtime TRIGGER on accounts must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.accounts', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on accounts must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.accounts', 'MAINTAIN') THEN RAISE EXCEPTION 'postcheck: runtime MAINTAIN on accounts must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.accounts', 'id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on accounts.id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'id', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on accounts.id is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'id', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on accounts.id is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.accounts', 'id', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on accounts.id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.accounts', 'email', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on accounts.email must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'email', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on accounts.email is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'email', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on accounts.email is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.accounts', 'email', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on accounts.email must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'display_name', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on accounts.display_name is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'display_name', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on accounts.display_name is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'display_name', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on accounts.display_name is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.accounts', 'display_name', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on accounts.display_name must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.accounts', 'category', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on accounts.category must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'category', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on accounts.category is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'category', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on accounts.category is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.accounts', 'category', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on accounts.category must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'status', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on accounts.status is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'status', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on accounts.status is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'status', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on accounts.status is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.accounts', 'status', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on accounts.status must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'status_changed_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on accounts.status_changed_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'status_changed_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on accounts.status_changed_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'status_changed_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on accounts.status_changed_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.accounts', 'status_changed_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on accounts.status_changed_at must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.accounts', 'email_verified_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on accounts.email_verified_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'email_verified_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on accounts.email_verified_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'email_verified_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on accounts.email_verified_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.accounts', 'email_verified_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on accounts.email_verified_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'terms_version', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on accounts.terms_version is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'terms_version', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on accounts.terms_version is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'terms_version', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on accounts.terms_version is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.accounts', 'terms_version', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on accounts.terms_version must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'terms_accepted_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on accounts.terms_accepted_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'terms_accepted_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on accounts.terms_accepted_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'terms_accepted_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on accounts.terms_accepted_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.accounts', 'terms_accepted_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on accounts.terms_accepted_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'privacy_version', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on accounts.privacy_version is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'privacy_version', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on accounts.privacy_version is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'privacy_version', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on accounts.privacy_version is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.accounts', 'privacy_version', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on accounts.privacy_version must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'privacy_acknowledged_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on accounts.privacy_acknowledged_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'privacy_acknowledged_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on accounts.privacy_acknowledged_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'privacy_acknowledged_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on accounts.privacy_acknowledged_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.accounts', 'privacy_acknowledged_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on accounts.privacy_acknowledged_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'deletion_requested_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on accounts.deletion_requested_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'deletion_requested_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on accounts.deletion_requested_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'deletion_requested_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on accounts.deletion_requested_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.accounts', 'deletion_requested_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on accounts.deletion_requested_at must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.accounts', 'created_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on accounts.created_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'created_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on accounts.created_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'created_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on accounts.created_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.accounts', 'created_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on accounts.created_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'updated_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on accounts.updated_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'updated_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on accounts.updated_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', 'updated_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on accounts.updated_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.accounts', 'updated_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on accounts.updated_at must not be granted'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.account_passwords', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_passwords is missing'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.account_passwords', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_passwords is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_passwords', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_passwords must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_passwords', 'DELETE') THEN RAISE EXCEPTION 'postcheck: runtime DELETE on account_passwords must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_passwords', 'TRUNCATE') THEN RAISE EXCEPTION 'postcheck: runtime TRUNCATE on account_passwords must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_passwords', 'TRIGGER') THEN RAISE EXCEPTION 'postcheck: runtime TRIGGER on account_passwords must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_passwords', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_passwords must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_passwords', 'MAINTAIN') THEN RAISE EXCEPTION 'postcheck: runtime MAINTAIN on account_passwords must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_passwords', 'account_id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_passwords.account_id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_passwords', 'account_id', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_passwords.account_id is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_passwords', 'account_id', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_passwords.account_id is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_passwords', 'account_id', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_passwords.account_id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_passwords', 'password_hash', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_passwords.password_hash is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_passwords', 'password_hash', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_passwords.password_hash is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_passwords', 'password_hash', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_passwords.password_hash is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_passwords', 'password_hash', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_passwords.password_hash must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_passwords', 'updated_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_passwords.updated_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_passwords', 'updated_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_passwords.updated_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_passwords', 'updated_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_passwords.updated_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_passwords', 'updated_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_passwords.updated_at must not be granted'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.account_roles', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_roles is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_roles', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_roles must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_roles', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_roles must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_roles', 'DELETE') THEN RAISE EXCEPTION 'postcheck: runtime DELETE on account_roles must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_roles', 'TRUNCATE') THEN RAISE EXCEPTION 'postcheck: runtime TRUNCATE on account_roles must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_roles', 'TRIGGER') THEN RAISE EXCEPTION 'postcheck: runtime TRIGGER on account_roles must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_roles', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_roles must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_roles', 'MAINTAIN') THEN RAISE EXCEPTION 'postcheck: runtime MAINTAIN on account_roles must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_roles', 'account_id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_roles.account_id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_roles', 'account_id', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_roles.account_id is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_roles', 'account_id', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_roles.account_id is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_roles', 'account_id', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_roles.account_id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_roles', 'role', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_roles.role must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_roles', 'role', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_roles.role is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_roles', 'role', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_roles.role is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_roles', 'role', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_roles.role must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_roles', 'status', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_roles.status must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_roles', 'status', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_roles.status must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_roles', 'status', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_roles.status is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_roles', 'status', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_roles.status must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_roles', 'requested_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_roles.requested_at must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_roles', 'requested_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_roles.requested_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_roles', 'requested_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_roles.requested_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_roles', 'requested_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_roles.requested_at must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_roles', 'decided_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_roles.decided_at must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_roles', 'decided_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_roles.decided_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_roles', 'decided_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_roles.decided_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_roles', 'decided_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_roles.decided_at must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_roles', 'decided_by', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_roles.decided_by must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_roles', 'decided_by', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_roles.decided_by must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_roles', 'decided_by', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_roles.decided_by is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_roles', 'decided_by', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_roles.decided_by must not be granted'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.admin_roles', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on admin_roles is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.admin_roles', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on admin_roles must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.admin_roles', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on admin_roles must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.admin_roles', 'DELETE') THEN RAISE EXCEPTION 'postcheck: runtime DELETE on admin_roles must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.admin_roles', 'TRUNCATE') THEN RAISE EXCEPTION 'postcheck: runtime TRUNCATE on admin_roles must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.admin_roles', 'TRIGGER') THEN RAISE EXCEPTION 'postcheck: runtime TRIGGER on admin_roles must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.admin_roles', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on admin_roles must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.admin_roles', 'MAINTAIN') THEN RAISE EXCEPTION 'postcheck: runtime MAINTAIN on admin_roles must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.admin_roles', 'account_id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on admin_roles.account_id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.admin_roles', 'account_id', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on admin_roles.account_id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.admin_roles', 'account_id', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on admin_roles.account_id is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.admin_roles', 'account_id', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on admin_roles.account_id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.admin_roles', 'role', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on admin_roles.role must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.admin_roles', 'role', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on admin_roles.role must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.admin_roles', 'role', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on admin_roles.role is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.admin_roles', 'role', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on admin_roles.role must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.admin_roles', 'granted_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on admin_roles.granted_at must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.admin_roles', 'granted_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on admin_roles.granted_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.admin_roles', 'granted_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on admin_roles.granted_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.admin_roles', 'granted_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on admin_roles.granted_at must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.admin_roles', 'revoked_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on admin_roles.revoked_at must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.admin_roles', 'revoked_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on admin_roles.revoked_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.admin_roles', 'revoked_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on admin_roles.revoked_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.admin_roles', 'revoked_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on admin_roles.revoked_at must not be granted'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.sessions', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on sessions is missing'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.sessions', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on sessions is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.sessions', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on sessions must not be granted'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.sessions', 'DELETE') THEN RAISE EXCEPTION 'postcheck: runtime DELETE on sessions is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.sessions', 'TRUNCATE') THEN RAISE EXCEPTION 'postcheck: runtime TRUNCATE on sessions must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.sessions', 'TRIGGER') THEN RAISE EXCEPTION 'postcheck: runtime TRIGGER on sessions must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.sessions', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on sessions must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.sessions', 'MAINTAIN') THEN RAISE EXCEPTION 'postcheck: runtime MAINTAIN on sessions must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.sessions', 'id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on sessions.id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.sessions', 'id', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on sessions.id is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.sessions', 'id', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on sessions.id is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.sessions', 'id', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on sessions.id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.sessions', 'account_id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on sessions.account_id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.sessions', 'account_id', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on sessions.account_id is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.sessions', 'account_id', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on sessions.account_id is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.sessions', 'account_id', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on sessions.account_id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.sessions', 'token_hash', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on sessions.token_hash must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.sessions', 'token_hash', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on sessions.token_hash is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.sessions', 'token_hash', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on sessions.token_hash is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.sessions', 'token_hash', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on sessions.token_hash must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.sessions', 'remembered', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on sessions.remembered must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.sessions', 'remembered', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on sessions.remembered is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.sessions', 'remembered', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on sessions.remembered is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.sessions', 'remembered', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on sessions.remembered must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.sessions', 'created_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on sessions.created_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.sessions', 'created_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on sessions.created_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.sessions', 'created_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on sessions.created_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.sessions', 'created_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on sessions.created_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.sessions', 'last_seen_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on sessions.last_seen_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.sessions', 'last_seen_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on sessions.last_seen_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.sessions', 'last_seen_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on sessions.last_seen_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.sessions', 'last_seen_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on sessions.last_seen_at must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.sessions', 'expires_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on sessions.expires_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.sessions', 'expires_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on sessions.expires_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.sessions', 'expires_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on sessions.expires_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.sessions', 'expires_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on sessions.expires_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.sessions', 'revoked_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on sessions.revoked_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.sessions', 'revoked_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on sessions.revoked_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.sessions', 'revoked_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on sessions.revoked_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.sessions', 'revoked_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on sessions.revoked_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.sessions', 'revoked_reason', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on sessions.revoked_reason is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.sessions', 'revoked_reason', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on sessions.revoked_reason is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.sessions', 'revoked_reason', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on sessions.revoked_reason is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.sessions', 'revoked_reason', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on sessions.revoked_reason must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.sessions', 'user_agent', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on sessions.user_agent must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.sessions', 'user_agent', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on sessions.user_agent is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.sessions', 'user_agent', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on sessions.user_agent is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.sessions', 'user_agent', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on sessions.user_agent must not be granted'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.account_tokens', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_tokens is missing'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.account_tokens', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_tokens is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_tokens', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_tokens must not be granted'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.account_tokens', 'DELETE') THEN RAISE EXCEPTION 'postcheck: runtime DELETE on account_tokens is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_tokens', 'TRUNCATE') THEN RAISE EXCEPTION 'postcheck: runtime TRUNCATE on account_tokens must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_tokens', 'TRIGGER') THEN RAISE EXCEPTION 'postcheck: runtime TRIGGER on account_tokens must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_tokens', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_tokens must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_tokens', 'MAINTAIN') THEN RAISE EXCEPTION 'postcheck: runtime MAINTAIN on account_tokens must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_tokens', 'id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_tokens.id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_tokens', 'id', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_tokens.id is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_tokens', 'id', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_tokens.id is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_tokens', 'id', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_tokens.id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_tokens', 'account_id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_tokens.account_id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_tokens', 'account_id', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_tokens.account_id is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_tokens', 'account_id', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_tokens.account_id is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_tokens', 'account_id', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_tokens.account_id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_tokens', 'purpose', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_tokens.purpose must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_tokens', 'purpose', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_tokens.purpose is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_tokens', 'purpose', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_tokens.purpose is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_tokens', 'purpose', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_tokens.purpose must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_tokens', 'token_hash', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_tokens.token_hash must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_tokens', 'token_hash', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_tokens.token_hash is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_tokens', 'token_hash', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_tokens.token_hash is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_tokens', 'token_hash', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_tokens.token_hash must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_tokens', 'email', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_tokens.email must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_tokens', 'email', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_tokens.email is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_tokens', 'email', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_tokens.email is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_tokens', 'email', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_tokens.email must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_tokens', 'created_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_tokens.created_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_tokens', 'created_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_tokens.created_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_tokens', 'created_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_tokens.created_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_tokens', 'created_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_tokens.created_at must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_tokens', 'expires_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_tokens.expires_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_tokens', 'expires_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_tokens.expires_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_tokens', 'expires_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_tokens.expires_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_tokens', 'expires_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_tokens.expires_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_tokens', 'consumed_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_tokens.consumed_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_tokens', 'consumed_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_tokens.consumed_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_tokens', 'consumed_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_tokens.consumed_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_tokens', 'consumed_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_tokens.consumed_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_tokens', 'superseded_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_tokens.superseded_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_tokens', 'superseded_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_tokens.superseded_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_tokens', 'superseded_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_tokens.superseded_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_tokens', 'superseded_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_tokens.superseded_at must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_events', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_events must not be granted'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.account_events', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_events is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_events', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_events must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_events', 'DELETE') THEN RAISE EXCEPTION 'postcheck: runtime DELETE on account_events must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_events', 'TRUNCATE') THEN RAISE EXCEPTION 'postcheck: runtime TRUNCATE on account_events must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_events', 'TRIGGER') THEN RAISE EXCEPTION 'postcheck: runtime TRIGGER on account_events must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_events', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_events must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.account_events', 'MAINTAIN') THEN RAISE EXCEPTION 'postcheck: runtime MAINTAIN on account_events must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_events.id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_events', 'id', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_events.id is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'id', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_events.id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'id', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_events.id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'account_id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_events.account_id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_events', 'account_id', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_events.account_id is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'account_id', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_events.account_id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'account_id', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_events.account_id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'actor_account_id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_events.actor_account_id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_events', 'actor_account_id', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_events.actor_account_id is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'actor_account_id', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_events.actor_account_id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'actor_account_id', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_events.actor_account_id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'event_type', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_events.event_type must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_events', 'event_type', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_events.event_type is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'event_type', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_events.event_type must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'event_type', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_events.event_type must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'ip', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_events.ip must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_events', 'ip', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_events.ip is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'ip', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_events.ip must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'ip', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_events.ip must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'occurred_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on account_events.occurred_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.account_events', 'occurred_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on account_events.occurred_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'occurred_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on account_events.occurred_at must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.account_events', 'occurred_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on account_events.occurred_at must not be granted'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.registration_intents', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on registration_intents is missing'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.registration_intents', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on registration_intents is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.registration_intents', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on registration_intents must not be granted'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.registration_intents', 'DELETE') THEN RAISE EXCEPTION 'postcheck: runtime DELETE on registration_intents is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.registration_intents', 'TRUNCATE') THEN RAISE EXCEPTION 'postcheck: runtime TRUNCATE on registration_intents must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.registration_intents', 'TRIGGER') THEN RAISE EXCEPTION 'postcheck: runtime TRIGGER on registration_intents must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.registration_intents', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on registration_intents must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.registration_intents', 'MAINTAIN') THEN RAISE EXCEPTION 'postcheck: runtime MAINTAIN on registration_intents must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.registration_intents', 'id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on registration_intents.id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.registration_intents', 'id', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on registration_intents.id is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.registration_intents', 'id', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on registration_intents.id is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.registration_intents', 'id', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on registration_intents.id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.registration_intents', 'email', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on registration_intents.email must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.registration_intents', 'email', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on registration_intents.email is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.registration_intents', 'email', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on registration_intents.email is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.registration_intents', 'email', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on registration_intents.email must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.registration_intents', 'token_hash', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on registration_intents.token_hash is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.registration_intents', 'token_hash', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on registration_intents.token_hash is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.registration_intents', 'token_hash', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on registration_intents.token_hash is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.registration_intents', 'token_hash', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on registration_intents.token_hash must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.registration_intents', 'created_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on registration_intents.created_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.registration_intents', 'created_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on registration_intents.created_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.registration_intents', 'created_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on registration_intents.created_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.registration_intents', 'created_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on registration_intents.created_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.registration_intents', 'issued_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on registration_intents.issued_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.registration_intents', 'issued_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on registration_intents.issued_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.registration_intents', 'issued_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on registration_intents.issued_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.registration_intents', 'issued_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on registration_intents.issued_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.registration_intents', 'expires_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on registration_intents.expires_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.registration_intents', 'expires_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on registration_intents.expires_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.registration_intents', 'expires_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on registration_intents.expires_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.registration_intents', 'expires_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on registration_intents.expires_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.registration_intents', 'issue_count', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on registration_intents.issue_count is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.registration_intents', 'issue_count', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on registration_intents.issue_count is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.registration_intents', 'issue_count', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on registration_intents.issue_count is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.registration_intents', 'issue_count', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on registration_intents.issue_count must not be granted'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.profiles', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profiles is missing'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.profiles', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profiles is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profiles', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profiles must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profiles', 'DELETE') THEN RAISE EXCEPTION 'postcheck: runtime DELETE on profiles must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profiles', 'TRUNCATE') THEN RAISE EXCEPTION 'postcheck: runtime TRUNCATE on profiles must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profiles', 'TRIGGER') THEN RAISE EXCEPTION 'postcheck: runtime TRIGGER on profiles must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profiles', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profiles must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profiles', 'MAINTAIN') THEN RAISE EXCEPTION 'postcheck: runtime MAINTAIN on profiles must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profiles', 'account_id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profiles.account_id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profiles', 'account_id', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profiles.account_id is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profiles', 'account_id', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profiles.account_id is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profiles', 'account_id', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profiles.account_id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profiles', 'headline', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profiles.headline is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profiles', 'headline', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profiles.headline is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profiles', 'headline', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profiles.headline is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profiles', 'headline', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profiles.headline must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profiles', 'about', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profiles.about is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profiles', 'about', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profiles.about is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profiles', 'about', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profiles.about is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profiles', 'about', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profiles.about must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profiles', 'location', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profiles.location is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profiles', 'location', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profiles.location is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profiles', 'location', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profiles.location is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profiles', 'location', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profiles.location must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profiles', 'visibility', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profiles.visibility is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profiles', 'visibility', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profiles.visibility is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profiles', 'visibility', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profiles.visibility is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profiles', 'visibility', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profiles.visibility must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profiles', 'created_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profiles.created_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profiles', 'created_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profiles.created_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profiles', 'created_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profiles.created_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profiles', 'created_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profiles.created_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profiles', 'updated_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profiles.updated_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profiles', 'updated_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profiles.updated_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profiles', 'updated_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profiles.updated_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profiles', 'updated_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profiles.updated_at must not be granted'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.profile_education', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_education is missing'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.profile_education', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_education is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_education', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_education must not be granted'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.profile_education', 'DELETE') THEN RAISE EXCEPTION 'postcheck: runtime DELETE on profile_education is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_education', 'TRUNCATE') THEN RAISE EXCEPTION 'postcheck: runtime TRUNCATE on profile_education must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_education', 'TRIGGER') THEN RAISE EXCEPTION 'postcheck: runtime TRIGGER on profile_education must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_education', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_education must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_education', 'MAINTAIN') THEN RAISE EXCEPTION 'postcheck: runtime MAINTAIN on profile_education must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_education', 'id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_education.id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'id', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_education.id is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'id', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_education.id is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_education', 'id', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_education.id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_education', 'account_id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_education.account_id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'account_id', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_education.account_id is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'account_id', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_education.account_id is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_education', 'account_id', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_education.account_id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'position', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_education.position is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'position', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_education.position is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'position', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_education.position is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_education', 'position', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_education.position must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'institution', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_education.institution is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'institution', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_education.institution is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'institution', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_education.institution is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_education', 'institution', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_education.institution must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'qualification', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_education.qualification is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'qualification', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_education.qualification is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'qualification', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_education.qualification is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_education', 'qualification', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_education.qualification must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'field_of_study', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_education.field_of_study is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'field_of_study', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_education.field_of_study is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'field_of_study', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_education.field_of_study is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_education', 'field_of_study', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_education.field_of_study must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'start_year', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_education.start_year is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'start_year', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_education.start_year is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'start_year', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_education.start_year is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_education', 'start_year', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_education.start_year must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'end_year', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_education.end_year is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'end_year', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_education.end_year is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'end_year', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_education.end_year is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_education', 'end_year', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_education.end_year must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'is_current', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_education.is_current is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'is_current', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_education.is_current is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'is_current', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_education.is_current is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_education', 'is_current', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_education.is_current must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'description', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_education.description is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'description', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_education.description is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'description', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_education.description is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_education', 'description', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_education.description must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_education', 'created_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_education.created_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'created_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_education.created_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'created_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_education.created_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_education', 'created_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_education.created_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'updated_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_education.updated_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'updated_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_education.updated_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_education', 'updated_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_education.updated_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_education', 'updated_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_education.updated_at must not be granted'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.profile_experience', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_experience is missing'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.profile_experience', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_experience is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_experience', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_experience must not be granted'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.profile_experience', 'DELETE') THEN RAISE EXCEPTION 'postcheck: runtime DELETE on profile_experience is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_experience', 'TRUNCATE') THEN RAISE EXCEPTION 'postcheck: runtime TRUNCATE on profile_experience must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_experience', 'TRIGGER') THEN RAISE EXCEPTION 'postcheck: runtime TRIGGER on profile_experience must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_experience', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_experience must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_experience', 'MAINTAIN') THEN RAISE EXCEPTION 'postcheck: runtime MAINTAIN on profile_experience must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_experience', 'id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_experience.id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'id', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_experience.id is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'id', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_experience.id is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_experience', 'id', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_experience.id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_experience', 'account_id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_experience.account_id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'account_id', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_experience.account_id is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'account_id', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_experience.account_id is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_experience', 'account_id', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_experience.account_id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'position', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_experience.position is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'position', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_experience.position is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'position', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_experience.position is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_experience', 'position', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_experience.position must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'organization', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_experience.organization is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'organization', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_experience.organization is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'organization', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_experience.organization is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_experience', 'organization', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_experience.organization must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'title', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_experience.title is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'title', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_experience.title is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'title', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_experience.title is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_experience', 'title', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_experience.title must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'location', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_experience.location is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'location', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_experience.location is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'location', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_experience.location is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_experience', 'location', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_experience.location must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'start_year', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_experience.start_year is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'start_year', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_experience.start_year is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'start_year', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_experience.start_year is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_experience', 'start_year', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_experience.start_year must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'start_month', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_experience.start_month is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'start_month', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_experience.start_month is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'start_month', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_experience.start_month is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_experience', 'start_month', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_experience.start_month must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'end_year', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_experience.end_year is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'end_year', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_experience.end_year is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'end_year', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_experience.end_year is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_experience', 'end_year', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_experience.end_year must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'end_month', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_experience.end_month is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'end_month', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_experience.end_month is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'end_month', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_experience.end_month is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_experience', 'end_month', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_experience.end_month must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'is_current', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_experience.is_current is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'is_current', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_experience.is_current is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'is_current', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_experience.is_current is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_experience', 'is_current', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_experience.is_current must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'description', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_experience.description is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'description', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_experience.description is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'description', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_experience.description is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_experience', 'description', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_experience.description must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_experience', 'created_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_experience.created_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'created_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_experience.created_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'created_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_experience.created_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_experience', 'created_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_experience.created_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'updated_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_experience.updated_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'updated_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_experience.updated_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_experience', 'updated_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_experience.updated_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_experience', 'updated_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_experience.updated_at must not be granted'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.profile_skills', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_skills is missing'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.profile_skills', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_skills is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_skills', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_skills must not be granted'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.profile_skills', 'DELETE') THEN RAISE EXCEPTION 'postcheck: runtime DELETE on profile_skills is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_skills', 'TRUNCATE') THEN RAISE EXCEPTION 'postcheck: runtime TRUNCATE on profile_skills must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_skills', 'TRIGGER') THEN RAISE EXCEPTION 'postcheck: runtime TRIGGER on profile_skills must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_skills', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_skills must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_skills', 'MAINTAIN') THEN RAISE EXCEPTION 'postcheck: runtime MAINTAIN on profile_skills must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_skills', 'account_id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_skills.account_id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_skills', 'account_id', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_skills.account_id is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_skills', 'account_id', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_skills.account_id is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_skills', 'account_id', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_skills.account_id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_skills', 'skill_key', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_skills.skill_key must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_skills', 'skill_key', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_skills.skill_key is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_skills', 'skill_key', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_skills.skill_key is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_skills', 'skill_key', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_skills.skill_key must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_skills', 'skill', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_skills.skill must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_skills', 'skill', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_skills.skill is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_skills', 'skill', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_skills.skill is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_skills', 'skill', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_skills.skill must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_skills', 'level', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_skills.level must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_skills', 'level', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_skills.level is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_skills', 'level', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_skills.level is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_skills', 'level', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_skills.level must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_skills', 'position', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_skills.position must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_skills', 'position', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_skills.position is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_skills', 'position', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_skills.position is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_skills', 'position', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_skills.position must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_skills', 'created_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_skills.created_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_skills', 'created_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_skills.created_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_skills', 'created_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_skills.created_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_skills', 'created_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_skills.created_at must not be granted'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.profile_achievements', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_achievements is missing'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.profile_achievements', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_achievements is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_achievements', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_achievements must not be granted'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.profile_achievements', 'DELETE') THEN RAISE EXCEPTION 'postcheck: runtime DELETE on profile_achievements is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_achievements', 'TRUNCATE') THEN RAISE EXCEPTION 'postcheck: runtime TRUNCATE on profile_achievements must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_achievements', 'TRIGGER') THEN RAISE EXCEPTION 'postcheck: runtime TRIGGER on profile_achievements must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_achievements', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_achievements must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_achievements', 'MAINTAIN') THEN RAISE EXCEPTION 'postcheck: runtime MAINTAIN on profile_achievements must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_achievements.id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'id', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_achievements.id is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'id', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_achievements.id is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'id', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_achievements.id must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'account_id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_achievements.account_id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'account_id', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_achievements.account_id is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'account_id', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_achievements.account_id is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'account_id', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_achievements.account_id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'position', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_achievements.position is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'position', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_achievements.position is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'position', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_achievements.position is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'position', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_achievements.position must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'kind', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_achievements.kind is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'kind', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_achievements.kind is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'kind', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_achievements.kind is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'kind', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_achievements.kind must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'title', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_achievements.title is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'title', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_achievements.title is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'title', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_achievements.title is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'title', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_achievements.title must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'issuer', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_achievements.issuer is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'issuer', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_achievements.issuer is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'issuer', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_achievements.issuer is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'issuer', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_achievements.issuer must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'issued_year', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_achievements.issued_year is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'issued_year', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_achievements.issued_year is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'issued_year', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_achievements.issued_year is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'issued_year', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_achievements.issued_year must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'issued_month', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_achievements.issued_month is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'issued_month', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_achievements.issued_month is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'issued_month', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_achievements.issued_month is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'issued_month', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_achievements.issued_month must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'description', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_achievements.description is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'description', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_achievements.description is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'description', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_achievements.description is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'description', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_achievements.description must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'created_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_achievements.created_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'created_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_achievements.created_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'created_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_achievements.created_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'created_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_achievements.created_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'updated_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_achievements.updated_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'updated_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_achievements.updated_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'updated_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_achievements.updated_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_achievements', 'updated_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_achievements.updated_at must not be granted'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.profile_pictures', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_pictures is missing'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.profile_pictures', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_pictures is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_pictures', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_pictures must not be granted'; END IF;
  IF NOT has_table_privilege(v_runtime, 'upliftra.profile_pictures', 'DELETE') THEN RAISE EXCEPTION 'postcheck: runtime DELETE on profile_pictures is missing'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_pictures', 'TRUNCATE') THEN RAISE EXCEPTION 'postcheck: runtime TRUNCATE on profile_pictures must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_pictures', 'TRIGGER') THEN RAISE EXCEPTION 'postcheck: runtime TRIGGER on profile_pictures must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_pictures', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_pictures must not be granted'; END IF;
  IF has_table_privilege(v_runtime, 'upliftra.profile_pictures', 'MAINTAIN') THEN RAISE EXCEPTION 'postcheck: runtime MAINTAIN on profile_pictures must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'account_id', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_pictures.account_id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'account_id', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_pictures.account_id is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'account_id', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_pictures.account_id is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'account_id', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_pictures.account_id must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'version', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_pictures.version is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'version', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_pictures.version is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'version', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_pictures.version is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'version', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_pictures.version must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'object_key', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_pictures.object_key is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'object_key', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_pictures.object_key is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'object_key', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_pictures.object_key is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'object_key', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_pictures.object_key must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'content_type', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_pictures.content_type must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'content_type', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_pictures.content_type is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'content_type', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_pictures.content_type is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'content_type', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_pictures.content_type must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'byte_size', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_pictures.byte_size is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'byte_size', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_pictures.byte_size is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'byte_size', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_pictures.byte_size is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'byte_size', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_pictures.byte_size must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'width', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_pictures.width is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'width', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_pictures.width is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'width', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_pictures.width is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'width', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_pictures.width must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'height', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_pictures.height is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'height', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_pictures.height is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'height', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_pictures.height is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'height', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_pictures.height must not be granted'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'created_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_pictures.created_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'created_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_pictures.created_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'created_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_pictures.created_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'created_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_pictures.created_at must not be granted'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'updated_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on profile_pictures.updated_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'updated_at', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on profile_pictures.updated_at is missing'; END IF;
  IF NOT has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'updated_at', 'SELECT') THEN RAISE EXCEPTION 'postcheck: runtime SELECT on profile_pictures.updated_at is missing'; END IF;
  IF has_column_privilege(v_runtime, 'upliftra.profile_pictures', 'updated_at', 'REFERENCES') THEN RAISE EXCEPTION 'postcheck: runtime REFERENCES on profile_pictures.updated_at must not be granted'; END IF;
  IF (SELECT count(*) FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid WHERE c.relnamespace = 'upliftra'::regnamespace AND c.relname IN ('profile_pictures_object_key_key') AND i.indisunique AND i.indisvalid AND i.indisready) <> 1 THEN
    RAISE EXCEPTION 'postcheck: expected one valid unique object-key index';
  END IF;
  IF (SELECT count(*) FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid WHERE c.relnamespace = 'upliftra'::regnamespace AND c.relname IN ('legal_acceptances_explicit_key') AND i.indisunique AND i.indisvalid AND i.indisready AND i.indpred IS NOT NULL) <> 1 THEN
    RAISE EXCEPTION 'postcheck: expected one valid partial unique explicit-acceptance index';
  END IF;
  IF EXISTS (SELECT 1 FROM upliftra.legal_acceptances WHERE origin <> 'legacy') THEN
    RAISE EXCEPTION 'postcheck: legal_acceptances holds a row that is not legacy evidence';
  END IF;
  IF EXISTS (SELECT 1 FROM upliftra.legal_acceptances WHERE document = 'adult_eligibility') THEN
    RAISE EXCEPTION 'postcheck: legacy evidence must never include an adult eligibility declaration';
  END IF;
  IF (SELECT count(*) FROM upliftra.legal_acceptances) <> 2 * (SELECT count(*) FROM upliftra.accounts) THEN
    RAISE EXCEPTION 'postcheck: expected exactly two legacy rows (terms, privacy) per account';
  END IF;
  IF EXISTS (SELECT 1 FROM upliftra.accounts a
             WHERE NOT EXISTS (SELECT 1 FROM upliftra.legal_acceptances l WHERE l.account_id = a.id AND l.document = 'terms' AND l.version = a.terms_version AND l.origin = 'legacy' AND l.accepted_at = a.terms_accepted_at)
                OR NOT EXISTS (SELECT 1 FROM upliftra.legal_acceptances l WHERE l.account_id = a.id AND l.document = 'privacy' AND l.version = a.privacy_version AND l.origin = 'legacy' AND l.accepted_at = a.privacy_acknowledged_at)) THEN
    RAISE EXCEPTION 'postcheck: legacy evidence differs from the versions and timestamps recorded on accounts';
  END IF;
END $postcheck$;

-- ===== History (same transaction as the schema changes and grants above) =====
INSERT INTO upliftra.schema_migrations (version, name, checksum) VALUES ('0010', 'legal_acceptances', :'checksum');

-- ===== DOWN (documentation only; owner-executed after review, never automatically) =====
--   DROP TABLE upliftra.legal_acceptances;
--   REVOKE UPDATE (terms_version, terms_accepted_at, privacy_version, privacy_acknowledged_at) ON upliftra.accounts FROM <runtime role>;
--   DELETE FROM upliftra.schema_migrations WHERE version = '0010';
