import assert from 'node:assert/strict'
import { ACCOUNT_TABLE_NAMES, RUNTIME_TABLE_GRANTS, type AccountTableName } from '../../src/db/constants.js'
import type { FakePool, RecordedQuery } from './fake-pg.js'

/**
 * Privilege and transaction assertions over statements recorded by the
 * fake pool, shared by the Drizzle store tests. They prove that the SQL a
 * store sends stays inside the runtime privilege matrix and drives one
 * transaction per use case; they do not prove what PostgreSQL does.
 */

export interface DescribedStatement {
  readonly operation: 'select' | 'insert' | 'update' | 'delete' | 'control'
  readonly table?: AccountTableName
  readonly columns: string[]
}

/** Table and operation of a statement, for the privilege audit. */
export function describeStatement(text: string): DescribedStatement {
  const lower = text.replace(/\s+/g, ' ').trim().toLowerCase()
  if (/^(begin|commit|rollback)\b/.test(lower)) return { operation: 'control', columns: [] }
  const table = (pattern: RegExp): AccountTableName | undefined => {
    const match = pattern.exec(lower)
    const name = match?.[1]
    return name && (ACCOUNT_TABLE_NAMES as readonly string[]).includes(name) ? (name as AccountTableName) : undefined
  }
  if (lower.startsWith('insert into')) {
    const columns = /^insert into "upliftra"\."[a-z_]+" \(([^)]*)\)/.exec(lower)?.[1]?.split(',').map((c) => c.trim().replace(/"/g, '')) ?? []
    const onConflict = / on conflict \([^)]*\) do update set (.*?)(?: where | returning |$)/.exec(lower)?.[1] ?? ''
    const updateColumns = [...onConflict.matchAll(/(?:^|, )"([a-z_]+)" =/g)].map((m) => m[1]!)
    return { operation: 'insert', table: table(/^insert into "upliftra"\."([a-z_]+)"/), columns: [...columns, ...updateColumns.map((c) => `set:${c}`)] }
  }
  if (lower.startsWith('update')) {
    const set = /^update "upliftra"\."[a-z_]+" set (.*?) where /.exec(lower)?.[1] ?? ''
    const columns = [...set.matchAll(/(?:^|, )"([a-z_]+)" =/g)].map((m) => m[1]!)
    return { operation: 'update', table: table(/^update "upliftra"\."([a-z_]+)"/), columns }
  }
  if (lower.startsWith('delete from')) return { operation: 'delete', table: table(/^delete from "upliftra"\."([a-z_]+)"/), columns: [] }
  if (lower.startsWith('select')) {
    return { operation: 'select', table: table(/ from "upliftra"\."([a-z_]+)"/), columns: [] }
  }
  throw new Error(`unrecognised statement: ${lower.slice(0, 80)}`)
}

/** Asserts every recorded statement stays inside the runtime privilege matrix. */
export function auditPrivileges(queries: readonly RecordedQuery[]): void {
  for (const query of queries) {
    const { operation, table, columns } = describeStatement(query.text)
    if (operation === 'control') continue
    assert.ok(table, `statement names an unknown table: ${query.text}`)
    const grant = RUNTIME_TABLE_GRANTS[table]
    const lower = query.text.toLowerCase()
    switch (operation) {
      case 'select':
        assert.ok(grant.select, `SELECT not granted on ${table}`)
        for (const joined of lower.matchAll(/join "upliftra"\."([a-z_]+)"/g)) {
          assert.ok(RUNTIME_TABLE_GRANTS[joined[1] as AccountTableName]?.select, `SELECT not granted on joined ${joined[1]}`)
        }
        break
      case 'insert':
        assert.notEqual(grant.insert, false, `INSERT not granted on ${table}`)
        for (const column of columns) {
          if (column.startsWith('set:')) {
            // ON CONFLICT DO UPDATE needs the column-level UPDATE grant.
            assert.ok((grant.update as readonly string[] | false) && (grant.update as readonly string[]).includes(column.slice(4)), `UPDATE on ${table}.${column.slice(4)} not granted (upsert)`)
          } else if (Array.isArray(grant.insert)) {
            assert.ok(grant.insert.includes(column), `INSERT on ${table}.${column} not granted`)
          }
        }
        if (!grant.select) assert.ok(!lower.includes('returning'), `RETURNING on ${table} needs SELECT`)
        break
      case 'update':
        assert.notEqual(grant.update, false, `UPDATE not granted on ${table}`)
        assert.ok(columns.length > 0, `could not read SET columns: ${query.text}`)
        for (const column of columns) assert.ok((grant.update as readonly string[]).includes(column), `UPDATE on ${table}.${column} not granted`)
        break
      case 'delete':
        assert.ok(grant.delete, `DELETE not granted on ${table}`)
        break
    }
  }
}

export function assertTransaction(pool: FakePool, expectedEnd: 'commit' | 'rollback', client = 1): void {
  const inTx = pool.queries.filter((q) => q.client === client)
  assert.ok(inTx.length >= 2, 'statements ran on the client')
  assert.equal(inTx[0]!.text.toLowerCase(), 'begin')
  assert.equal(inTx.at(-1)!.text.toLowerCase(), expectedEnd)
  assert.equal(pool.queries.filter((q) => q.client === 'pool').length, 0, 'nothing bypassed the transaction')
  assert.equal(pool.clients[client - 1]!.released, true, 'client released')
}
