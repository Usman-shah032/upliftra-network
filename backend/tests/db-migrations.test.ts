import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, it } from 'node:test'
import { is, SQL } from 'drizzle-orm'
import { getTableConfig, PgDialect, type PgTable } from 'drizzle-orm/pg-core'
import {
  ACCOUNT_TABLE_NAMES,
  DEFERRED_INDEXES,
  FORBIDDEN_RUNTIME_TABLE_PRIVILEGES,
  KNOWN_CONSTRAINTS,
  LEGAL_ACCEPTANCE_ORIGINS,
  LEGAL_DOCUMENTS,
  LEGAL_VERSION_PATTERN,
  MIGRATION_ENVIRONMENTS,
  MIGRATION_FILES,
  MIGRATION_LOCK_KEY,
  PROFILE_PICTURE_LIMITS,
  PROFILE_PICTURE_VERSION_PATTERN,
  RUNTIME_TABLE_GRANTS,
  type AccountTableName,
} from '../src/db/constants.js'
import { schema } from '../src/db/schema/index.js'
import { BACKEND_DIR, offlineGuard } from './helpers.js'

/**
 * OFFLINE: the migration files and journal are read as bytes and text and
 * compared with the constants and the Drizzle mirror. Nothing is executed
 * and nothing connects. Textual agreement between the SQL and the mirror is
 * evidence of consistency, not proof that PostgreSQL would create the same
 * catalog; that proof is the owner-run verification described in README.
 */

const MIGRATIONS_DIR = fileURLToPath(new URL('./db/migrations/', BACKEND_DIR))
const JOURNAL_PATH = fileURLToPath(new URL('./db/migrations/journal.json', BACKEND_DIR))
const GITATTRIBUTES_PATH = fileURLToPath(new URL('../.gitattributes', BACKEND_DIR))
const PACKAGE_JSON_PATH = fileURLToPath(new URL('./package.json', BACKEND_DIR))
const SCHEMA_INTEGRATION_TEST = 'tests/integration/local-db.schema.integration.test.ts'

interface JournalEntry {
  readonly version: string
  readonly name: string
  readonly file: string
  readonly sha256: string
}

interface Journal {
  readonly migrations: readonly JournalEntry[]
}

const SHA256_PATTERN = /^[0-9a-f]{64}$/
const VERSION_PATTERN = /^[0-9]{4}$/
const NAME_PATTERN = /^[a-z][a-z0-9_]{0,63}$/

/* ------------------------------------------------------------------------ */
/* Integrity helpers (pure functions over bytes, exercised on tampered copies) */
/* ------------------------------------------------------------------------ */

function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

/** Problems with one migration file against its journal entry. Empty means intact. */
export function validateJournalEntry(entry: JournalEntry, bytes: Buffer | undefined): string[] {
  const problems: string[] = []
  if (!VERSION_PATTERN.test(entry.version)) problems.push('version is not four digits')
  if (!NAME_PATTERN.test(entry.name)) problems.push('name is not a lower-case identifier')
  if (entry.file !== `${entry.version}_${entry.name}.sql`) problems.push('file name does not follow <version>_<name>.sql')
  if (!SHA256_PATTERN.test(entry.sha256)) problems.push('sha256 is not 64 lower-case hex characters')
  if (bytes === undefined) {
    problems.push('file is missing')
    return problems
  }
  if (bytes.length === 0) problems.push('file is empty')
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) problems.push('file starts with a UTF-8 BOM')
  if (bytes.includes(0x0d)) problems.push('file contains a carriage return (CRLF or CR line endings)')
  if (bytes.length > 0 && bytes[bytes.length - 1] !== 0x0a) problems.push('file does not end with a newline')
  if (bytes.length > 1 && bytes[bytes.length - 2] === 0x0a && bytes[bytes.length - 1] === 0x0a) problems.push('file ends with a blank line')
  if (!Buffer.from(bytes.toString('utf8'), 'utf8').equals(bytes)) problems.push('file is not valid UTF-8')
  for (const byte of bytes) {
    if (byte >= 0x80 || (byte < 0x20 && byte !== 0x0a)) {
      problems.push('file contains a non-ASCII or control byte')
      break
    }
  }
  if (SHA256_PATTERN.test(entry.sha256) && sha256(bytes) !== entry.sha256) problems.push('sha256 does not match the file bytes')
  if (bytes.toString('utf8').includes(entry.sha256)) problems.push('file embeds its own checksum')
  return problems
}

/** Problems with the journal as a whole plus the directory listing. Empty means intact. */
export function validateMigrationSet(journal: Journal, files: ReadonlyMap<string, Buffer>): string[] {
  const problems: string[] = []
  const entries = journal.migrations
  if (entries.length === 0) problems.push('journal is empty')
  const versions = entries.map((e) => e.version)
  if (new Set(versions).size !== versions.length) problems.push('duplicate version in journal')
  if (new Set(entries.map((e) => e.name)).size !== entries.length) problems.push('duplicate name in journal')
  if (new Set(entries.map((e) => e.file)).size !== entries.length) problems.push('duplicate file in journal')
  if (new Set(entries.map((e) => e.sha256)).size !== entries.length) problems.push('duplicate checksum in journal')
  entries.forEach((entry, index) => {
    const expected = String(index + 1).padStart(4, '0')
    if (entry.version !== expected) problems.push(`entry ${index} has version ${entry.version}; expected ${expected} (contiguous, ascending from 0001)`)
    for (const problem of validateJournalEntry(entry, files.get(entry.file))) problems.push(`${entry.file}: ${problem}`)
  })
  const listed = new Set(entries.map((e) => e.file))
  for (const name of files.keys()) {
    if (name.endsWith('.sql') && !listed.has(name)) problems.push(`${name}: present in the directory but missing from the journal`)
    if (!name.endsWith('.sql') && name !== 'journal.json') problems.push(`${name}: unexpected file in the migrations directory`)
  }
  return problems
}

/* ------------------------------------------------------------------------ */
/* SQL text helpers                                                           */
/* ------------------------------------------------------------------------ */

const DOLLAR_BLOCK = /DO \$(\w+)\$[\s\S]*?END \$\1\$;/g

function stripComments(text: string): string {
  return text
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('--'))
    .join('\n')
}

/** Comment lines removed and every `DO $tag$ ... END $tag$;` body replaced by a marker. */
function statementsOutsideBlocks(text: string): string[] {
  return stripComments(text)
    .replace(DOLLAR_BLOCK, 'DO_BLOCK')
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
}

const TRANSACTION_CONTROL = /^(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|START\s+TRANSACTION|END|RELEASE|PREPARE\s+TRANSACTION|ABORT)\b/i

/** Transaction-control lint: top-level statements only; PL/pgSQL BEGIN/END inside DO blocks is block syntax. */
export function findTransactionControl(text: string): string[] {
  const findings: string[] = []
  for (const statement of statementsOutsideBlocks(text)) {
    if (TRANSACTION_CONTROL.test(statement)) findings.push(statement.split('\n')[0]!)
  }
  // COMMIT/ROLLBACK are never legitimate anywhere, block bodies included (PL/pgSQL would reject them in a DO block under --single-transaction anyway).
  for (const word of ['COMMIT', 'ROLLBACK']) {
    if (new RegExp(`\\b${word}\\b`, 'i').test(stripComments(text))) findings.push(`${word} appears in the file`)
  }
  return findings
}

const FORBIDDEN_SQL: ReadonlyArray<readonly [string, RegExp]> = [
  ['CREATE EXTENSION', /\bCREATE\s+EXTENSION\b/i],
  ['CREATE SCHEMA', /\bCREATE\s+SCHEMA\b/i],
  ['CREATE FUNCTION', /\bCREATE\s+(OR\s+REPLACE\s+)?FUNCTION\b/i],
  ['CREATE PROCEDURE', /\bCREATE\s+(OR\s+REPLACE\s+)?PROCEDURE\b/i],
  ['CREATE TRIGGER', /\bCREATE\s+(OR\s+REPLACE\s+)?TRIGGER\b/i],
  ['CREATE POLICY', /\bCREATE\s+POLICY\b/i],
  ['CREATE DATABASE', /\bCREATE\s+DATABASE\b/i],
  ['CREATE ROLE/USER', /\bCREATE\s+(ROLE|USER|GROUP)\b/i],
  ['CREATE VIEW', /\bCREATE\s+(OR\s+REPLACE\s+)?(MATERIALIZED\s+)?VIEW\b/i],
  ['OR REPLACE', /\bOR\s+REPLACE\b/i],
  ['SECURITY DEFINER', /\bSECURITY\s+DEFINER\b/i],
  ['CONCURRENTLY', /\bCONCURRENTLY\b/i],
  ['VACUUM', /\bVACUUM\b/i],
  ['ALTER DEFAULT PRIVILEGES', /\bALTER\s+DEFAULT\s+PRIVILEGES\b/i],
  ['ALTER SYSTEM', /\bALTER\s+SYSTEM\b/i],
  ['ALTER ROLE/USER/DATABASE/SCHEMA', /\bALTER\s+(ROLE|USER|DATABASE|SCHEMA)\b/i],
  ['TABLESPACE', /\bTABLESPACE\b/i],
  ['DROP', /\bDROP\s/i],
  ['TRUNCATE statement', /^\s*TRUNCATE\b/im],
  ['ROW LEVEL SECURITY', /\bROW\s+LEVEL\s+SECURITY\b/i],
  ['uuidv7()', /\buuidv7\s*\(/i],
  ['uuidv4()', /\buuidv4\s*\(/i],
  ['uuid-ossp', /uuid_generate_v/i],
  ['psql meta-command', /^\s*\\/m],
  ['SET ROLE', /\bSET\s+(LOCAL\s+|SESSION\s+)?ROLE\b/i],
  ['SET SESSION AUTHORIZATION', /\bSESSION\s+AUTHORIZATION\b/i],
  ['GRANT TO PUBLIC', /\bTO\s+PUBLIC\b/i],
  ['WITH GRANT OPTION', /\bWITH\s+GRANT\s+OPTION\b/i],
  ['GRANT ALL', /\bGRANT\s+ALL\b/i],
  ['ALL TABLES/SEQUENCES IN SCHEMA', /\bALL\s+(TABLES|SEQUENCES|FUNCTIONS|ROUTINES)\s+IN\s+SCHEMA\b/i],
  ['sequence grant', /\bON\s+SEQUENCE\b/i],
  ['schema grant', /\bON\s+SCHEMA\b/i],
  ['REVOKE (handled by preconditions, not silently)', /^\s*REVOKE\b/im],
  ['COPY', /^\s*COPY\b/im],
  ['dblink/postgres_fdw', /\b(dblink|postgres_fdw)\b/i],
  ['pg_sleep', /\bpg_sleep\b/i],
  ['pg_read/write file', /\bpg_(read|write)_(binary_)?file\b/i],
  ['LISTEN/NOTIFY', /^\s*(LISTEN|NOTIFY)\b/im],
  ['connection string', /\bpostgres(ql)?:\/\//i],
  ['Supabase host', /supabase\.(co|com|in)\b/i],
  ['pooler host', /\bpooler\b/i],
  ['certificate path', /\.(crt|pem)\b/i],
  ['password', /\bpassword\s*=/i],
  ['project-ref role suffix', /upliftra_app\.[a-z]{20}/],
]

/** The only psql meta-commands a migration may contain, exactly as written (every other backslash line is forbidden). */
export const ALLOWED_PSQL_SETTINGS = ['\\set ON_ERROR_STOP on', '\\set ON_ERROR_ROLLBACK off'] as const

/**
 * Statements permitted in exactly one named migration, each exactly as written (a whole line,
 * no leading or trailing space, upper case, schema-qualified). `findForbiddenSql` drops these
 * lines for that file only, before the forbidden-pattern scan; every other line of that file and
 * every line of every other file stays under the full rule set.
 *
 * 0008: Supabase can enable row security on a newly created table, so the file states the
 * intended state for the five private profile tables it creates, and for nothing else. The
 * `ROW LEVEL SECURITY` rule is otherwise unchanged: enabling, forcing, touching an existing
 * table, a policy, a role change or the same statement in another file remain forbidden.
 *
 * 0009: the same statement for the one private picture-metadata table it creates.
 *
 * 0010: the same statement for the one legal-acceptance history table it creates.
 */
export const PERMITTED_STATEMENTS_BY_FILE: Readonly<Record<string, readonly string[]>> = {
  '0008_profiles.sql': [
    'ALTER TABLE upliftra.profiles DISABLE ROW LEVEL SECURITY;',
    'ALTER TABLE upliftra.profile_education DISABLE ROW LEVEL SECURITY;',
    'ALTER TABLE upliftra.profile_experience DISABLE ROW LEVEL SECURITY;',
    'ALTER TABLE upliftra.profile_skills DISABLE ROW LEVEL SECURITY;',
    'ALTER TABLE upliftra.profile_achievements DISABLE ROW LEVEL SECURITY;',
  ],
  '0009_profile_pictures.sql': ['ALTER TABLE upliftra.profile_pictures DISABLE ROW LEVEL SECURITY;'],
  '0010_legal_acceptances.sql': ['ALTER TABLE upliftra.legal_acceptances DISABLE ROW LEVEL SECURITY;'],
}

/**
 * Grants a migration may make on a table created by an EARLIER file, each exactly as the
 * parser renders it. Everything else must be granted in the file that creates the table.
 *
 * 0010: the re-acceptance transaction of the legal consent system must move the four
 * latest-accepted legal columns of `accounts` forward; nothing else on `accounts` changes
 * (table-level UPDATE and DELETE stay ungranted), and no other file grants across files.
 */
export const CROSS_FILE_GRANTS: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {
  '0010_legal_acceptances.sql': { accounts: ['UPDATE(terms_version,terms_accepted_at,privacy_version,privacy_acknowledged_at)'] },
}

/**
 * Forbidden operations and leaked environment details, searched in the whole file including
 * block bodies (comment lines, string literals, the two allowed psql settings and, for the one
 * file that has them, the exact permitted statements excluded).
 */
export function findForbiddenSql(text: string, permitted: readonly string[] = []): string[] {
  const body = stripComments(text)
    .split('\n')
    .filter((line) => !(ALLOWED_PSQL_SETTINGS as readonly string[]).includes(line) && !permitted.includes(line))
    .join('\n')
    .replace(/'(?:[^'\n]|'')*'/g, "''")
  return FORBIDDEN_SQL.filter(([, pattern]) => pattern.test(body)).map(([label]) => label)
}

/* ------------------------------------------------------------------------ */
/* Parsed structure of a migration                                           */
/* ------------------------------------------------------------------------ */

interface ParsedColumn {
  readonly name: string
  readonly type: string
  readonly collation?: string
  readonly identity?: 'always'
  readonly notNull: boolean
  readonly default?: string
}

interface ParsedTable {
  readonly name: string
  readonly columns: ParsedColumn[]
  readonly primaryKey?: { name: string; columns: string[] }
  readonly uniques: { name: string; columns: string[] }[]
  readonly foreignKeys: { name: string; columns: string[]; references: string; foreignColumns: string[]; onDelete: string }[]
  readonly checks: { name: string; expression: string }[]
}

interface ParsedIndex {
  readonly name: string
  readonly table: string
  readonly unique: boolean
  readonly columns: string[]
  readonly where?: string
}

interface ParsedGrant {
  readonly table: string
  readonly privileges: { name: string; columns?: string[] }[]
  readonly grantee: string
}

interface ParsedMigration {
  readonly entry: JournalEntry
  readonly bytes: Buffer
  readonly text: string
  readonly lines: string[]
  readonly preamble: string
  readonly precheck: string
  readonly history: string
  readonly postcheck: string
  readonly tables: ParsedTable[]
  readonly indexes: ParsedIndex[]
  readonly grants: ParsedGrant[]
}

const COLUMN_LINE = /^(\w+) (uuid|text|timestamptz|boolean|bytea|inet|bigint|smallint)( COLLATE "C")?( GENERATED ALWAYS AS IDENTITY)?( NOT NULL)?( DEFAULT (.+))?$/
const PK_LINE = /^CONSTRAINT (\w+) PRIMARY KEY \(([\w, ]+)\)$/
const UNIQUE_LINE = /^CONSTRAINT (\w+) UNIQUE \(([\w, ]+)\)$/
const FK_LINE = /^CONSTRAINT (\w+) FOREIGN KEY \(([\w, ]+)\) REFERENCES upliftra\.(\w+) \(([\w, ]+)\) ON DELETE (CASCADE|SET NULL)$/
const CHECK_LINE = /^CONSTRAINT (\w+) CHECK \((.+)\)$/
const CREATE_TABLE = /^CREATE TABLE upliftra\.(\w+) \(\n([\s\S]*?)\n\);$/gm
const CREATE_INDEX = /^CREATE (UNIQUE )?INDEX (\w+) ON upliftra\.(\w+) \(([^)]+)\)(?: WHERE (.+))?;$/gm
const GRANT_LINE = /^GRANT (.+) ON upliftra\.(\w+) TO (.+);$/gm

function splitList(list: string): string[] {
  return list.split(',').map((s) => s.trim())
}

function parseTable(name: string, body: string): ParsedTable {
  const table: ParsedTable = { name, columns: [], uniques: [], foreignKeys: [], checks: [] }
  let primaryKey: ParsedTable['primaryKey']
  for (const raw of body.split('\n')) {
    const line = raw.trim().replace(/,$/, '')
    let m: RegExpMatchArray | null
    if ((m = COLUMN_LINE.exec(line))) {
      table.columns.push({
        name: m[1]!,
        type: m[2]!,
        ...(m[3] ? { collation: 'C' } : {}),
        ...(m[4] ? { identity: 'always' as const } : {}),
        notNull: m[5] !== undefined,
        ...(m[7] !== undefined ? { default: m[7] } : {}),
      })
    } else if ((m = PK_LINE.exec(line))) {
      assert.equal(primaryKey, undefined, `${name}: two primary keys`)
      primaryKey = { name: m[1]!, columns: splitList(m[2]!) }
    } else if ((m = UNIQUE_LINE.exec(line))) {
      table.uniques.push({ name: m[1]!, columns: splitList(m[2]!) })
    } else if ((m = FK_LINE.exec(line))) {
      table.foreignKeys.push({ name: m[1]!, columns: splitList(m[2]!), references: m[3]!, foreignColumns: splitList(m[4]!), onDelete: m[5]! })
    } else if ((m = CHECK_LINE.exec(line))) {
      table.checks.push({ name: m[1]!, expression: m[2]! })
    } else {
      assert.fail(`${name}: unrecognised line in CREATE TABLE: ${line}`)
    }
  }
  return { ...table, ...(primaryKey ? { primaryKey } : {}) }
}

function section(lines: string[], startMarker: string, endMarker: string, label: string): string {
  const start = lines.findIndex((l) => l.startsWith(startMarker))
  const end = lines.findIndex((l, i) => i > start && l.startsWith(endMarker))
  assert.ok(start >= 0 && end > start, `${label}: markers ${startMarker} / ${endMarker} not found in order`)
  return lines.slice(start, end).join('\n')
}

function block(text: string, tag: string, label: string): string {
  const m = new RegExp(`^DO \\$${tag}\\$\\n[\\s\\S]*?^END \\$${tag}\\$;$`, 'm').exec(text)
  assert.ok(m, `${label}: DO $${tag}$ block not found`)
  return m[0]
}

function parseMigration(entry: JournalEntry, bytes: Buffer): ParsedMigration {
  const text = bytes.toString('utf8')
  const lines = text.split('\n')
  const label = entry.file
  const tables: ParsedTable[] = []
  for (const m of text.matchAll(CREATE_TABLE)) tables.push(parseTable(m[1]!, m[2]!))
  const indexes: ParsedIndex[] = []
  for (const m of text.matchAll(CREATE_INDEX)) {
    indexes.push({ name: m[2]!, table: m[3]!, unique: m[1] !== undefined, columns: splitList(m[4]!), ...(m[5] ? { where: m[5] } : {}) })
  }
  const grants: ParsedGrant[] = []
  for (const m of text.matchAll(GRANT_LINE)) {
    const privileges = m[1]!.split(/,(?![^(]*\))/).map((p) => {
      const pm = /^(\w+)(?: \(([\w, ]+)\))?$/.exec(p.trim())
      assert.ok(pm, `${label}: unrecognised privilege ${p}`)
      return { name: pm[1]!, ...(pm[2] ? { columns: splitList(pm[2]) } : {}) }
    })
    grants.push({ table: m[2]!, privileges, grantee: m[3]! })
  }
  return {
    entry,
    bytes,
    text,
    lines,
    preamble: section(lines, '-- ===== Preamble', '-- ===== This migration', label),
    precheck: block(text, 'precheck', label),
    history: block(text, 'history', label),
    postcheck: block(text, 'postcheck', label),
    tables,
    indexes,
    grants,
  }
}

/* ------------------------------------------------------------------------ */
/* Load once                                                                  */
/* ------------------------------------------------------------------------ */

const journal = JSON.parse(readFileSync(JOURNAL_PATH, 'utf8')) as Journal
const directory = new Map<string, Buffer>()
for (const name of readdirSync(MIGRATIONS_DIR)) directory.set(name, readFileSync(`${MIGRATIONS_DIR}${name}`))
const migrations: ParsedMigration[] = journal.migrations.map((entry) => parseMigration(entry, directory.get(entry.file) ?? Buffer.alloc(0)))
const byVersion = new Map(migrations.map((m) => [m.entry.version, m]))
const sqlTables = new Map(migrations.flatMap((m) => m.tables).map((t) => [t.name, t]))
const sqlIndexes = migrations.flatMap((m) => m.indexes)

const dialect = new PgDialect()
const MIRROR: Readonly<Record<AccountTableName, PgTable>> = {
  schema_migrations: schema.schemaMigrations,
  accounts: schema.accounts,
  account_passwords: schema.accountPasswords,
  account_roles: schema.accountRoles,
  admin_roles: schema.adminRoles,
  sessions: schema.sessions,
  account_tokens: schema.accountTokens,
  account_events: schema.accountEvents,
  registration_intents: schema.registrationIntents,
  profiles: schema.profiles,
  profile_education: schema.profileEducation,
  profile_experience: schema.profileExperience,
  profile_skills: schema.profileSkills,
  profile_achievements: schema.profileAchievements,
  profile_pictures: schema.profilePictures,
  legal_acceptances: schema.legalAcceptances,
}

function renderDefault(value: unknown): string {
  if (is(value, SQL)) return dialect.sqlToQuery(value).sql
  if (typeof value === 'string') return `'${value}'`
  return String(value)
}

function normaliseSqlType(type: string): string {
  return type === 'timestamptz' ? 'timestamp with time zone' : type
}

/* ------------------------------------------------------------------------ */
/* Tests                                                                      */
/* ------------------------------------------------------------------------ */

describe('migration files and journal (offline)', () => {
  it('runs under the offline network guard', () => {
    assert.equal(offlineGuard().installed, true)
  })

  it('journal lists exactly the ten approved migrations, contiguous and in order, matching MIGRATION_FILES', () => {
    assert.deepEqual(
      journal.migrations.map(({ version, name }) => ({ version, name })),
      MIGRATION_FILES.map(({ version, name }) => ({ version, name })),
    )
    assert.equal(journal.migrations.length, 10)
    assert.deepEqual(Object.keys(journal), ['migrations'])
    for (const entry of journal.migrations) assert.deepEqual(Object.keys(entry), ['version', 'name', 'file', 'sha256'])
    // Digests are not frozen here: the shared preamble and precondition block legitimately change every file.
    // Integrity is established by validateMigrationSet (journal digest = file digest, in order) below.
    for (const entry of journal.migrations) assert.match(entry.sha256, /^[0-9a-f]{64}$/, entry.file)
  })

  it('journal, files and directory listing are mutually consistent (no problems reported)', () => {
    assert.deepEqual(validateMigrationSet(journal, directory), [])
    assert.deepEqual(
      [...directory.keys()].sort(),
      ['0001_schema_migrations.sql', '0002_accounts.sql', '0003_roles.sql', '0004_sessions.sql', '0005_account_tokens.sql', '0006_account_events.sql', '0007_registration_intents.sql', '0008_profiles.sql', '0009_profile_pictures.sql', '0010_legal_acceptances.sql', 'journal.json'],
    )
  })

  it('every SHA-256 in the journal equals the digest of the exact file bytes', () => {
    for (const m of migrations) assert.equal(sha256(m.bytes), m.entry.sha256, m.entry.file)
  })

  it('every file is UTF-8 without BOM, LF-only, printable ASCII, with exactly one final newline', () => {
    for (const m of migrations) {
      assert.equal(m.bytes.includes(0x0d), false, `${m.entry.file} contains CR`)
      assert.notDeepEqual([...m.bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf], `${m.entry.file} has a BOM`)
      assert.equal(m.bytes[m.bytes.length - 1], 0x0a, `${m.entry.file} lacks a final newline`)
      assert.notEqual(m.bytes[m.bytes.length - 2], 0x0a, `${m.entry.file} ends with a blank line`)
      assert.ok(m.bytes.every((b) => b === 0x0a || (b >= 0x20 && b < 0x7f)), `${m.entry.file} contains non-printable or non-ASCII bytes`)
    }
    const journalBytes = directory.get('journal.json')!
    assert.equal(journalBytes.includes(0x0d), false, 'journal.json contains CR')
    assert.equal(journalBytes[journalBytes.length - 1], 0x0a, 'journal.json lacks a final newline')
    assert.equal(journalBytes.toString('utf8'), `${JSON.stringify(journal, null, 2)}\n`, 'journal.json is not canonical two-space JSON')
  })

  describe('tamper detection (synthetic copies, the real files are untouched)', () => {
    const intact = migrations[1]!
    it('reports an altered byte', () => {
      const altered = Buffer.from(intact.bytes)
      altered[altered.indexOf(0x61)] = 0x62
      assert.deepEqual(validateJournalEntry(intact.entry, altered), ['sha256 does not match the file bytes'])
    })
    it('reports CRLF line endings and a trailing blank line, and the changed digest', () => {
      const crlf = Buffer.from(intact.text.replace(/\n/g, '\r\n'), 'utf8')
      assert.deepEqual(validateJournalEntry(intact.entry, crlf), ['file contains a carriage return (CRLF or CR line endings)', 'file contains a non-ASCII or control byte', 'sha256 does not match the file bytes'])
      const blank = Buffer.concat([intact.bytes, Buffer.from('\n')])
      assert.deepEqual(validateJournalEntry(intact.entry, blank), ['file ends with a blank line', 'sha256 does not match the file bytes'])
    })
    it('reports a BOM, a missing final newline and non-UTF-8 bytes', () => {
      const bom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), intact.bytes])
      assert.ok(validateJournalEntry(intact.entry, bom).includes('file starts with a UTF-8 BOM'))
      const chopped = intact.bytes.subarray(0, intact.bytes.length - 1)
      assert.ok(validateJournalEntry(intact.entry, chopped).includes('file does not end with a newline'))
      const invalid = Buffer.concat([intact.bytes.subarray(0, 10), Buffer.from([0xff, 0xfe]), intact.bytes.subarray(10)])
      const problems = validateJournalEntry(intact.entry, invalid)
      assert.ok(problems.includes('file is not valid UTF-8'))
      assert.ok(problems.includes('file contains a non-ASCII or control byte'))
    })
    it('reports a missing file, a malformed checksum and a file embedding its own checksum', () => {
      assert.deepEqual(validateJournalEntry(intact.entry, undefined), ['file is missing'])
      assert.ok(validateJournalEntry({ ...intact.entry, sha256: 'ABC' }, intact.bytes).includes('sha256 is not 64 lower-case hex characters'))
      const embedding = Buffer.from(`${intact.text}-- ${intact.entry.sha256}\n`, 'utf8')
      const problems = validateJournalEntry(intact.entry, embedding)
      assert.ok(problems.includes('file embeds its own checksum'))
      assert.ok(problems.includes('sha256 does not match the file bytes'))
    })
    it('reports a missing journal entry, an unlisted file, a duplicate version and wrong ordering', () => {
      const entries = journal.migrations
      const withoutLast = { migrations: entries.slice(0, -1) }
      assert.ok(validateMigrationSet(withoutLast, directory).includes('0010_legal_acceptances.sql: present in the directory but missing from the journal'))
      const filesWithoutOne = new Map(directory)
      filesWithoutOne.delete('0003_roles.sql')
      assert.ok(validateMigrationSet(journal, filesWithoutOne).includes('0003_roles.sql: file is missing'))
      const duplicated = { migrations: [...entries, { ...entries[2]!, name: 'roles_again', file: '0003_roles_again.sql' }] }
      const dupProblems = validateMigrationSet(duplicated, directory)
      assert.ok(dupProblems.includes('duplicate version in journal'))
      assert.ok(dupProblems.includes('duplicate checksum in journal'))
      const reordered = { migrations: [entries[1]!, entries[0]!, ...entries.slice(2)] }
      assert.ok(validateMigrationSet(reordered, directory).some((p) => p.startsWith('entry 0 has version 0002')))
      const renamed = { migrations: entries.map((e, i) => (i === 0 ? { ...e, file: 'bootstrap.sql' } : e)) }
      assert.ok(validateMigrationSet(renamed, directory).includes('0001_schema_migrations.sql: present in the directory but missing from the journal'))
      const stray = new Map(directory)
      stray.set('notes.txt', Buffer.from('x'))
      assert.ok(validateMigrationSet(journal, stray).includes('notes.txt: unexpected file in the migrations directory'))
    })
  })

  describe('structure shared by every migration', () => {
    const first = migrations[0]!

    it('has the same preamble bytes in every file: in-file psql settings, pg_catalog search_path, bounded timeouts, psql literal variables, transaction guard', () => {
      assert.equal(
        first.preamble,
        [
          '-- ===== Preamble (byte-identical in every migration) =====================',
          '-- psql settings repeated in the file: a forgotten -v ON_ERROR_STOP=1, or ON_ERROR_ROLLBACK from a',
          '-- psqlrc read because -X was forgotten, must not turn a failed check into a skipped statement.',
          "-- Both lines are psql meta-commands; any other client rejects them (and the :'variable' syntax",
          '-- below) as a syntax error before executing anything, which is the intended fail-closed outcome.',
          '\\set ON_ERROR_STOP on',
          '\\set ON_ERROR_ROLLBACK off',
          'SET LOCAL search_path = pg_catalog;',
          "SET LOCAL lock_timeout = '15s';",
          "SET LOCAL statement_timeout = '120s';",
          "SET LOCAL upliftra.runtime_role = :'runtime_role';",
          "SET LOCAL upliftra.checksum = :'checksum';",
          '-- Transaction guard. SET LOCAL has no effect outside a transaction block, so the setting above is',
          '-- absent (or reset to empty) exactly when psql runs without --single-transaction. With ON_ERROR_STOP',
          '-- on, this raise ends the script before any DDL. It cannot distinguish --single-transaction from an',
          '-- explicit BEGIN typed by the owner; both are transaction blocks and both are acceptable.',
          'DO $txguard$',
          'BEGIN',
          "  IF coalesce(current_setting('upliftra.checksum', true), '') = '' THEN",
          "    RAISE EXCEPTION 'migration refused: not inside a transaction block (SET LOCAL had no effect); run psql -X -v ON_ERROR_STOP=1 --single-transaction -v runtime_role=<role> -v checksum=<sha256> -f <file>';",
          '  END IF;',
          'END $txguard$;',
          '',
        ].join('\n'),
      )
      for (const m of migrations) assert.equal(m.preamble, first.preamble, m.entry.file)
    })

    it('fails closed when psql is invoked incorrectly: in-file ON_ERROR_STOP/ON_ERROR_ROLLBACK precede every statement and the transaction guard precedes every DDL, grant and insert', () => {
      for (const m of migrations) {
        const firstSql = m.lines.findIndex((l) => l.trim() !== '' && !l.startsWith('--') && !l.startsWith('\\'))
        const stop = m.lines.indexOf('\\set ON_ERROR_STOP on')
        const rollback = m.lines.indexOf('\\set ON_ERROR_ROLLBACK off')
        assert.ok(stop >= 0 && rollback >= 0 && stop < firstSql && rollback < firstSql, `${m.entry.file}: psql settings precede the first SQL statement`)
        assert.equal(m.lines.filter((l) => l.startsWith('\\')).length, 2, `${m.entry.file}: exactly two meta-command lines`)
        const guardStart = m.lines.indexOf('DO $txguard$')
        const guardEnd = m.lines.indexOf('END $txguard$;')
        assert.ok(guardStart > stop && guardEnd > guardStart, `${m.entry.file}: transaction guard block present once`)
        assert.equal(m.lines.filter((l) => l === 'DO $txguard$').length, 1, m.entry.file)
        const firstAction = m.lines.findIndex((l) => /^(CREATE|GRANT|INSERT|DO \$precheck\$|DO \$history\$)/.test(l))
        assert.ok(firstAction > guardEnd, `${m.entry.file}: nothing acts before the guard`)
        // The guard depends on the variable psql substitutes into the preamble; both psql variables are referenced.
        assert.ok(m.text.includes(":'checksum'") && m.text.includes(":'runtime_role'"), m.entry.file)
        assert.ok(block(m.text, 'txguard', m.entry.file).includes("coalesce(current_setting('upliftra.checksum', true), '') = ''"), m.entry.file)
      }
    })

    it('has a byte-identical precondition block in every file', () => {
      for (const m of migrations) assert.equal(m.precheck, first.precheck, m.entry.file)
    })

    it('precondition block takes the transaction advisory lock without waiting and checks the exact approved identity', () => {
      const p = first.precheck
      assert.ok(p.includes(`IF NOT pg_try_advisory_xact_lock(${MIGRATION_LOCK_KEY}) THEN`))
      assert.ok(!/pg_advisory_lock\(/.test(p), 'blocking advisory lock is not allowed')
      const rows = MIGRATION_ENVIRONMENTS.map((e) => `('${e.database}', '${e.migratorRole}', '${e.runtimeRole}')`)
      assert.ok(p.includes(`IF (v_database, v_migrator, v_runtime) NOT IN (\n       ${rows.join(',\n       ')}) THEN`), 'approved (database, migrator, runtime) rows')
      assert.ok(p.includes("v_migrator     text := current_user::text;"))
      assert.ok(p.includes("v_database     text := current_database()::text;"))
      assert.ok(p.includes('IF session_user::text <> v_migrator THEN'), 'session_user must equal current_user')
      assert.ok(p.includes("RAISE EXCEPTION 'migration % refused: runtime role % does not exist'"))
    })

    it('precondition block requires LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS for both roles', () => {
      const p = first.precheck
      const flags = 'rolcanlogin AND NOT rolsuper AND NOT rolcreatedb\n                   AND NOT rolcreaterole AND NOT rolreplication AND NOT rolbypassrls'
      assert.equal(p.split(flags).length - 1, 2, 'role flag predicate for migrator and runtime')
    })

    it('precondition block refuses any membership held BY the approved roles, directly or transitively, and bounds membership IN them to SUPERUSER or CREATEROLE administrators', () => {
      const p = first.precheck
      // Direct: the approved roles hold no membership at all (an empty member set has no indirect path either).
      assert.ok(p.includes('IF EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member IN (v_migrator_oid, v_runtime_oid)) THEN'))
      // Transitive, server-resolved: pg_has_role(..., 'MEMBER') follows every chain regardless of INHERIT/SET.
      assert.ok(p.includes("AND (r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolbypassrls OR r.rolname LIKE 'pg\\_%')"))
      assert.ok(p.includes("AND (pg_has_role(v_migrator_oid, r.oid, 'MEMBER') OR pg_has_role(v_runtime_oid, r.oid, 'MEMBER'))"))
      assert.ok(p.includes("IF pg_has_role(v_migrator_oid, v_runtime_oid, 'MEMBER') OR pg_has_role(v_runtime_oid, v_migrator_oid, 'MEMBER') THEN"))
      assert.ok(!/pg_has_role\([^)]*'(USAGE|SET)'\)/.test(p), "only the 'MEMBER' mode, which ignores INHERIT and SET, is used")
      // Direction: members OF the approved roles (m.roleid) are checked for administrator attributes, not forbidden.
      assert.ok(p.includes('FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.member'))
      assert.ok(p.includes('WHERE m.roleid IN (v_migrator_oid, v_runtime_oid) AND NOT (r.rolsuper OR r.rolcreaterole)'))
      assert.ok(p.includes('a role that is neither SUPERUSER nor CREATEROLE is a member of % or %'))
      // The superseded, direct-only predicate is gone.
      assert.ok(!p.includes('AND (r.rolsuper OR r.oid IN (v_migrator_oid, v_runtime_oid))'))
      const code = stripComments(p).replace(/'(?:[^'\n]|'')*'/g, "''")
      assert.ok(
        !/\bSET\s+ROLE\b/i.test(code) && !/\bGRANT\b/i.test(code) && !/\bREVOKE\b/i.test(code) && !/\b(CREATE|ALTER|DROP)\s+ROLE\b/i.test(code),
        'the precheck inspects memberships and never changes them (comments and messages excluded)',
      )
    })

    it('precondition block requires schema upliftra to exist, be owned by the migrator exactly, and grant nothing beyond the two roles', () => {
      const p = first.precheck
      assert.ok(p.includes("SELECT oid, nspowner INTO v_schema_oid, v_schema_owner FROM pg_namespace WHERE nspname = 'upliftra';"))
      assert.ok(p.includes("RAISE EXCEPTION 'migration % refused: schema upliftra does not exist'"))
      assert.ok(p.includes('IF v_schema_owner <> v_migrator_oid THEN'), 'ownership is exact, never weakened')
      assert.ok(p.includes("IF NOT has_schema_privilege(v_migrator_oid, v_schema_oid, 'CREATE') OR NOT has_schema_privilege(v_migrator_oid, v_schema_oid, 'USAGE') THEN"))
      assert.ok(p.includes("IF NOT has_schema_privilege(v_runtime_oid, v_schema_oid, 'USAGE') THEN"))
      assert.ok(p.includes("IF has_schema_privilege(v_runtime_oid, v_schema_oid, 'CREATE') THEN"))
      assert.ok(p.includes('CROSS JOIN LATERAL aclexplode(n.nspacl) a'))
      assert.ok(p.includes('AND a.grantee NOT IN (v_migrator_oid, v_runtime_oid)'))
    })

    it('precondition block fails when any default ACL exists for the migrator (any schema) or for schema upliftra (any role)', () => {
      assert.ok(first.precheck.includes('SELECT 1 FROM pg_default_acl d WHERE d.defaclrole = v_migrator_oid OR d.defaclnamespace = v_schema_oid'))
      assert.ok(!/ALTER DEFAULT PRIVILEGES/i.test(first.text), 'default privileges are never changed by a migration')
    })

    it('precondition block validates the checksum variable format and the effective search_path', () => {
      assert.ok(first.precheck.includes("IF v_checksum !~ '^[0-9a-f]{64}$' THEN"))
      assert.ok(first.precheck.includes("IF current_setting('search_path') <> 'pg_catalog' THEN"))
    })

    it('sets its own version and name with SET LOCAL and uses only SET LOCAL (never session-wide SET)', () => {
      for (const m of migrations) {
        assert.ok(m.lines.includes(`SET LOCAL upliftra.migration_version = '${m.entry.version}';`), m.entry.file)
        assert.ok(m.lines.includes(`SET LOCAL upliftra.migration_name = '${m.entry.name}';`), m.entry.file)
        for (const statement of statementsOutsideBlocks(m.text)) {
          if (/^SET\b/i.test(statement)) assert.match(statement, /^SET LOCAL /, `${m.entry.file}: ${statement}`)
        }
      }
    })

    it('contains no transaction control (BEGIN/COMMIT/ROLLBACK/SAVEPOINT/END/RELEASE) outside PL/pgSQL block syntax', () => {
      for (const m of migrations) {
        assert.deepEqual(findTransactionControl(m.text), [], m.entry.file)
        assert.ok(m.precheck.includes('\nBEGIN\n') && m.precheck.includes('\nEND $precheck$;'), 'PL/pgSQL BEGIN/END is present and tolerated by the lint')
      }
    })

    it('transaction-control lint itself distinguishes top-level statements from PL/pgSQL blocks', () => {
      assert.deepEqual(findTransactionControl('DO $x$\nBEGIN\n  RAISE NOTICE \'ok\';\nEND $x$;\nCREATE TABLE upliftra.t (id int);\n'), [])
      assert.deepEqual(findTransactionControl('BEGIN;\nCREATE TABLE upliftra.t (id int);\nCOMMIT;\n'), ['BEGIN', 'COMMIT', 'COMMIT appears in the file'])
      assert.deepEqual(findTransactionControl('SAVEPOINT a;\nROLLBACK TO a;\n'), ['SAVEPOINT a', 'ROLLBACK TO a', 'ROLLBACK appears in the file'])
      assert.deepEqual(findTransactionControl('START TRANSACTION;\nEND;\n'), ['START TRANSACTION', 'END'])
      assert.deepEqual(findTransactionControl('DO $x$\nBEGIN\n  COMMIT;\nEND $x$;\n'), ['COMMIT appears in the file'])
      assert.deepEqual(findTransactionControl('-- BEGIN; in a comment is fine\nSELECT 1;\n'), [])
    })

    it('contains no forbidden operations, extensions, non-transactional DDL, role changes, hosts, credentials or project references', () => {
      for (const m of migrations) assert.deepEqual(findForbiddenSql(m.text, PERMITTED_STATEMENTS_BY_FILE[m.entry.file] ?? []), [], m.entry.file)
      assert.deepEqual(findForbiddenSql('CREATE EXTENSION IF NOT EXISTS pgcrypto;'), ['CREATE EXTENSION'])
      assert.deepEqual(findForbiddenSql('CREATE INDEX CONCURRENTLY i ON t (c);'), ['CONCURRENTLY'])
      assert.deepEqual(findForbiddenSql('GRANT SELECT ON upliftra.accounts TO PUBLIC;'), ['GRANT TO PUBLIC'])
      assert.deepEqual(findForbiddenSql('DROP TABLE upliftra.accounts;'), ['DROP'])
      assert.deepEqual(findForbiddenSql("SELECT uuidv7();"), ['uuidv7()'])
      assert.deepEqual(findForbiddenSql('\\connect postgres'), ['psql meta-command'])
      assert.deepEqual(findForbiddenSql('\\set ON_ERROR_STOP on\n\\set ON_ERROR_ROLLBACK off\nSELECT 1;'), [])
      assert.deepEqual(findForbiddenSql('\\set ON_ERROR_STOP off'), ['psql meta-command'])
      assert.deepEqual(findForbiddenSql('\\set ON_ERROR_ROLLBACK on'), ['psql meta-command'])
      assert.deepEqual(findForbiddenSql('  \\set ON_ERROR_STOP on'), ['psql meta-command'])
      assert.deepEqual(findForbiddenSql('\\i other.sql'), ['psql meta-command'])
      assert.deepEqual(findForbiddenSql('\\! rm -rf /'), ['psql meta-command'])
      assert.deepEqual(findForbiddenSql('-- DROP TABLE in a comment is documentation'), [])
    })

    it('grants only to the psql identifier variable :"runtime_role", never to a literal role, PUBLIC or with grant option', () => {
      for (const m of migrations) {
        for (const g of m.grants) assert.equal(g.grantee, ':"runtime_role"', `${m.entry.file}: ${g.table}`)
        assert.ok(!/\bGRANT\b(?![^\n]*TO :"runtime_role";)/.test(stripComments(m.text).replace(DOLLAR_BLOCK, '')), `${m.entry.file}: every GRANT targets :"runtime_role"`)
      }
    })

    it('records history exactly once, after the grants and post-conditions, with the external checksum variable, and never embeds its own hash', () => {
      for (const m of migrations) {
        const insert = `INSERT INTO upliftra.schema_migrations (version, name, checksum) VALUES ('${m.entry.version}', '${m.entry.name}', :'checksum');`
        const occurrences = m.lines.filter((l) => l.startsWith('INSERT INTO upliftra.schema_migrations'))
        assert.deepEqual(occurrences, [insert], m.entry.file)
        const insertAt = m.lines.indexOf(insert)
        const postcheckEnd = m.lines.indexOf('END $postcheck$;')
        const lastGrant = m.lines.reduce((last, l, i) => (l.startsWith('GRANT ') ? i : last), -1)
        const lastDdl = m.lines.reduce((last, l, i) => (l.startsWith('CREATE ') ? i : last), -1)
        assert.ok(postcheckEnd < insertAt, `${m.entry.file}: history is recorded after the post-conditions`)
        assert.ok(lastGrant < postcheckEnd, `${m.entry.file}: grants precede the post-conditions`)
        assert.ok(lastDdl < Math.max(lastGrant, 0) || lastGrant === -1, `${m.entry.file}: DDL precedes grants`)
        assert.ok(lastDdl < postcheckEnd, `${m.entry.file}: DDL precedes the post-conditions`)
        assert.equal(m.text.includes(m.entry.sha256), false, `${m.entry.file} embeds its own checksum`)
        const afterInsert = m.lines.slice(insertAt + 1).filter((l) => l.trim() !== '')
        assert.ok(afterInsert.every((l) => l.startsWith('--')), `${m.entry.file}: only the DOWN comment follows the history insert`)
      }
    })

    it('0001 bootstraps the history table only into an empty schema; later files require the complete prior history with journal checksums and no extra rows', () => {
      const bootstrap = byVersion.get('0001')!
      assert.ok(bootstrap.history.includes("IF to_regclass('upliftra.schema_migrations') IS NOT NULL THEN"))
      assert.ok(bootstrap.history.includes("WHERE relnamespace = 'upliftra'::regnamespace AND relkind IN ('r', 'p', 'v', 'm', 'S', 'f')"))
      for (const m of migrations.slice(1)) {
        const prior = journal.migrations.filter((e) => e.version < m.entry.version)
        const rows = prior.map((e) => `      ('${e.version}', '${e.name}', '${e.sha256}')`).join(',\n')
        assert.ok(m.history.includes(`    FROM (VALUES\n${rows}\n    ) AS expected(version, name, checksum)`), `${m.entry.file}: expected history rows`)
        assert.ok(m.history.includes('WHERE m.version = expected.version AND m.name = expected.name AND m.checksum = expected.checksum'), m.entry.file)
        const list = prior.map((e) => `'${e.version}'`).join(', ')
        assert.ok(m.history.includes(`WHERE m.version NOT IN (${list});`), `${m.entry.file}: no unexpected history rows`)
        assert.ok(m.history.includes('IF v_missing <> 0 OR v_extra <> 0 THEN'), m.entry.file)
        assert.ok(m.history.includes("IF to_regclass('upliftra.schema_migrations') IS NULL THEN"), m.entry.file)
        for (const table of m.tables) assert.ok(m.history.includes(`to_regclass('upliftra.${table.name}') IS NOT NULL`), `${m.entry.file}: refuses if ${table.name} exists`)
      }
    })

    it('post-condition block verifies ownership, ACL grantees (table and column), forbidden privileges and the created relation count', () => {
      for (const m of migrations) {
        const p = m.postcheck
        const names = m.tables.map((t) => `'${t.name}'`).join(', ')
        assert.ok(p.includes(`AND c.relname IN (${names}) LOOP`), m.entry.file)
        assert.ok(p.includes('IF (SELECT relowner FROM pg_class WHERE oid = r.oid) <> v_owner_oid THEN'), m.entry.file)
        assert.ok(p.includes('CROSS JOIN LATERAL aclexplode(c.relacl) a'), m.entry.file)
        assert.ok(p.includes('CROSS JOIN LATERAL aclexplode(att.attacl) a'), m.entry.file)
        assert.ok(p.includes('a.grantee NOT IN (v_owner_oid, v_runtime_oid)'), m.entry.file)
        for (const priv of FORBIDDEN_RUNTIME_TABLE_PRIVILEGES) assert.ok(p.includes(`has_table_privilege(v_runtime, r.oid, '${priv}')`), `${m.entry.file}: ${priv}`)
        assert.ok(p.includes(`AND c.relname IN (${names})) <> ${m.tables.length} THEN`), m.entry.file)
      }
    })
  })

  describe('privilege matrix', () => {
    /** The runtime privilege matrix as the files leave it, after every file up to and including `upTo` (all files by default). */
    function parsedMatrix(upTo = '9999'): Record<string, { select: boolean; insert: 'all' | string[] | false; update: string[] | false; delete: boolean }> {
      const matrix: Record<string, { select: boolean; insert: 'all' | string[] | false; update: string[] | false; delete: boolean }> = {}
      for (const table of ACCOUNT_TABLE_NAMES) matrix[table] = { select: false, insert: false, update: false, delete: false }
      for (const m of migrations) {
        if (m.entry.version > upTo) continue
        for (const g of m.grants) {
          const row = matrix[g.table]
          assert.ok(row, `${m.entry.file}: grant on unknown table ${g.table}`)
          for (const p of g.privileges) {
            switch (p.name) {
              case 'SELECT':
                assert.equal(p.columns, undefined)
                row.select = true
                break
              case 'INSERT':
                row.insert = p.columns ?? 'all'
                break
              case 'UPDATE':
                assert.ok(p.columns, `${g.table}: UPDATE must be column-level`)
                // Column lists accumulate in migration order: 0010 adds the four legal columns of accounts to 0002's five.
                for (const column of p.columns) assert.ok(!(row.update || []).includes(column), `${m.entry.file}: UPDATE on ${g.table}.${column} granted twice`)
                row.update = [...(row.update || []), ...p.columns]
                break
              case 'DELETE':
                assert.equal(p.columns, undefined)
                row.delete = true
                break
              default:
                assert.fail(`${m.entry.file}: unexpected privilege ${p.name} on ${g.table}`)
            }
          }
        }
      }
      return matrix
    }

    it('GRANT statements equal RUNTIME_TABLE_GRANTS exactly, per table and per column', () => {
      const expected = Object.fromEntries(
        Object.entries(RUNTIME_TABLE_GRANTS).map(([table, g]) => [
          table,
          { select: g.select, insert: Array.isArray(g.insert) ? [...g.insert] : g.insert, update: g.update ? [...g.update] : false, delete: g.delete },
        ]),
      )
      assert.deepEqual(parsedMatrix(), expected)
    })

    it('grants nothing on schema_migrations, nothing on sequences or the schema, and no TRUNCATE/TRIGGER/REFERENCES', () => {
      assert.deepEqual(byVersion.get('0001')!.grants, [])
      for (const m of migrations) {
        assert.ok(!m.grants.some((g) => g.table === 'schema_migrations'), m.entry.file)
        assert.ok(!/\b(USAGE|TRUNCATE|TRIGGER|REFERENCES|MAINTAIN)\b/.test(m.grants.map((g) => g.privileges.map((p) => p.name).join(' ')).join(' ')), m.entry.file)
      }
    })

    it('each granted table has a matching grant in the same file that creates it, except the declared cross-file grants, which are exactly as declared', () => {
      const render = (g: ParsedGrant) => g.privileges.map((p) => (p.columns ? `${p.name}(${p.columns.join(',')})` : p.name))
      for (const m of migrations) {
        const created = new Set(m.tables.map((t) => t.name))
        const allowed = CROSS_FILE_GRANTS[m.entry.file] ?? {}
        const crossFile: Record<string, string[]> = {}
        for (const g of m.grants) {
          if (created.has(g.table)) continue
          assert.ok(Object.hasOwn(allowed, g.table), `${m.entry.file}: grants on ${g.table} must live in the file that creates it`)
          crossFile[g.table] = [...(crossFile[g.table] ?? []), ...render(g)]
        }
        assert.deepEqual(crossFile, allowed, `${m.entry.file}: cross-file grants are exactly the declared ones`)
      }
      assert.deepEqual(Object.keys(CROSS_FILE_GRANTS), ['0010_legal_acceptances.sql'])
      // The declared exception is column-level UPDATE only: no SELECT, INSERT, DELETE or table-level UPDATE across files.
      for (const grants of Object.values(CROSS_FILE_GRANTS)) for (const list of Object.values(grants)) for (const p of list) assert.match(p, /^UPDATE\([\w,]+\)$/)
    })

    it('post-condition block asserts the positive and negative privilege matrix for every created table and column, as the matrix stands after that file', () => {
      for (const m of migrations) {
        // A later file may widen a column list (0010 on accounts); each file's post-conditions describe the state it leaves.
        const asOf = parsedMatrix(m.entry.version)
        for (const table of m.tables) {
          const grant = asOf[table.name]!
          const p = m.postcheck
          const tablePriv = (priv: string, granted: boolean) =>
            granted
              ? `IF NOT has_table_privilege(v_runtime, 'upliftra.${table.name}', '${priv}') THEN RAISE EXCEPTION 'postcheck: runtime ${priv} on ${table.name} is missing'; END IF;`
              : `IF has_table_privilege(v_runtime, 'upliftra.${table.name}', '${priv}') THEN RAISE EXCEPTION 'postcheck: runtime ${priv} on ${table.name} must not be granted'; END IF;`
          assert.ok(p.includes(tablePriv('SELECT', grant.select)), `${table.name} SELECT`)
          assert.ok(p.includes(tablePriv('INSERT', grant.insert === 'all')), `${table.name} INSERT`)
          assert.ok(p.includes(tablePriv('UPDATE', false)), `${table.name} UPDATE (table-level never granted)`)
          assert.ok(p.includes(tablePriv('DELETE', grant.delete)), `${table.name} DELETE`)
          const columnPriv = (column: string, priv: string, granted: boolean) =>
            granted
              ? `IF NOT has_column_privilege(v_runtime, 'upliftra.${table.name}', '${column}', '${priv}') THEN RAISE EXCEPTION 'postcheck: runtime ${priv} on ${table.name}.${column} is missing'; END IF;`
              : `IF has_column_privilege(v_runtime, 'upliftra.${table.name}', '${column}', '${priv}') THEN RAISE EXCEPTION 'postcheck: runtime ${priv} on ${table.name}.${column} must not be granted'; END IF;`
          for (const column of table.columns) {
            assert.ok(p.includes(columnPriv(column.name, 'UPDATE', grant.update !== false && grant.update.includes(column.name))), `${table.name}.${column.name} UPDATE`)
            if (grant.insert !== 'all') {
              assert.ok(p.includes(columnPriv(column.name, 'INSERT', grant.insert !== false && grant.insert.includes(column.name))), `${table.name}.${column.name} INSERT`)
            }
            if (!grant.select) assert.ok(p.includes(columnPriv(column.name, 'SELECT', false)), `${table.name}.${column.name} SELECT`)
          }
        }
      }
      const events = byVersion.get('0006')!.postcheck
      assert.ok(events.includes("IF to_regclass('upliftra.account_events_id_seq') IS NULL THEN"))
      assert.ok(events.includes("has_sequence_privilege(v_runtime, 'upliftra.account_events_id_seq', 'USAGE') OR has_sequence_privilege(v_runtime, 'upliftra.account_events_id_seq', 'SELECT') OR has_sequence_privilege(v_runtime, 'upliftra.account_events_id_seq', 'UPDATE')"))
    })
  })

  describe('SQL versus Drizzle mirror (textual comparison; catalog equivalence is proven only by the owner-run verification)', () => {

    it('creates exactly the sixteen approved tables, each in exactly one file, in dependency order', () => {
      assert.deepEqual([...sqlTables.keys()].sort(), [...ACCOUNT_TABLE_NAMES].sort())
      assert.deepEqual(
        migrations.map((m) => m.tables.map((t) => t.name)),
        [
          ['schema_migrations'],
          ['accounts', 'account_passwords'],
          ['account_roles', 'admin_roles'],
          ['sessions'],
          ['account_tokens'],
          ['account_events'],
          ['registration_intents'],
          ['profiles', 'profile_education', 'profile_experience', 'profile_skills', 'profile_achievements'],
          ['profile_pictures'],
          ['legal_acceptances'],
        ],
      )
      const seen = new Set<string>()
      for (const m of migrations) {
        for (const t of m.tables) {
          for (const fk of t.foreignKeys) assert.ok(seen.has(fk.references) || t.name === fk.references, `${t.name} references ${fk.references} before it exists`)
          seen.add(t.name)
        }
      }
    })

    for (const tableName of ACCOUNT_TABLE_NAMES) {
      it(`${tableName}: columns, types, nullability, defaults and identity match`, () => {
        const sqlTable = sqlTables.get(tableName)!
        const config = getTableConfig(MIRROR[tableName])
        assert.deepEqual(
          sqlTable.columns.map((c) => c.name),
          config.columns.map((c) => c.name),
        )
        for (const [i, sqlColumn] of sqlTable.columns.entries()) {
          const column = config.columns[i]!
          assert.equal(column.getSQLType(), normaliseSqlType(sqlColumn.type), `${tableName}.${sqlColumn.name} type`)
          assert.equal(column.notNull, sqlColumn.notNull, `${tableName}.${sqlColumn.name} NOT NULL`)
          assert.equal(column.hasDefault, sqlColumn.default !== undefined || sqlColumn.identity !== undefined, `${tableName}.${sqlColumn.name} default presence`)
          if (sqlColumn.default !== undefined) assert.equal(renderDefault(column.default), sqlColumn.default, `${tableName}.${sqlColumn.name} default`)
          assert.equal(column.generatedIdentity?.type, sqlColumn.identity, `${tableName}.${sqlColumn.name} identity`)
        }
      })

      it(`${tableName}: primary key, unique constraints, foreign keys and named CHECKs match`, () => {
        const sqlTable = sqlTables.get(tableName)!
        const config = getTableConfig(MIRROR[tableName])
        assert.deepEqual(
          config.primaryKeys.map((pk) => ({ name: pk.getName(), columns: pk.columns.map((c) => c.name) })),
          [sqlTable.primaryKey],
        )
        assert.deepEqual(
          config.uniqueConstraints.map((u) => ({ name: u.getName(), columns: u.columns.map((c) => c.name) })),
          sqlTable.uniques,
        )
        assert.deepEqual(
          config.foreignKeys.map((fk) => {
            const ref = fk.reference()
            return {
              name: fk.getName(),
              columns: ref.columns.map((c) => c.name),
              references: getTableConfig(ref.foreignTable).name,
              foreignColumns: ref.foreignColumns.map((c) => c.name),
              onDelete: fk.onDelete === 'set null' ? 'SET NULL' : fk.onDelete?.toUpperCase(),
            }
          }),
          sqlTable.foreignKeys,
        )
        assert.deepEqual(
          config.checks.map((c) => ({ name: c.name, expression: dialect.sqlToQuery(c.value).sql })),
          sqlTable.checks,
        )
      })
    }

    it('indexes (names, uniqueness, columns, ordering, partial predicates) match, and each lives in the file creating its table', () => {
      const mirrorIndexes = ACCOUNT_TABLE_NAMES.flatMap((tableName) =>
        getTableConfig(MIRROR[tableName]).indexes.map((index) => ({
          name: index.config.name,
          table: tableName,
          unique: index.config.unique,
          columns: index.config.columns.map((c) => {
            const indexed = c as { name?: string; indexConfig?: { order?: string } }
            return `${indexed.name}${indexed.indexConfig?.order === 'desc' ? ' DESC' : ''}`
          }),
          ...(index.config.where ? { where: dialect.sqlToQuery(index.config.where).sql } : {}),
        })),
      )
      assert.deepEqual(sqlIndexes, mirrorIndexes)
      for (const m of migrations) {
        const created = new Set(m.tables.map((t) => t.name))
        for (const index of m.indexes) assert.ok(created.has(index.table), `${m.entry.file}: index ${index.name} on a table created elsewhere`)
      }
    })

    it('every constraint and unique index name appears in KNOWN_CONSTRAINTS with the right table and kind, and vice versa', () => {
      const fromSql: Record<string, { table: string; kind: string }> = {}
      for (const t of sqlTables.values()) {
        if (t.primaryKey) fromSql[t.primaryKey.name] = { table: t.name, kind: 'primary_key' }
        for (const u of t.uniques) fromSql[u.name] = { table: t.name, kind: 'unique' }
        for (const fk of t.foreignKeys) fromSql[fk.name] = { table: t.name, kind: 'foreign_key' }
        for (const c of t.checks) fromSql[c.name] = { table: t.name, kind: 'check' }
      }
      for (const index of sqlIndexes) if (index.unique) fromSql[index.name] = { table: index.table, kind: 'unique' }
      assert.deepEqual(fromSql, KNOWN_CONSTRAINTS)
    })

    it('canonical email columns and the skill key carry COLLATE "C" in SQL (not representable in the Drizzle mirror, documented)', () => {
      for (const [table, column] of [['accounts', 'email'], ['account_tokens', 'email'], ['registration_intents', 'email'], ['profile_skills', 'skill_key']] as const) {
        const c = sqlTables.get(table)!.columns.find((x) => x.name === column)!
        assert.equal(c.collation, 'C', `${table}.${column}`)
        assert.equal(c.type, 'text')
      }
      const collated = migrations.flatMap((m) => m.tables.flatMap((t) => t.columns.filter((c) => c.collation).map((c) => `${t.name}.${c.name}`)))
      assert.deepEqual(collated, ['accounts.email', 'account_tokens.email', 'registration_intents.email', 'profile_skills.skill_key'])
      // Identical canonical-form CHECKs on every address column.
      const emailChecks = (table: string) =>
        ['lowercase', 'ascii', 'length', 'shape'].map((rule) => sqlTables.get(table)!.checks.find((c) => c.name === `${table}_email_${rule}_check`)!.expression)
      assert.deepEqual(emailChecks('account_tokens'), emailChecks('accounts'))
      assert.deepEqual(emailChecks('registration_intents'), emailChecks('accounts'))
    })

    it('is email-first: accounts require a verified address, registration proof is pre-account and unlinked, tokens are reset-only', () => {
      const accounts = sqlTables.get('accounts')!
      const verified = accounts.columns.find((c) => c.name === 'email_verified_at')!
      assert.equal(verified.notNull, true)
      assert.equal(verified.default, undefined, 'the completion INSERT must set it explicitly')
      assert.equal(accounts.checks.find((c) => c.name === 'accounts_email_verified_at_check')!.expression, 'email_verified_at <= created_at')
      const accountsPostcheck = byVersion.get('0002')!.postcheck
      assert.ok(accountsPostcheck.includes("'email_verified_at', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on accounts.email_verified_at must not be granted'"))
      const intents = sqlTables.get('registration_intents')!
      assert.deepEqual(intents.foreignKeys, [])
      assert.deepEqual(intents.uniques.map((u) => u.name), ['registration_intents_email_key', 'registration_intents_token_hash_key'])
      assert.deepEqual(intents.columns.map((c) => c.name), ['id', 'email', 'token_hash', 'created_at', 'issued_at', 'expires_at', 'issue_count'])
      assert.equal(intents.columns.find((c) => c.name === 'issue_count')!.type, 'smallint')
      assert.equal(sqlIndexes.some((i) => i.table === 'registration_intents'), false, 'the two unique constraints are the only indexes')
      const tokens = sqlTables.get('account_tokens')!
      assert.equal(tokens.checks.find((c) => c.name === 'account_tokens_purpose_check')!.expression, "purpose IN ('password_reset')")
      const text = migrations.map((m) => stripComments(m.text)).join('\n')
      assert.ok(!/email_verification/.test(text), 'no email-verification purpose or event survives in executable SQL')
      assert.ok(!/email_verified'/.test(text))
    })

    it('the partial unique token index allows at most one unconsumed, non-superseded token per account and purpose', () => {
      const index = sqlIndexes.find((i) => i.name === 'account_tokens_one_live_per_purpose')!
      assert.deepEqual(index, {
        name: 'account_tokens_one_live_per_purpose',
        table: 'account_tokens',
        unique: true,
        columns: ['account_id', 'purpose'],
        where: 'consumed_at IS NULL AND superseded_at IS NULL',
      })
    })

    it('every foreign key column leads an index or the primary key, no index is duplicated, and deferred indexes are absent', () => {
      const leading = new Set<string>()
      for (const t of sqlTables.values()) if (t.primaryKey) leading.add(`${t.name}.${t.primaryKey.columns[0]}`)
      for (const i of sqlIndexes) leading.add(`${i.table}.${i.columns[0]!.replace(' DESC', '')}`)
      for (const t of sqlTables.values()) for (const fk of t.foreignKeys) assert.ok(leading.has(`${t.name}.${fk.columns[0]}`), `${t.name}.${fk.columns[0]} needs an index for FK maintenance`)
      const signatures = sqlIndexes.map((i) => `${i.table}(${i.columns.join(',')})${i.where ?? ''}`)
      for (const t of sqlTables.values()) {
        if (t.primaryKey) signatures.push(`${t.name}(${t.primaryKey.columns.join(',')})`)
        for (const u of t.uniques) signatures.push(`${t.name}(${u.columns.join(',')})`)
      }
      assert.equal(new Set(signatures).size, signatures.length, 'duplicate index definitions')
      for (const deferred of DEFERRED_INDEXES) {
        const present = sqlIndexes.some((i) => i.table === deferred.table && i.columns.join(',') === deferred.columns.join(','))
        assert.equal(present, false, `${deferred.table}(${deferred.columns.join(',')}) is documented as deferred`)
      }
    })

    it('uses only PostgreSQL 17 built-ins: gen_random_uuid(), now(), current_user, identity columns, no extensions', () => {
      const text = migrations.map((m) => stripComments(m.text)).join('\n')
      const defaults = new Set(migrations.flatMap((m) => m.tables.flatMap((t) => t.columns.map((c) => c.default).filter((d): d is string => d !== undefined))))
      assert.deepEqual([...defaults].sort(), ["'active'", "'image/jpeg'", "'pending'", "'private'", '1', 'current_user', 'false', 'gen_random_uuid()', 'now()'])
      assert.ok(!/\bEXTENSION\b/i.test(text))
      assert.ok(!/\bserial\b/i.test(text), 'identity columns instead of serial')
    })

    it('account_tokens: a consumed token must have been consumed before it expired (CHECK in 0005, mirrored in Drizzle, registered in KNOWN_CONSTRAINTS)', () => {
      const tokens = migrations.find((m) => m.entry.name === 'account_tokens')!
      assert.ok(tokens.text.includes('CONSTRAINT account_tokens_consumed_before_expiry_check CHECK (consumed_at IS NULL OR consumed_at <= expires_at),'))
      assert.ok(tokens.text.includes('CONSTRAINT account_tokens_consumed_at_check CHECK (consumed_at IS NULL OR consumed_at >= created_at),'))
      assert.ok(!/superseded_at\s*<=\s*expires_at/.test(tokens.text), 'issuance supersedes expired tokens too, so superseded_at is deliberately unbounded')
      assert.deepEqual(KNOWN_CONSTRAINTS.account_tokens_consumed_before_expiry_check, { table: 'account_tokens', kind: 'check' })
    })

    it('0006 states the identity-sequence behaviour as expected and pending owner verification, never as confirmed', () => {
      const events = migrations.find((m) => m.entry.name === 'account_events')!
      assert.ok(events.text.includes('This is NOT yet verified'))
      assert.ok(events.text.includes('owner-executed runtime INSERT test belongs to Phase 7B3-C under its own approval'))
      assert.ok(!/confirmed by the owner-run/i.test(events.text))
      for (const m of migrations) assert.ok(!/\bON SEQUENCE\b/.test(stripComments(m.text)), `${m.entry.file}: no sequence grant`)
    })
  })

  describe('row security: 0008 states the intended state of its own tables explicitly; nothing else is allowed', () => {
    const profiles = byVersion.get('0008')!
    const permitted = PERMITTED_STATEMENTS_BY_FILE['0008_profiles.sql']!
    const existingTables = migrations.filter((m) => m.entry.version < '0008').flatMap((m) => m.tables.map((t) => t.name))
    const grantTargetRule = /\bGRANT\b(?![^\n]*TO :"runtime_role";)/

    it('the allowance names 0008, 0009 and 0010 only and is exactly one DISABLE statement per table 0008 creates, each present exactly once', () => {
      assert.deepEqual(Object.keys(PERMITTED_STATEMENTS_BY_FILE), ['0008_profiles.sql', '0009_profile_pictures.sql', '0010_legal_acceptances.sql'])
      assert.deepEqual(
        [...permitted],
        profiles.tables.map((t) => `ALTER TABLE upliftra.${t.name} DISABLE ROW LEVEL SECURITY;`),
      )
      for (const statement of permitted) assert.equal(profiles.lines.filter((l) => l === statement).length, 1, statement)
      assert.equal(existingTables.length, 9)
    })

    it('the five permitted statements are allowed in 0008, and only there: the rule still fires on 0008 without the allowance and the files without an allowance carry no such statement', () => {
      assert.deepEqual(findForbiddenSql(profiles.text), ['ROW LEVEL SECURITY'])
      assert.deepEqual(findForbiddenSql(profiles.text, permitted), [])
      for (const m of migrations) {
        if (m.entry.version === '0008' || m.entry.version === '0009' || m.entry.version === '0010') continue
        assert.equal(PERMITTED_STATEMENTS_BY_FILE[m.entry.file], undefined, m.entry.file)
        assert.deepEqual(findForbiddenSql(m.text), [], m.entry.file)
        assert.ok(!/ROW\s+LEVEL\s+SECURITY/i.test(stripComments(m.text)), `${m.entry.file}: no row-security statement at all`)
        // The allowance is per file: the identical statement appended to any other file remains forbidden.
        assert.deepEqual(findForbiddenSql(`${m.text}${permitted[0]}\n`, PERMITTED_STATEMENTS_BY_FILE[m.entry.file] ?? []), ['ROW LEVEL SECURITY'], m.entry.file)
      }
    })

    it('each permitted statement follows the CREATE TABLE of its own table and precedes every GRANT, and 0008 contains no other ALTER', () => {
      const firstGrant = profiles.lines.findIndex((l) => l.startsWith('GRANT '))
      for (const [i, statement] of permitted.entries()) {
        const at = profiles.lines.indexOf(statement)
        const created = profiles.lines.indexOf(`CREATE TABLE upliftra.${profiles.tables[i]!.name} (`)
        assert.ok(created >= 0 && created < at && at < firstGrant, statement)
      }
      const alters = statementsOutsideBlocks(profiles.text).filter((s) => /^ALTER\b/i.test(s))
      assert.deepEqual(alters, permitted.map((s) => s.slice(0, -1)))
    })

    it('top-level statements of 0008 are exactly: SET LOCAL, five DO blocks, five CREATE TABLE, four CREATE UNIQUE INDEX, five ALTER TABLE, nine GRANT and one INSERT', () => {
      const withoutPsqlSettings = profiles.lines.filter((l) => !(ALLOWED_PSQL_SETTINGS as readonly string[]).includes(l)).join('\n')
      const statements = stripComments(withoutPsqlSettings)
        .replace(DOLLAR_BLOCK, 'DO_BLOCK;')
        .split(';')
        .map((s) => s.trim())
        .filter((s) => s.length > 0)
      const kinds = statements.map((s) => {
        const m = /^(SET LOCAL|DO_BLOCK|CREATE TABLE|CREATE UNIQUE INDEX|ALTER TABLE|GRANT|INSERT INTO)\b/.exec(s)
        assert.ok(m, `unexpected top-level statement in 0008: ${s.split('\n')[0]}`)
        return m[1]
      })
      const counts: Record<string, number> = {}
      for (const kind of kinds) counts[kind] = (counts[kind] ?? 0) + 1
      assert.deepEqual(counts, { 'SET LOCAL': 7, DO_BLOCK: 5, 'CREATE TABLE': 5, 'CREATE UNIQUE INDEX': 4, 'ALTER TABLE': 5, GRANT: 9, 'INSERT INTO': 1 })
      assert.deepEqual(
        profiles.lines.filter((l) => /^DO \$\w+\$$/.test(l)),
        ['DO $txguard$', 'DO $precheck$', 'DO $history$', 'DO $schemaguard$', 'DO $postcheck$'],
      )
    })

    it('a similar statement on any existing authentication table remains forbidden, on its own and when appended to 0008 with the allowance applied', () => {
      for (const table of existingTables) {
        const statement = `ALTER TABLE upliftra.${table} DISABLE ROW LEVEL SECURITY;`
        assert.deepEqual(findForbiddenSql(statement, permitted), ['ROW LEVEL SECURITY'], statement)
        assert.deepEqual(findForbiddenSql(`${profiles.text}${statement}\n`, permitted), ['ROW LEVEL SECURITY'], `${statement} appended to 0008`)
      }
    })

    it('every other row-security change remains forbidden: enable, force, no force, lower case, spacing, unqualified or other schema, and ALTER TABLE itself is not a general allowance', () => {
      for (const statement of [
        'ALTER TABLE upliftra.profiles ENABLE ROW LEVEL SECURITY;',
        'ALTER TABLE upliftra.profiles FORCE ROW LEVEL SECURITY;',
        'ALTER TABLE upliftra.profiles NO FORCE ROW LEVEL SECURITY;',
        'alter table upliftra.profiles disable row level security;',
        '  ALTER TABLE upliftra.profiles DISABLE ROW LEVEL SECURITY;',
        'ALTER TABLE upliftra.profiles  DISABLE ROW LEVEL SECURITY;',
        'ALTER TABLE upliftra.profiles DISABLE ROW LEVEL SECURITY; ',
        'ALTER TABLE profiles DISABLE ROW LEVEL SECURITY;',
        'ALTER TABLE public.profiles DISABLE ROW LEVEL SECURITY;',
        'ALTER TABLE upliftra.profiles DISABLE ROW LEVEL SECURITY, ENABLE ROW LEVEL SECURITY;',
      ]) {
        assert.deepEqual(findForbiddenSql(statement, permitted), ['ROW LEVEL SECURITY'], statement)
      }
      assert.deepEqual(findForbiddenSql('ALTER TABLE upliftra.profiles DROP COLUMN about;', permitted), ['DROP'])
      assert.deepEqual(findForbiddenSql('ALTER TABLE upliftra.profiles SET TABLESPACE fast;', permitted), ['TABLESPACE'])
    })

    it('policies, role changes, SET ROLE, session authorization, role grants and transaction control remain forbidden in canonical migrations', () => {
      assert.deepEqual(findForbiddenSql('CREATE POLICY owner_only ON upliftra.profiles USING (true);', permitted), ['CREATE POLICY'])
      assert.deepEqual(findForbiddenSql('CREATE POLICY owner_only ON upliftra.accounts FOR SELECT USING (true);', permitted), ['CREATE POLICY'])
      assert.deepEqual(findForbiddenSql('ALTER ROLE upliftra_app BYPASSRLS;', permitted), ['ALTER ROLE/USER/DATABASE/SCHEMA'])
      assert.deepEqual(findForbiddenSql('ALTER USER upliftra_migrator SUPERUSER;', permitted), ['ALTER ROLE/USER/DATABASE/SCHEMA'])
      assert.deepEqual(findForbiddenSql('CREATE ROLE intruder LOGIN;', permitted), ['CREATE ROLE/USER'])
      assert.deepEqual(findForbiddenSql('SET LOCAL ROLE upliftra_migrator;', permitted), ['SET ROLE'])
      assert.deepEqual(findForbiddenSql('SET ROLE upliftra_migrator;', permitted), ['SET ROLE'])
      assert.deepEqual(findForbiddenSql('SET SESSION AUTHORIZATION postgres;', permitted), ['SET SESSION AUTHORIZATION'])
      assert.deepEqual(findForbiddenSql('ALTER DEFAULT PRIVILEGES IN SCHEMA upliftra GRANT SELECT ON TABLES TO upliftra_app;', permitted), ['ALTER DEFAULT PRIVILEGES'])
      assert.ok(grantTargetRule.test('GRANT upliftra_migrator TO postgres WITH SET TRUE;'), 'a role grant to a literal role violates the grant-target rule')
      assert.ok(grantTargetRule.test('GRANT SELECT ON upliftra.profiles TO upliftra_app;'), 'a literal grantee violates the grant-target rule')
      assert.ok(!grantTargetRule.test(stripComments(profiles.text).replace(DOLLAR_BLOCK, '')), '0008 grants only to :"runtime_role"')
      assert.deepEqual(findTransactionControl('BEGIN;\nSET LOCAL ROLE upliftra_migrator;\nCOMMIT;\n'), ['BEGIN', 'COMMIT', 'COMMIT appears in the file'])
    })

    it('the SQL Editor execution variant can never pass as a canonical file: its bootstrap lines are forbidden and a stray file in the directory is reported', () => {
      // The owner-run variant (kept outside db/migrations) replaces the psql variables with literals, adds
      // BEGIN/COMMIT and `SET LOCAL ROLE upliftra_migrator`; each of those is rejected here, so the only
      // bytes the journal, the history row and this lint ever describe are the canonical file's.
      const bootstrap = 'BEGIN;\nSET LOCAL search_path = pg_catalog;\nSET LOCAL ROLE upliftra_migrator;\n'
      assert.deepEqual(findForbiddenSql(bootstrap, permitted), ['SET ROLE'])
      assert.deepEqual(findTransactionControl(bootstrap), ['BEGIN'])
      const stray = new Map(directory)
      stray.set('0008_supabase_editor_REVIEW_ONLY.sql', Buffer.from(bootstrap))
      assert.ok(validateMigrationSet(journal, stray).includes('0008_supabase_editor_REVIEW_ONLY.sql: present in the directory but missing from the journal'))
      assert.ok(!directory.has('0008_supabase_editor_REVIEW_ONLY.sql') && !directory.has('0008_review_manifest.json'))
    })

    it('the schema guard and the post-conditions verify row security, policies, routines, ownership and the exact relation sets through the catalog, before and after the DDL', () => {
      const guard = block(profiles.text, 'schemaguard', '0008')
      const post = profiles.postcheck
      const prior = migrations.filter((m) => m.entry.version < '0008')
      const priorTables = prior.flatMap((m) => m.tables)
      const priorIndexCount = priorTables.filter((t) => t.primaryKey).length + priorTables.flatMap((t) => t.uniques).length + prior.flatMap((m) => m.indexes).length
      const newIndexCount = profiles.tables.filter((t) => t.primaryKey).length + profiles.tables.flatMap((t) => t.uniques).length + profiles.indexes.length
      for (const [label, b] of [['schemaguard', guard], ['postcheck', post]] as const) {
        assert.ok(b.includes('AND (relrowsecurity OR relforcerowsecurity OR relowner <> v_owner_oid))'), `${label}: row security and ownership of every relation`)
        assert.ok(b.includes("FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid WHERE c.relnamespace = 'upliftra'::regnamespace"), `${label}: no policy`)
        assert.ok(b.includes("EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'upliftra'::regnamespace)"), `${label}: no routine`)
        assert.ok(b.includes("WHERE c.relnamespace = 'upliftra'::regnamespace AND NOT t.tgisinternal"), `${label}: no trigger`)
        assert.ok(b.includes("rolname IN ('anon', 'authenticated', 'service_role')"), `${label}: Supabase API roles hold no schema privilege`)
        assert.ok(b.includes("has_sequence_privilege(v_runtime, 'upliftra.account_events_id_seq', 'USAGE')"), `${label}: no sequence privilege`)
        assert.ok(b.includes("AND relkind = 'S') <> 1"), `${label}: exactly one sequence`)
        for (const table of existingTables) assert.ok(b.includes(`'upliftra.${table}'`), `${label}: privilege matrix of ${table} re-asserted`)
      }
      assert.ok(guard.includes(`AND relkind = 'r') <> ${priorTables.length}`), 'guard: nine tables before')
      assert.ok(guard.includes(`AND relkind = 'i') <> ${priorIndexCount}`), 'guard: every existing index accounted for')
      assert.ok(post.includes(`AND relkind = 'r') <> ${priorTables.length + profiles.tables.length}`), 'postcheck: fourteen tables after')
      assert.ok(post.includes(`AND relkind = 'i') <> ${priorIndexCount + newIndexCount}`), 'postcheck: every index accounted for')
      for (const index of prior.flatMap((m) => m.indexes)) assert.ok(guard.includes(`'${index.name}'`), `guard lists ${index.name}`)
      for (const t of priorTables) assert.ok(guard.includes(`'${t.name}'`) && (!t.primaryKey || guard.includes(`'${t.primaryKey.name}'`)), `guard lists ${t.name}`)
      for (const index of profiles.indexes) assert.ok(post.includes(`'${index.name}'`), `postcheck lists ${index.name}`)
      assert.ok(post.includes('AND i.indisunique AND i.indisvalid AND i.indisready) <> 4'), 'postcheck: the four unique position indexes are valid')
      const guardEnd = profiles.lines.indexOf('END $schemaguard$;')
      const historyEnd = profiles.lines.indexOf('END $history$;')
      const firstCreate = profiles.lines.findIndex((l) => l.startsWith('CREATE '))
      assert.ok(historyEnd < guardEnd && guardEnd < firstCreate, 'guard runs after the history check and before any DDL')
      assert.ok(!/\b(ALTER|CREATE|GRANT|REVOKE|INSERT|UPDATE|DELETE|DROP)\s/.test(stripComments(guard).replace(/'(?:[^'\n]|'')*'/g, "''")), 'the guard only reads catalogs')
    })

    it('no SQL alias in the guard blocks collides with a declared PL/pgSQL variable (the pg_rewrite alias is rw, never the record variable r)', () => {
      // PL/pgSQL (variable_conflict = error) rejects a qualified reference that could be either a
      // record field or a table column with SQLSTATE 42702; the alias r for pg_rewrite was such a
      // case (corrected 14 December 2026). Both blocks declare r and may use it only as the loop record.
      const rewriteCheck = "OR EXISTS (SELECT 1 FROM pg_rewrite rw JOIN pg_class c ON c.oid = rw.ev_class WHERE c.relnamespace = 'upliftra'::regnamespace) THEN"
      for (const [label, b] of [['schemaguard', block(profiles.text, 'schemaguard', '0008')], ['postcheck', profiles.postcheck]] as const) {
        assert.equal(b.split(rewriteCheck).length - 1, 1, `${label}: exactly one pg_rewrite check, aliased rw`)
        assert.ok(!/\bpg_rewrite r\b/.test(b) && !/\br\.ev_class\b/.test(b), `${label}: the conflicting alias is gone`)
        const [declarations, body] = b.split('\nBEGIN\n') as [string, string]
        const variables = [...declarations.matchAll(/^\s+(\w+)\s+(?:text|oid|integer|record|boolean|bigint)\b/gm)].map((m) => m[1]!)
        assert.ok(variables.includes('r') && variables.includes('v_runtime'), `${label}: declarations parsed`)
        const code = body.replace(/'(?:[^'\n]|'')*'/g, "''")
        const aliases = [...code.matchAll(/\b(?:FROM|JOIN)\s+pg_\w+\s+(\w+)\b/g), ...code.matchAll(/\bLATERAL\s+\w+\([^)]*\)\s+(\w+)\b/g)]
          .map((m) => m[1]!)
          .filter((alias) => !['ON', 'WHERE', 'CROSS', 'JOIN', 'LOOP'].includes(alias))
        assert.ok(aliases.length >= 5, `${label}: aliases parsed`)
        for (const alias of aliases) assert.ok(!variables.includes(alias), `${label}: SQL alias ${alias} shadows a PL/pgSQL variable`)
      }
      // In the post-check the record variable r is referenced only inside its FOR loop; the guard declares it and never references it.
      const post = profiles.postcheck
      const loopStart = post.indexOf('FOR r IN')
      const loopEnd = post.indexOf('END LOOP;')
      assert.ok(loopStart > 0 && loopEnd > loopStart)
      for (const m of post.matchAll(/\br\.\w+/g)) assert.ok(m.index! > loopStart && m.index! < loopEnd, `postcheck: ${m[0]} outside the FOR r loop`)
      assert.equal([...block(profiles.text, 'schemaguard', '0008').matchAll(/\br\.\w+/g)].length, 0)
    })

    it('record ceilings are database facts: each child table bounds position by CHECK and makes (account_id, position) unique', () => {
      for (const [table, limit] of [['profile_education', 20], ['profile_experience', 30], ['profile_skills', 50], ['profile_achievements', 30]] as const) {
        const t = sqlTables.get(table)!
        assert.equal(t.checks.find((c) => c.name === `${table}_position_check`)!.expression, `position BETWEEN 0 AND ${limit - 1}`)
        assert.deepEqual(sqlIndexes.find((i) => i.name === `${table}_position_key`), { name: `${table}_position_key`, table, unique: true, columns: ['account_id', 'position'] })
        assert.equal(t.columns.find((c) => c.name === 'position')!.type, 'smallint')
        assert.equal(t.foreignKeys.find((fk) => fk.name === `${table}_account_id_fkey`)!.onDelete, 'CASCADE')
      }
      assert.deepEqual(sqlTables.get('profiles')!.foreignKeys.map((fk) => fk.onDelete), ['CASCADE'])
      assert.deepEqual(sqlTables.get('profile_skills')!.primaryKey, { name: 'profile_skills_pkey', columns: ['account_id', 'skill_key'] })
      assert.ok(!sqlTables.get('profile_skills')!.columns.some((c) => c.name === 'updated_at'), 'skills are replaced as a list, never updated')
      assert.ok(!sqlTables.get('profile_skills')!.checks.some((c) => /lower\(/.test(c.expression)), 'the canonical key is derived in application code, not by lower() in SQL')
      assert.equal(sqlTables.get('profiles')!.columns.find((c) => c.name === 'visibility')!.default, "'private'")
    })
  })

  describe('row security and catalog guards of 0009: one picture-metadata table, the post-0008 catalog required before, the post-0009 catalog proven after', () => {
    const pictures = byVersion.get('0009')!
    const profiles = byVersion.get('0008')!
    const permitted = PERMITTED_STATEMENTS_BY_FILE['0009_profile_pictures.sql']!
    const prior = migrations.filter((m) => m.entry.version < '0009')
    const priorTables = prior.flatMap((m) => m.tables)
    const matrixLines = (text: string) => text.split('\n').filter((l) => /^  IF (NOT )?has_(table|column)_privilege\(v_runtime, 'upliftra\./.test(l))

    it('creates exactly profile_pictures, and the allowance is its one DISABLE statement, present once, after the CREATE TABLE, before every GRANT, and the only ALTER', () => {
      assert.deepEqual(pictures.tables.map((t) => t.name), ['profile_pictures'])
      assert.deepEqual([...permitted], ['ALTER TABLE upliftra.profile_pictures DISABLE ROW LEVEL SECURITY;'])
      assert.equal(pictures.lines.filter((l) => l === permitted[0]).length, 1)
      assert.deepEqual(findForbiddenSql(pictures.text), ['ROW LEVEL SECURITY'])
      assert.deepEqual(findForbiddenSql(pictures.text, permitted), [])
      const firstGrant = pictures.lines.findIndex((l) => l.startsWith('GRANT '))
      const at = pictures.lines.indexOf(permitted[0]!)
      const created = pictures.lines.indexOf('CREATE TABLE upliftra.profile_pictures (')
      assert.ok(created >= 0 && created < at && at < firstGrant)
      assert.deepEqual(statementsOutsideBlocks(pictures.text).filter((s) => /^ALTER\b/i.test(s)), [permitted[0]!.slice(0, -1)])
      // The allowance is per file and per table: 0009 may not touch any earlier table, and 0008's statements are not allowed in 0009.
      for (const table of priorTables) {
        assert.deepEqual(findForbiddenSql(`${pictures.text}ALTER TABLE upliftra.${table.name} DISABLE ROW LEVEL SECURITY;\n`, permitted), ['ROW LEVEL SECURITY'], table.name)
      }
      assert.deepEqual(findForbiddenSql(`${pictures.text}${PERMITTED_STATEMENTS_BY_FILE['0008_profiles.sql']![0]}\n`, permitted), ['ROW LEVEL SECURITY'])
    })

    it('top-level statements of 0009 are exactly: SET LOCAL, five DO blocks, one CREATE TABLE, one CREATE UNIQUE INDEX, one ALTER TABLE, two GRANT and one INSERT', () => {
      const withoutPsqlSettings = pictures.lines.filter((l) => !(ALLOWED_PSQL_SETTINGS as readonly string[]).includes(l)).join('\n')
      const statements = stripComments(withoutPsqlSettings)
        .replace(DOLLAR_BLOCK, 'DO_BLOCK;')
        .split(';')
        .map((s) => s.trim())
        .filter((s) => s.length > 0)
      const counts: Record<string, number> = {}
      for (const s of statements) {
        const m = /^(SET LOCAL|DO_BLOCK|CREATE TABLE|CREATE UNIQUE INDEX|ALTER TABLE|GRANT|INSERT INTO)\b/.exec(s)
        assert.ok(m, `unexpected top-level statement in 0009: ${s.split('\n')[0]}`)
        counts[m[1]!] = (counts[m[1]!] ?? 0) + 1
      }
      assert.deepEqual(counts, { 'SET LOCAL': 7, DO_BLOCK: 5, 'CREATE TABLE': 1, 'CREATE UNIQUE INDEX': 1, 'ALTER TABLE': 1, GRANT: 2, 'INSERT INTO': 1 })
      assert.deepEqual(
        pictures.lines.filter((l) => /^DO \$\w+\$$/.test(l)),
        ['DO $txguard$', 'DO $precheck$', 'DO $history$', 'DO $schemaguard$', 'DO $postcheck$'],
      )
      assert.deepEqual(pictures.lines.slice(pictures.lines.findIndex((l) => l.startsWith('-- ===== DOWN')) + 1).filter((l) => l !== ''), [
        '--   DROP TABLE upliftra.profile_pictures;',
        "--   DELETE FROM upliftra.schema_migrations WHERE version = '0009';",
      ])
    })

    it('the schema guard requires the exact post-0008 catalog (fourteen tables, thirty indexes, one sequence) and the post-conditions prove the post-0009 catalog (fifteen tables, thirty-two indexes), both through the catalog only', () => {
      const guard = block(pictures.text, 'schemaguard', '0009')
      const post = pictures.postcheck
      const priorIndexCount = priorTables.filter((t) => t.primaryKey).length + priorTables.flatMap((t) => t.uniques).length + prior.flatMap((m) => m.indexes).length
      const newIndexCount = pictures.tables.filter((t) => t.primaryKey).length + pictures.tables.flatMap((t) => t.uniques).length + pictures.indexes.length
      assert.equal(priorTables.length, 14)
      assert.equal(priorIndexCount, 30)
      assert.equal(newIndexCount, 2)
      for (const [label, b] of [['schemaguard', guard], ['postcheck', post]] as const) {
        assert.ok(b.includes('AND (relrowsecurity OR relforcerowsecurity OR relowner <> v_owner_oid))'), `${label}: row security and ownership of every relation`)
        assert.ok(b.includes("FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid WHERE c.relnamespace = 'upliftra'::regnamespace"), `${label}: no policy`)
        assert.ok(b.includes("EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'upliftra'::regnamespace)"), `${label}: no routine`)
        assert.ok(b.includes("WHERE c.relnamespace = 'upliftra'::regnamespace AND NOT t.tgisinternal"), `${label}: no trigger`)
        assert.ok(b.includes("rolname IN ('anon', 'authenticated', 'service_role')"), `${label}: Supabase API roles hold no schema privilege`)
        assert.ok(b.includes("has_sequence_privilege(v_runtime, 'upliftra.account_events_id_seq', 'USAGE')"), `${label}: no sequence privilege`)
        assert.ok(b.includes("AND relkind = 'S') <> 1"), `${label}: exactly one sequence`)
        assert.ok(!b.includes('migration 0008 refused'), `${label}: messages name 0009`)
        for (const t of priorTables) assert.ok(b.includes(`'upliftra.${t.name}'`), `${label}: privilege matrix of ${t.name} re-asserted`)
      }
      assert.ok(guard.includes(`AND relkind = 'r') <> ${priorTables.length}`), 'guard: fourteen tables before')
      assert.ok(guard.includes(`AND relkind = 'i') <> ${priorIndexCount}`), 'guard: every existing index accounted for')
      assert.ok(post.includes(`AND relkind = 'r') <> ${priorTables.length + pictures.tables.length}`), 'postcheck: fifteen tables after')
      assert.ok(post.includes(`AND relkind = 'i') <> ${priorIndexCount + newIndexCount}`), 'postcheck: every index accounted for')
      for (const index of prior.flatMap((m) => m.indexes)) assert.ok(guard.includes(`'${index.name}'`) && post.includes(`'${index.name}'`), `both list ${index.name}`)
      for (const t of priorTables) {
        assert.ok(guard.includes(`'${t.name}'`) && post.includes(`'${t.name}'`), `both list ${t.name}`)
        if (t.primaryKey) assert.ok(guard.includes(`'${t.primaryKey.name}'`) && post.includes(`'${t.primaryKey.name}'`), `both list ${t.primaryKey.name}`)
        for (const u of t.uniques) assert.ok(guard.includes(`'${u.name}'`) && post.includes(`'${u.name}'`), `both list ${u.name}`)
      }
      assert.ok(!guard.includes("'profile_pictures'") && !guard.includes("'profile_pictures_pkey'"), 'the guard describes the catalog before 0009')
      assert.ok(post.includes("'profile_pictures'") && post.includes("'profile_pictures_pkey'") && post.includes("'profile_pictures_object_key_key'"), 'the post-conditions describe the catalog after 0009')
      assert.ok(post.includes("AND c.relname IN ('profile_pictures_object_key_key') AND i.indisunique AND i.indisvalid AND i.indisready) <> 1"), 'postcheck: the unique object-key index is valid')
      const guardEnd = pictures.lines.indexOf('END $schemaguard$;')
      const historyEnd = pictures.lines.indexOf('END $history$;')
      const firstCreate = pictures.lines.findIndex((l) => l.startsWith('CREATE '))
      assert.ok(historyEnd < guardEnd && guardEnd < firstCreate, 'guard runs after the history check and before any DDL')
      assert.ok(!/\b(ALTER|CREATE|GRANT|REVOKE|INSERT|UPDATE|DELETE|DROP)\s/.test(stripComments(guard).replace(/'(?:[^'\n]|'')*'/g, "''")), 'the guard only reads catalogs')
      // The privilege matrix of the fourteen earlier tables is re-asserted line for line as 0008 left it
      // (its guard holds the nine authentication tables, its post-conditions those nine plus the five profile tables).
      const asLeftBy0008 = [...new Set([...matrixLines(block(profiles.text, 'schemaguard', '0008')), ...matrixLines(profiles.postcheck)])].sort()
      assert.deepEqual([...matrixLines(guard)].sort(), asLeftBy0008)
      assert.deepEqual(matrixLines(post).filter((l) => !l.includes("'upliftra.profile_pictures'")).sort(), asLeftBy0008)
      assert.ok(matrixLines(post).some((l) => l.includes("'upliftra.profile_pictures'")))
    })

    it('no SQL alias in the 0009 guard blocks collides with a declared PL/pgSQL variable (pg_rewrite stays aliased rw)', () => {
      const rewriteCheck = "OR EXISTS (SELECT 1 FROM pg_rewrite rw JOIN pg_class c ON c.oid = rw.ev_class WHERE c.relnamespace = 'upliftra'::regnamespace) THEN"
      for (const [label, b] of [['schemaguard', block(pictures.text, 'schemaguard', '0009')], ['postcheck', pictures.postcheck]] as const) {
        assert.equal(b.split(rewriteCheck).length - 1, 1, `${label}: exactly one pg_rewrite check, aliased rw`)
        assert.ok(!/\bpg_rewrite r\b/.test(b) && !/\br\.ev_class\b/.test(b), `${label}: no conflicting alias`)
        const [declarations, body] = b.split('\nBEGIN\n') as [string, string]
        const variables = [...declarations.matchAll(/^\s+(\w+)\s+(?:text|oid|integer|record|boolean|bigint)\b/gm)].map((m) => m[1]!)
        assert.ok(variables.includes('r') && variables.includes('v_runtime'), `${label}: declarations parsed`)
        const code = body.replace(/'(?:[^'\n]|'')*'/g, "''")
        const aliases = [...code.matchAll(/\b(?:FROM|JOIN)\s+pg_\w+\s+(\w+)\b/g), ...code.matchAll(/\bLATERAL\s+\w+\([^)]*\)\s+(\w+)\b/g)]
          .map((m) => m[1]!)
          .filter((alias) => !['ON', 'WHERE', 'CROSS', 'JOIN', 'LOOP'].includes(alias))
        assert.ok(aliases.length >= 5, `${label}: aliases parsed`)
        for (const alias of aliases) assert.ok(!variables.includes(alias), `${label}: SQL alias ${alias} shadows a PL/pgSQL variable`)
      }
      const post = pictures.postcheck
      const loopStart = post.indexOf('FOR r IN')
      const loopEnd = post.indexOf('END LOOP;')
      assert.ok(loopStart > 0 && loopEnd > loopStart)
      for (const m of post.matchAll(/\br\.\w+/g)) assert.ok(m.index! > loopStart && m.index! < loopEnd, `postcheck: ${m[0]} outside the FOR r loop`)
      assert.equal([...block(pictures.text, 'schemaguard', '0009').matchAll(/\br\.\w+/g)].length, 0)
    })

    it('profile_pictures: one row per account, the object key derived from the row, the stored derivative pinned to JPEG 256 x 256 within the size ceiling, bytes never in the database', () => {
      const t = sqlTables.get('profile_pictures')!
      assert.deepEqual(t.columns.map((c) => c.name), ['account_id', 'version', 'object_key', 'content_type', 'byte_size', 'width', 'height', 'created_at', 'updated_at'])
      assert.deepEqual(t.primaryKey, { name: 'profile_pictures_pkey', columns: ['account_id'] })
      assert.deepEqual(t.foreignKeys, [{ name: 'profile_pictures_account_id_fkey', columns: ['account_id'], references: 'accounts', foreignColumns: ['id'], onDelete: 'CASCADE' }])
      const check = (name: string) => t.checks.find((c) => c.name === `profile_pictures_${name}_check`)!.expression
      assert.equal(check('version'), `version ~ '${PROFILE_PICTURE_VERSION_PATTERN.source}'`)
      assert.equal(check('object_key'), "object_key = account_id::text || '/' || version || '.jpg'")
      assert.equal(check('content_type'), `content_type = '${PROFILE_PICTURE_LIMITS.storedContentType}'`)
      assert.equal(check('byte_size'), `byte_size BETWEEN 1 AND ${PROFILE_PICTURE_LIMITS.maxStoredBytes}`)
      assert.equal(check('width'), `width = ${PROFILE_PICTURE_LIMITS.outputSide}`)
      assert.equal(check('height'), `height = ${PROFILE_PICTURE_LIMITS.outputSide}`)
      assert.equal(check('updated_at'), 'updated_at >= created_at')
      assert.equal(t.columns.find((c) => c.name === 'content_type')!.default, "'image/jpeg'")
      assert.equal(t.columns.find((c) => c.name === 'byte_size')!.type, 'bigint')
      assert.deepEqual(sqlIndexes.filter((i) => i.table === 'profile_pictures'), [{ name: 'profile_pictures_object_key_key', table: 'profile_pictures', unique: true, columns: ['object_key'] }])
      assert.deepEqual(
        pictures.grants.map((g) => ({ table: g.table, privileges: g.privileges.map((p) => (p.columns ? `${p.name}(${p.columns.join(',')})` : p.name)) })),
        [
          { table: 'profile_pictures', privileges: ['SELECT', 'INSERT', 'DELETE'] },
          { table: 'profile_pictures', privileges: ['UPDATE(version,object_key,byte_size,width,height,updated_at)'] },
        ],
      )
      assert.ok(!/\bbytea\b/.test(stripComments(pictures.text)), 'no binary column: the image lives in object storage')
      assert.ok(!/supabase|bucket|https?:/i.test(stripComments(pictures.text).replace(/'(?:[^'\n]|'')*'/g, "''")), 'no storage provider, bucket or URL in executable SQL')
    })
  })

  describe('row security, catalog guards, legacy evidence and grants of 0010: one legal-acceptance history table, the post-0009 catalog required before, the post-0010 catalog proven after', () => {
    const legal = byVersion.get('0010')!
    const pictures = byVersion.get('0009')!
    const permitted = PERMITTED_STATEMENTS_BY_FILE['0010_legal_acceptances.sql']!
    const prior = migrations.filter((m) => m.entry.version < '0010')
    const priorTables = prior.flatMap((m) => m.tables)
    const matrixLines = (text: string) => text.split('\n').filter((l) => /^  IF (NOT )?has_(table|column)_privilege\(v_runtime, 'upliftra\./.test(l))
    const executable = () => stripComments(legal.text).replace(/'(?:[^'\n]|'')*'/g, "''")
    const LEGACY_INSERT = [
      'INSERT INTO upliftra.legal_acceptances (account_id, document, version, origin, accepted_at)',
      "SELECT a.id, 'terms', a.terms_version, 'legacy', a.terms_accepted_at FROM upliftra.accounts a",
      'UNION ALL',
      "SELECT a.id, 'privacy', a.privacy_version, 'legacy', a.privacy_acknowledged_at FROM upliftra.accounts a;",
    ]

    it('creates exactly legal_acceptances, and the allowance is its one DISABLE statement, present once, after the CREATE TABLE, before every GRANT, and the only ALTER', () => {
      assert.deepEqual(legal.tables.map((t) => t.name), ['legal_acceptances'])
      assert.deepEqual([...permitted], ['ALTER TABLE upliftra.legal_acceptances DISABLE ROW LEVEL SECURITY;'])
      assert.equal(legal.lines.filter((l) => l === permitted[0]).length, 1)
      assert.deepEqual(findForbiddenSql(legal.text), ['ROW LEVEL SECURITY'])
      assert.deepEqual(findForbiddenSql(legal.text, permitted), [])
      const firstGrant = legal.lines.findIndex((l) => l.startsWith('GRANT '))
      const at = legal.lines.indexOf(permitted[0]!)
      const created = legal.lines.indexOf('CREATE TABLE upliftra.legal_acceptances (')
      assert.ok(created >= 0 && created < at && at < firstGrant)
      assert.deepEqual(statementsOutsideBlocks(legal.text).filter((s) => /^ALTER\b/i.test(s)), [permitted[0]!.slice(0, -1)])
      for (const table of priorTables) {
        assert.deepEqual(findForbiddenSql(`${legal.text}ALTER TABLE upliftra.${table.name} DISABLE ROW LEVEL SECURITY;\n`, permitted), ['ROW LEVEL SECURITY'], table.name)
      }
      assert.deepEqual(findForbiddenSql(`${legal.text}${PERMITTED_STATEMENTS_BY_FILE['0009_profile_pictures.sql']![0]}\n`, permitted), ['ROW LEVEL SECURITY'])
    })

    it('top-level statements of 0010 are exactly: SET LOCAL, five DO blocks, one CREATE TABLE, one CREATE UNIQUE INDEX, one ALTER TABLE, three GRANT and two INSERT (legacy evidence, then history)', () => {
      const withoutPsqlSettings = legal.lines.filter((l) => !(ALLOWED_PSQL_SETTINGS as readonly string[]).includes(l)).join('\n')
      const statements = stripComments(withoutPsqlSettings)
        .replace(DOLLAR_BLOCK, 'DO_BLOCK;')
        .split(';')
        .map((s) => s.trim())
        .filter((s) => s.length > 0)
      const counts: Record<string, number> = {}
      for (const s of statements) {
        const m = /^(SET LOCAL|DO_BLOCK|CREATE TABLE|CREATE UNIQUE INDEX|CREATE INDEX|ALTER TABLE|GRANT|INSERT INTO)\b/.exec(s)
        assert.ok(m, `unexpected top-level statement in 0010: ${s.split('\n')[0]}`)
        counts[m[1]!] = (counts[m[1]!] ?? 0) + 1
      }
      assert.deepEqual(counts, { 'SET LOCAL': 7, DO_BLOCK: 5, 'CREATE TABLE': 1, 'CREATE UNIQUE INDEX': 1, 'ALTER TABLE': 1, GRANT: 3, 'INSERT INTO': 2 })
      assert.deepEqual(legal.lines.filter((l) => /^DO \$\w+\$$/.test(l)), ['DO $txguard$', 'DO $precheck$', 'DO $history$', 'DO $schemaguard$', 'DO $postcheck$'])
      assert.deepEqual(legal.lines.slice(legal.lines.findIndex((l) => l.startsWith('-- ===== DOWN')) + 1).filter((l) => l !== ''), [
        '--   DROP TABLE upliftra.legal_acceptances;',
        '--   REVOKE UPDATE (terms_version, terms_accepted_at, privacy_version, privacy_acknowledged_at) ON upliftra.accounts FROM <runtime role>;',
        "--   DELETE FROM upliftra.schema_migrations WHERE version = '0010';",
      ])
      assert.ok(legal.lines.includes("SET LOCAL upliftra.migration_version = '0010';") && legal.lines.includes("SET LOCAL upliftra.migration_name = 'legal_acceptances';"))
      assert.equal(legal.preamble, pictures.preamble, 'preamble byte-identical to 0009')
      assert.equal(legal.precheck, pictures.precheck, 'precondition block byte-identical to 0009')
    })

    it('the history block expects exactly 0001-0009 with their journal digests and refuses if the new table already exists', () => {
      const history = legal.history
      for (const m of prior) assert.ok(history.includes(`('${m.entry.version}', '${m.entry.name}', '${m.entry.sha256}')`), m.entry.file)
      assert.ok(!history.includes("'0010'"), 'the file never lists itself in the expected history')
      assert.ok(history.includes("WHERE m.version NOT IN ('0001', '0002', '0003', '0004', '0005', '0006', '0007', '0008', '0009');"))
      assert.ok(history.includes("to_regclass('upliftra.legal_acceptances') IS NOT NULL"))
      assert.ok(!history.includes('migration 0009 refused') && history.includes('migration 0010 refused'))
    })

    it('the schema guard requires the exact post-0009 catalog (fifteen tables, thirty-two indexes, one sequence) and the post-conditions prove the post-0010 catalog (sixteen tables, thirty-four indexes), both through the catalog only', () => {
      const guard = block(legal.text, 'schemaguard', '0010')
      const post = legal.postcheck
      const priorIndexCount = priorTables.filter((t) => t.primaryKey).length + priorTables.flatMap((t) => t.uniques).length + prior.flatMap((m) => m.indexes).length
      const newIndexCount = legal.tables.filter((t) => t.primaryKey).length + legal.tables.flatMap((t) => t.uniques).length + legal.indexes.length
      assert.equal(priorTables.length, 15)
      assert.equal(priorIndexCount, 32)
      assert.equal(newIndexCount, 2, 'the composite primary key and the partial unique index of explicit acceptances')
      for (const [label, b] of [['schemaguard', guard], ['postcheck', post]] as const) {
        assert.ok(b.includes('AND (relrowsecurity OR relforcerowsecurity OR relowner <> v_owner_oid))'), `${label}: row security and ownership of every relation`)
        assert.ok(b.includes("FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid WHERE c.relnamespace = 'upliftra'::regnamespace"), `${label}: no policy`)
        assert.ok(b.includes("EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'upliftra'::regnamespace)"), `${label}: no routine`)
        assert.ok(b.includes("WHERE c.relnamespace = 'upliftra'::regnamespace AND NOT t.tgisinternal"), `${label}: no trigger`)
        assert.ok(b.includes("rolname IN ('anon', 'authenticated', 'service_role')"), `${label}: Supabase API roles hold no schema privilege`)
        assert.ok(b.includes("has_sequence_privilege(v_runtime, 'upliftra.account_events_id_seq', 'USAGE')"), `${label}: no sequence privilege`)
        assert.ok(b.includes("AND relkind = 'S') <> 1"), `${label}: exactly one sequence`)
        assert.ok(!b.includes('migration 0009 refused'), `${label}: messages name 0010`)
        for (const t of priorTables) assert.ok(b.includes(`'upliftra.${t.name}'`), `${label}: privilege matrix of ${t.name} re-asserted`)
      }
      assert.ok(guard.includes(`AND relkind = 'r') <> ${priorTables.length}`), 'guard: fifteen tables before')
      assert.ok(guard.includes(`AND relkind = 'i') <> ${priorIndexCount}`), 'guard: every existing index accounted for')
      assert.ok(post.includes(`AND relkind = 'r') <> ${priorTables.length + legal.tables.length}`), 'postcheck: sixteen tables after')
      assert.ok(post.includes(`AND relkind = 'i') <> ${priorIndexCount + newIndexCount}`), 'postcheck: every index accounted for')
      for (const index of prior.flatMap((m) => m.indexes)) assert.ok(guard.includes(`'${index.name}'`) && post.includes(`'${index.name}'`), `both list ${index.name}`)
      for (const t of priorTables) {
        assert.ok(guard.includes(`'${t.name}'`) && post.includes(`'${t.name}'`), `both list ${t.name}`)
        if (t.primaryKey) assert.ok(guard.includes(`'${t.primaryKey.name}'`) && post.includes(`'${t.primaryKey.name}'`), `both list ${t.primaryKey.name}`)
        for (const u of t.uniques) assert.ok(guard.includes(`'${u.name}'`) && post.includes(`'${u.name}'`), `both list ${u.name}`)
      }
      assert.ok(!guard.includes("'legal_acceptances'") && !guard.includes("'legal_acceptances_pkey'") && !guard.includes("'legal_acceptances_explicit_key'"), 'the guard describes the catalog before 0010')
      assert.ok(post.includes("'legal_acceptances'") && post.includes("'legal_acceptances_pkey'") && post.includes("'legal_acceptances_explicit_key'"), 'the post-conditions describe the catalog after 0010')
      assert.ok(post.includes("AND c.relname IN ('profile_pictures_object_key_key') AND i.indisunique AND i.indisvalid AND i.indisready) <> 1"), 'postcheck: the existing unique index is still valid')
      assert.ok(post.includes("AND c.relname IN ('legal_acceptances_explicit_key') AND i.indisunique AND i.indisvalid AND i.indisready AND i.indpred IS NOT NULL) <> 1"), 'postcheck: the new partial unique index is valid and partial')
      assert.ok(!guard.includes("'legal_acceptances_explicit_key'"))
      const guardEnd = legal.lines.indexOf('END $schemaguard$;')
      const historyEnd = legal.lines.indexOf('END $history$;')
      const firstCreate = legal.lines.findIndex((l) => l.startsWith('CREATE '))
      assert.ok(historyEnd < guardEnd && guardEnd < firstCreate, 'guard runs after the history check and before any DDL')
      assert.ok(!/\b(ALTER|CREATE|GRANT|REVOKE|INSERT|UPDATE|DELETE|DROP)\s/.test(stripComments(guard).replace(/'(?:[^'\n]|'')*'/g, "''")), 'the guard only reads catalogs')
      // The privilege matrix of the fifteen earlier tables is required line for line as 0009 left it, and proven afterwards
      // with exactly four lines changed: the legal columns of accounts become updatable by the runtime role.
      const asLeftBy0009 = [...new Set([...matrixLines(block(pictures.text, 'schemaguard', '0009')), ...matrixLines(pictures.postcheck)])].sort()
      assert.deepEqual([...matrixLines(guard)].sort(), asLeftBy0009)
      const flipped = new Map(
        ['terms_version', 'terms_accepted_at', 'privacy_version', 'privacy_acknowledged_at'].map((column) => [
          `  IF has_column_privilege(v_runtime, 'upliftra.accounts', '${column}', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on accounts.${column} must not be granted'; END IF;`,
          `  IF NOT has_column_privilege(v_runtime, 'upliftra.accounts', '${column}', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on accounts.${column} is missing'; END IF;`,
        ]),
      )
      for (const before of flipped.keys()) assert.ok(asLeftBy0009.includes(before), 'the column was not updatable before 0010')
      const expectedAfter = asLeftBy0009.map((l) => flipped.get(l) ?? l).sort()
      assert.deepEqual(matrixLines(post).filter((l) => !l.includes("'upliftra.legal_acceptances'")).sort(), expectedAfter)
      assert.ok(matrixLines(post).some((l) => l.includes("'upliftra.legal_acceptances'")))
      assert.ok(post.includes("IF has_table_privilege(v_runtime, 'upliftra.accounts', 'UPDATE') THEN RAISE EXCEPTION 'postcheck: runtime UPDATE on accounts must not be granted'; END IF;"))
      assert.ok(post.includes("IF has_table_privilege(v_runtime, 'upliftra.accounts', 'DELETE') THEN RAISE EXCEPTION 'postcheck: runtime DELETE on accounts must not be granted'; END IF;"))
    })

    it('no SQL alias in the 0010 guard blocks collides with a declared PL/pgSQL variable (pg_rewrite stays aliased rw)', () => {
      const rewriteCheck = "OR EXISTS (SELECT 1 FROM pg_rewrite rw JOIN pg_class c ON c.oid = rw.ev_class WHERE c.relnamespace = 'upliftra'::regnamespace) THEN"
      for (const [label, b] of [['schemaguard', block(legal.text, 'schemaguard', '0010')], ['postcheck', legal.postcheck]] as const) {
        assert.equal(b.split(rewriteCheck).length - 1, 1, `${label}: exactly one pg_rewrite check, aliased rw`)
        assert.ok(!/\bpg_rewrite r\b/.test(b) && !/\br\.ev_class\b/.test(b), `${label}: no conflicting alias`)
        const [declarations, body] = b.split('\nBEGIN\n') as [string, string]
        const variables = [...declarations.matchAll(/^\s+(\w+)\s+(?:text|oid|integer|record|boolean|bigint)\b/gm)].map((m) => m[1]!)
        assert.ok(variables.includes('r') && variables.includes('v_runtime'), `${label}: declarations parsed`)
        const code = body.replace(/'(?:[^'\n]|'')*'/g, "''")
        const aliases = [...code.matchAll(/\b(?:FROM|JOIN)\s+(?:pg_\w+|upliftra\.\w+)\s+(\w+)\b/g), ...code.matchAll(/\bLATERAL\s+\w+\([^)]*\)\s+(\w+)\b/g)]
          .map((m) => m[1]!)
          .filter((alias) => !['ON', 'WHERE', 'CROSS', 'JOIN', 'LOOP', 'UNION'].includes(alias))
        assert.ok(aliases.length >= 5, `${label}: aliases parsed`)
        for (const alias of aliases) assert.ok(!variables.includes(alias), `${label}: SQL alias ${alias} shadows a PL/pgSQL variable`)
      }
      const post = legal.postcheck
      const loopStart = post.indexOf('FOR r IN')
      const loopEnd = post.indexOf('END LOOP;')
      assert.ok(loopStart > 0 && loopEnd > loopStart)
      for (const m of post.matchAll(/\br\.\w+/g)) assert.ok(m.index! > loopStart && m.index! < loopEnd, `postcheck: ${m[0]} outside the FOR r loop`)
      assert.equal([...block(legal.text, 'schemaguard', '0010').matchAll(/\br\.\w+/g)].length, 0)
    })

    it('legal_acceptances: one row per account, document, version and origin; one explicit acceptance per document version; three documents; exact version identifiers; server-set timestamps; cascades with the account; no personal data beyond the account id', () => {
      const t = sqlTables.get('legal_acceptances')!
      assert.deepEqual(t.columns.map((c) => c.name), ['account_id', 'document', 'version', 'origin', 'accepted_at', 'recorded_at'])
      assert.deepEqual(t.primaryKey, { name: 'legal_acceptances_pkey', columns: ['account_id', 'document', 'version', 'origin'] })
      assert.deepEqual(t.uniques, [])
      assert.deepEqual(t.foreignKeys, [{ name: 'legal_acceptances_account_id_fkey', columns: ['account_id'], references: 'accounts', foreignColumns: ['id'], onDelete: 'CASCADE' }])
      const check = (name: string) => t.checks.find((c) => c.name === `legal_acceptances_${name}_check`)!.expression
      assert.equal(check('document'), `document IN (${LEGAL_DOCUMENTS.map((d) => `'${d}'`).join(', ')})`)
      assert.equal(check('version'), `version ~ '${LEGAL_VERSION_PATTERN.source}'`)
      assert.equal(check('origin'), `origin IN (${LEGAL_ACCEPTANCE_ORIGINS.map((o) => `'${o}'`).join(', ')})`)
      assert.equal(check('recorded_at'), 'recorded_at >= accepted_at')
      assert.equal(check('legacy_document'), "origin <> 'legacy' OR document IN ('terms', 'privacy')")
      assert.equal(check('legacy_retrospective'), "origin <> 'legacy' OR accepted_at < recorded_at")
      assert.equal(t.checks.length, 6)
      const accountsVersionCheck = sqlTables.get('accounts')!.checks.find((c) => c.name === 'accounts_terms_version_check')!.expression
      assert.equal(accountsVersionCheck.replace(/^terms_version/, 'version'), check('version'), 'the same identifier shape as the accounts columns')
      for (const column of ['accepted_at', 'recorded_at']) {
        const c = t.columns.find((x) => x.name === column)!
        assert.equal(c.type, 'timestamptz')
        assert.equal(c.notNull, true)
        assert.equal(c.default, 'now()')
      }
      for (const column of t.columns) assert.ok(!/ip|address|agent|birth|dob|email|name|meta|json/.test(column.name), `${column.name}: no network, device, age or free-form data`)
      assert.ok(!/\b(jsonb?|inet|bytea|date)\b/.test(t.columns.map((c) => c.type).join(' ')), 'no JSON, network-address, binary or date-of-birth column')
      // The key includes the origin, so a legacy row and an explicit acceptance of the same version coexist; the partial unique
      // index forbids a second explicit record of that version (retry-safe), and a legacy row never satisfies an explicit requirement.
      assert.deepEqual(sqlIndexes.filter((i) => i.table === 'legal_acceptances'), [
        { name: 'legal_acceptances_explicit_key', table: 'legal_acceptances', unique: true, columns: ['account_id', 'document', 'version'], where: "origin <> 'legacy'" },
      ])
      const created = legal.lines.indexOf('CREATE UNIQUE INDEX legal_acceptances_explicit_key ON upliftra.legal_acceptances (account_id, document, version) WHERE origin <> \'legacy\';')
      assert.ok(created > legal.lines.indexOf(');') && created < legal.lines.indexOf('ALTER TABLE upliftra.legal_acceptances DISABLE ROW LEVEL SECURITY;'), 'index created right after the table, before its row-security statement')
    })

    it('grants: history is read-and-append only with the timestamps never insertable; accounts gains column-level UPDATE on exactly the four legal columns and nothing else', () => {
      assert.deepEqual(
        legal.grants.map((g) => ({ table: g.table, privileges: g.privileges.map((p) => (p.columns ? `${p.name}(${p.columns.join(',')})` : p.name)) })),
        [
          { table: 'legal_acceptances', privileges: ['SELECT'] },
          { table: 'legal_acceptances', privileges: ['INSERT(account_id,document,version,origin)'] },
          { table: 'accounts', privileges: ['UPDATE(terms_version,terms_accepted_at,privacy_version,privacy_acknowledged_at)'] },
        ],
      )
      assert.deepEqual(RUNTIME_TABLE_GRANTS.legal_acceptances, { select: true, insert: ['account_id', 'document', 'version', 'origin'], update: false, delete: false })
      assert.ok(!/\b(UPDATE|DELETE|TRUNCATE|TRIGGER|REFERENCES)\b[^\n]*ON upliftra\.legal_acceptances/.test(executable()), 'never updatable or deletable by the runtime role')
      for (const column of ['accepted_at', 'recorded_at']) {
        assert.ok(legal.postcheck.includes(`IF has_column_privilege(v_runtime, 'upliftra.legal_acceptances', '${column}', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on legal_acceptances.${column} must not be granted'; END IF;`), column)
      }
      assert.ok(legal.postcheck.includes("IF has_table_privilege(v_runtime, 'upliftra.legal_acceptances', 'INSERT') THEN RAISE EXCEPTION 'postcheck: runtime INSERT on legal_acceptances must not be granted'; END IF;"))
      // The runtime role cannot name the timestamps, so every row it writes has accepted_at = recorded_at = now(): it can never
      // satisfy the retrospective CHECK that a 'legacy' row requires, and it can never backdate or forward-date an acceptance.
      assert.ok(!/\bON upliftra\.accounts\b/.test(executable().replace(/GRANT UPDATE \(terms_version, terms_accepted_at, privacy_version, privacy_acknowledged_at\) ON upliftra\.accounts TO :"runtime_role"/, '')), 'no other statement touches accounts')
    })

    it('legacy evidence: copied verbatim from accounts inside the same transaction, terms and privacy only, exact versions and timestamps, nothing converted, invented, re-dated or implying an adult declaration', () => {
      const start = legal.lines.indexOf(LEGACY_INSERT[0]!)
      assert.ok(start > 0)
      assert.deepEqual(legal.lines.slice(start, start + LEGACY_INSERT.length), LEGACY_INSERT)
      const create = legal.lines.indexOf('CREATE TABLE upliftra.legal_acceptances (')
      const firstGrant = legal.lines.findIndex((l) => l.startsWith('GRANT '))
      const history = legal.lines.findIndex((l) => l.startsWith('INSERT INTO upliftra.schema_migrations'))
      assert.ok(create < start && start < firstGrant && firstGrant < history, 'after the table and its row-security statement, before the grants and the history row')
      const code = executable()
      assert.ok(!/'1\.0'|'2026-12-draft'/.test(stripComments(legal.text)), 'no legal version literal: the file never converts or assumes a version')
      // The literal appears exactly twice in executable SQL: the CHECK that admits it and the post-condition that proves no legacy row carries it.
      const postStart = legal.lines.indexOf('DO $postcheck$')
      const mentions = legal.lines.map((l, i) => [l, i] as const).filter(([l]) => !l.trimStart().startsWith('--') && l.includes('adult_eligibility'))
      assert.deepEqual(
        mentions.map(([l, i]) => (i > postStart ? 'postcheck' : l.trim())),
        ["CONSTRAINT legal_acceptances_document_check CHECK (document IN ('terms', 'privacy', 'adult_eligibility')),", 'postcheck'],
        'no statement outside the CHECK and the post-conditions names adult_eligibility, so no such row is ever written',
      )
      assert.ok(!/\bnow\(\)/.test(legal.lines.slice(start, start + LEGACY_INSERT.length).join('\n')), 'legacy rows take their accepted_at from the account, never from the clock')
      assert.ok(!/\bUPDATE upliftra\.accounts\b|\bDELETE FROM upliftra\.accounts\b|\bUPDATE upliftra\.legal_acceptances\b|\bDELETE FROM upliftra\.legal_acceptances\b/.test(code), 'no account row is updated or deleted, no history row is edited')
      for (const line of [
        "  IF EXISTS (SELECT 1 FROM upliftra.legal_acceptances WHERE origin <> 'legacy') THEN",
        "  IF EXISTS (SELECT 1 FROM upliftra.legal_acceptances WHERE document = 'adult_eligibility') THEN",
        '  IF (SELECT count(*) FROM upliftra.legal_acceptances) <> 2 * (SELECT count(*) FROM upliftra.accounts) THEN',
        "             WHERE NOT EXISTS (SELECT 1 FROM upliftra.legal_acceptances l WHERE l.account_id = a.id AND l.document = 'terms' AND l.version = a.terms_version AND l.origin = 'legacy' AND l.accepted_at = a.terms_accepted_at)",
        "                OR NOT EXISTS (SELECT 1 FROM upliftra.legal_acceptances l WHERE l.account_id = a.id AND l.document = 'privacy' AND l.version = a.privacy_version AND l.origin = 'legacy' AND l.accepted_at = a.privacy_acknowledged_at)) THEN",
      ]) assert.ok(legal.lines.includes(line), line)
      // Legacy rows satisfy the retrospective CHECK because recorded_at defaults to now() of the migration transaction,
      // which is later than every registration timestamp copied from accounts; the migration proves equality of versions and
      // timestamps with accounts, so the evidence is exactly what the account recorded, no more and no less.
      assert.ok(legal.text.includes("CONSTRAINT legal_acceptances_legacy_retrospective_check CHECK (origin <> 'legacy' OR accepted_at < recorded_at)"))
      assert.ok(legal.text.includes("CONSTRAINT legal_acceptances_legacy_document_check CHECK (origin <> 'legacy' OR document IN ('terms', 'privacy'))"))
    })

    it('the Drizzle mirror and constants describe 0010 exactly (table, vocabularies, constraints registry, migration list)', () => {
      assert.deepEqual(MIGRATION_FILES[9], { version: '0010', name: 'legal_acceptances' })
      assert.equal(MIGRATION_FILES.length, 10)
      assert.deepEqual([...LEGAL_DOCUMENTS], ['terms', 'privacy', 'adult_eligibility'])
      assert.deepEqual([...LEGAL_ACCEPTANCE_ORIGINS], ['registration', 'reacceptance', 'legacy'])
      assert.equal(LEGAL_VERSION_PATTERN.source, '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$')
      const registered = Object.entries(KNOWN_CONSTRAINTS).filter(([, c]) => c.table === 'legal_acceptances').map(([name, c]) => `${c.kind}:${name}`).sort()
      const t = sqlTables.get('legal_acceptances')!
      assert.deepEqual(registered, [`primary_key:${t.primaryKey!.name}`, ...t.foreignKeys.map((fk) => `foreign_key:${fk.name}`), ...t.checks.map((c) => `check:${c.name}`), ...legal.indexes.filter((i) => i.unique).map((i) => `unique:${i.name}`)].sort())
    })
  })

  describe('repository wiring', () => {
    it('root .gitattributes forces LF for backend/db/migrations/** and touches nothing else', () => {
      const lines = readFileSync(GITATTRIBUTES_PATH, 'utf8').split('\n').map((l) => l.trim()).filter((l) => l !== '' && !l.startsWith('#'))
      assert.deepEqual(lines, ['backend/db/migrations/** text eol=lf'])
    })

    it('offline test discovery is a single directory level, so the integration tests can never run under npm test', () => {
      const pkg = JSON.parse(readFileSync(PACKAGE_JSON_PATH, 'utf8')) as { scripts: Record<string, string> }
      assert.equal(pkg.scripts['test'], 'node --import ./tests/support/offline-network-guard.mjs --import tsx --test "tests/*.test.ts"')
      assert.ok(!pkg.scripts['test']!.includes('**'))
      assert.equal(pkg.scripts['test:db:schema'], `node --import tsx --test ${SCHEMA_INTEGRATION_TEST}`)
      assert.equal(pkg.scripts['test:db'], 'node --import tsx --test tests/integration/local-db.integration.test.ts')
      const offlinePattern = /^tests\/[^/]+\.test\.ts$/
      assert.equal(offlinePattern.test(SCHEMA_INTEGRATION_TEST), false)
      assert.equal(offlinePattern.test('tests/integration/local-db.integration.test.ts'), false)
      assert.equal(offlinePattern.test('tests/db-migrations.test.ts'), true)
      for (const name of readdirSync(fileURLToPath(new URL('./tests/', BACKEND_DIR)))) {
        if (!name.endsWith('.test.ts')) continue
        const text = readFileSync(fileURLToPath(new URL(`./tests/${name}`, BACKEND_DIR)), 'utf8')
        assert.ok(!/from\s+['"][^'"]*integration\//.test(text), `${name} must not import the integration tests`)
      }
    })

    it('the owner-run schema verification script is opt-in, identity-guarded, read-only and runtime-role only', () => {
      const text = readFileSync(fileURLToPath(new URL(`./${SCHEMA_INTEGRATION_TEST}`, BACKEND_DIR)), 'utf8')
      assert.ok(text.includes("UPLIFTRA_DB_INTEGRATION'] !== '1'"), 'explicit opt-in flag')
      assert.ok(text.includes('UPLIFTRA_SCHEMA_VERIFY'), 'second explicit opt-in flag for schema verification')
      assert.ok(text.includes('findAmbientDatabaseVariables(process.env)'), 'ambient variables rejected')
      assert.ok(text.includes('assertTestDatabaseConfig('), 'configuration guard')
      assert.ok(text.includes('runGuarded('), 'server identity verified before any other statement')
      assert.ok(!/\b(INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|GRANT|REVOKE|TRUNCATE)\s+(INTO|TABLE|ON|FROM|SCHEMA|ROLE)\b/.test(stripComments(text).replace(/'[^']*'/g, '')), 'no writes or DDL')
      assert.ok(!text.includes('upliftra_test_migrator_password') && !text.includes('PGPASSWORD'), 'never authenticates as the migrator')
    })
  })
})
