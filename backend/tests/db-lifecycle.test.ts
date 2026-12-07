import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { describe, it } from 'node:test'
import { createDatabase, createDatabaseProbe } from '../src/db/pool.js'
import { RESOURCE_CLOSE_RESERVE_MS, shutdownBudgets, startServer } from '../src/server.js'
import { captureLogs, createFakePool, createTestApp, testDatabaseConfig } from './helpers.js'

const BACKEND_DIR = fileURLToPath(new URL('..', import.meta.url))

describe('shutdown budgets', () => {
  it('keeps the whole deadline for HTTP when there are no resources', () => {
    assert.deepEqual(shutdownBudgets(10_000, false), { httpMs: 10_000, reserveMs: 0 })
  })

  it('reserves at most 2 s and at most a quarter of the deadline for resources', () => {
    assert.deepEqual(shutdownBudgets(10_000, true), { httpMs: 8_000, reserveMs: RESOURCE_CLOSE_RESERVE_MS })
    assert.deepEqual(shutdownBudgets(4_000, true), { httpMs: 3_000, reserveMs: 1_000 })
    assert.deepEqual(shutdownBudgets(1_000, true), { httpMs: 750, reserveMs: 250 })
  })
})

describe('server lifecycle with database resources', () => {
  it('closes resources exactly once after the HTTP server, inside the deadline', async () => {
    const { app } = createTestApp()
    const logs = captureLogs()
    const calls: number[] = []
    const running = await startServer({
      app,
      logger: logs.logger,
      host: '127.0.0.1',
      port: 0,
      shutdownTimeoutMs: 2_000,
      closeResources: async (budgetMs) => {
        calls.push(budgetMs)
        assert.equal(running.server.listening, false, 'resources must close after listening stopped')
        return { forced: false }
      },
    })
    const first = running.shutdown('test')
    const second = running.shutdown('again')
    assert.equal(first, second)
    const result = await first
    assert.deepEqual(result, { forced: false, resources: { forced: false } })
    assert.equal(calls.length, 1)
    assert.ok(calls[0]! >= 1_500 && calls[0]! <= 2_000, `budget ${calls[0]} must be what the HTTP phase left of the 2 s deadline`)
    const messages = logs.lines().map((l) => l['msg'])
    assert.deepEqual(
      messages.filter((m) => typeof m === 'string' && /shutdown|closed/.test(m)),
      ['shutdown started', 'http server closed', 'resources closed', 'shutdown complete'],
    )
  })

  it('reports a forced shutdown honestly when resources cannot close in time', async () => {
    const { app } = createTestApp()
    const logs = captureLogs()
    const running = await startServer({
      app,
      logger: logs.logger,
      host: '127.0.0.1',
      port: 0,
      shutdownTimeoutMs: 1_000,
      closeResources: () => new Promise<never>(() => undefined),
    })
    const started = Date.now()
    const result = await running.shutdown('test')
    const elapsed = Date.now() - started
    assert.deepEqual(result, { forced: true, resources: { forced: true } })
    // Overall deadline is SHUTDOWN_TIMEOUT_MS; allow 150 ms of timer scheduling tolerance.
    assert.ok(elapsed <= 1_150, `shutdown took ${elapsed} ms, exceeding the 1000 ms deadline`)
    assert.ok(elapsed >= 900, `shutdown took ${elapsed} ms, which means the closer was not given its budget`)
    assert.ok(logs.lines().some((l) => l['msg'] === 'resources closed forcibly'))
    assert.ok(logs.lines().some((l) => l['msg'] === 'shutdown forced after timeout'))
  })

  it('keeps the total within the deadline when both HTTP drain and the closer are forced', async () => {
    const { app } = createTestApp()
    const running = await startServer({
      app,
      logger: captureLogs().logger,
      host: '127.0.0.1',
      port: 0,
      shutdownTimeoutMs: 1_000,
      closeResources: () => new Promise<never>(() => undefined),
    })
    // Hold a connection on a hanging route so the HTTP phase must be forced.
    const hanging = fetch(`http://127.0.0.1:${running.port}/__test/hang`).catch(() => undefined)
    await new Promise((resolve) => setTimeout(resolve, 50))
    const started = Date.now()
    const result = await running.shutdown('test')
    const elapsed = Date.now() - started
    assert.deepEqual(result, { forced: true, resources: { forced: true } })
    assert.ok(elapsed <= 1_150, `shutdown took ${elapsed} ms with both phases forced`)
    await hanging
  })

  it('treats a throwing resource closer as forced without crashing', async () => {
    const { app } = createTestApp()
    const running = await startServer({
      app,
      logger: captureLogs().logger,
      host: '127.0.0.1',
      port: 0,
      shutdownTimeoutMs: 1_000,
      closeResources: async () => {
        throw new Error('dummy-close-failure')
      },
    })
    assert.deepEqual(await running.shutdown('test'), { forced: true, resources: { forced: true } })
  })

  it('wires the database probe as the resource closer end to end', async () => {
    const fake = createFakePool()
    const logs = captureLogs()
    const probe = createDatabaseProbe(fake.pool, logs.logger, { readinessMs: 100, closeMs: 100 })
    const { app } = createTestApp({}, { database: probe })
    const running = await startServer({
      app,
      logger: logs.logger,
      host: '127.0.0.1',
      port: 0,
      shutdownTimeoutMs: 1_000,
      closeResources: (budgetMs) => probe.close(budgetMs),
    })
    const ready = await fetch(`http://127.0.0.1:${running.port}/ready`)
    assert.equal(ready.status, 200)
    const result = await running.shutdown('test')
    assert.deepEqual(result, { forced: false, resources: { forced: false } })
    assert.equal(fake.ends(), 1)
    assert.equal(probe.closing, true)
  })

  it('leaves the database closable after a startup failure', async () => {
    const blocker = createServer()
    await new Promise<void>((resolve) => blocker.listen(0, '127.0.0.1', resolve))
    const { port } = blocker.address() as { port: number }
    const logs = captureLogs()
    const database = createDatabase({ config: testDatabaseConfig(), logger: logs.logger })
    const { app } = createTestApp({}, { database })
    await assert.rejects(
      startServer({ app, logger: logs.logger, host: '127.0.0.1', port, shutdownTimeoutMs: 1_000, closeResources: (b) => database.close(b) }),
      (error: NodeJS.ErrnoException) => error.code === 'EADDRINUSE',
    )
    assert.deepEqual(await database.close(), { forced: false })
    assert.equal(database.pool.totalCount, 0)
    await new Promise<void>((resolve) => blocker.close(() => resolve()))
  })
})

describe('offline test runner isolation', () => {
  it('excludes the integration directory from the default test command', () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { scripts: Record<string, string> }
    assert.equal(pkg.scripts['test'], 'node --import ./tests/support/offline-network-guard.mjs --import tsx --test "tests/*.test.ts"')
    assert.equal(pkg.scripts['test:db'], 'node --import tsx --test tests/integration/local-db.integration.test.ts')
    // A single-segment glob cannot descend into tests/integration/ or tests/support/.
    assert.ok(!/\*\*/.test(pkg.scripts['test']!))
    assert.ok(pkg.scripts['test']!.indexOf('offline-network-guard') < pkg.scripts['test']!.indexOf('--import tsx'), 'guard must load before the TypeScript loader')
  })

  it('does not reference the integration module from any offline test', () => {
    const offline = readdirSync(`${BACKEND_DIR}tests`).filter((f) => f.endsWith('.test.ts') || f === 'helpers.ts')
    for (const file of offline) {
      const source = readFileSync(`${BACKEND_DIR}tests/${file}`, 'utf8')
      assert.ok(!/from\s+['"][^'"]*integration\//.test(source), `${file} must not import integration tests`)
      assert.ok(!/from\s+['"]dotenv['"]/.test(source), `${file} must not parse credential files`)
      assert.ok(!/readFileSync\([^)]*['"]\.env/.test(source), `${file} must not read environment files`)
    }
  })
})
