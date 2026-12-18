import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { rmSync } from 'node:fs'
import { connect, createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { after, before, describe, it } from 'node:test'
import express from 'express'
import { createEmailDispatcher } from '../src/email/dispatcher.js'
import { createFakeEmailSender } from '../src/email/fake.js'
import { HTTP_SERVER_TIMEOUTS, resolveTimeouts, startServer } from '../src/server.js'
import {
  captureLogs,
  CHILD_DATABASE_ENV,
  createChildEmailEnv,
  createIsolatedChildEnv,
  createIsolatedWorkdir,
  createTestApp,
  ENTRY_PATH,
  offlineGuard,
  TSX_LOADER_URL,
} from './helpers.js'

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as { port: number }
      probe.close(() => resolve(port))
    })
  })
}

describe('application factory', () => {
  it('creates an app without listening or registering process handlers', () => {
    const before = process.getActiveResourcesInfo().filter((r) => r === 'TCPServerWrap').length
    const signalListeners = process.listenerCount('SIGINT') + process.listenerCount('SIGTERM')
    const { app } = createTestApp()
    assert.equal(typeof app, 'function')
    const after = process.getActiveResourcesInfo().filter((r) => r === 'TCPServerWrap').length
    assert.equal(after, before)
    assert.equal(process.listenerCount('SIGINT') + process.listenerCount('SIGTERM'), signalListeners)
  })
})

describe('startServer', () => {
  it('listens on an ephemeral port, serves health and shuts down cleanly', async () => {
    const { app } = createTestApp()
    const logs = captureLogs()
    const running = await startServer({ app, logger: logs.logger, host: '127.0.0.1', port: 0, shutdownTimeoutMs: 2000 })
    assert.ok(running.port > 0)

    const res = await fetch(`http://127.0.0.1:${running.port}/health`)
    assert.equal(res.status, 200)
    assert.deepEqual(await res.json(), { success: true, message: 'Upliftra Network API is running.' })

    const result = await running.shutdown('test')
    assert.deepEqual(result, { forced: false })
    assert.equal(running.server.listening, false)
    await assert.rejects(fetch(`http://127.0.0.1:${running.port}/health`))

    const messages = logs.lines().map((l) => l['msg'])
    assert.ok(messages.includes('server listening'))
    assert.ok(messages.includes('shutdown started'))
    assert.ok(messages.includes('shutdown complete'))
  })

  it('lets an in-flight request finish, refuses new connections, and deduplicates shutdown', async () => {
    const { app } = createTestApp()
    const logs = captureLogs()
    const running = await startServer({ app, logger: logs.logger, host: '127.0.0.1', port: 0, shutdownTimeoutMs: 2000 })

    const slow = fetch(`http://127.0.0.1:${running.port}/__test/slow`)
    await new Promise((resolve) => setTimeout(resolve, 50))
    const first = running.shutdown('test')
    const second = running.shutdown('again')
    assert.equal(first, second)

    const slowRes = await slow
    assert.equal(slowRes.status, 200)
    assert.deepEqual(await slowRes.json(), { ok: true })
    assert.deepEqual(await first, { forced: false })
    assert.equal(logs.lines().filter((l) => l['msg'] === 'shutdown started').length, 1)
  })

  it('forces remaining connections closed once the timeout elapses', async () => {
    const { app } = createTestApp()
    const logs = captureLogs()
    const running = await startServer({ app, logger: logs.logger, host: '127.0.0.1', port: 0, shutdownTimeoutMs: 200 })

    const hanging = fetch(`http://127.0.0.1:${running.port}/__test/hang`).then(
      () => 'resolved',
      () => 'rejected',
    )
    await new Promise((resolve) => setTimeout(resolve, 50))
    const result = await running.shutdown('test')
    assert.deepEqual(result, { forced: true })
    assert.equal(await hanging, 'rejected')
    assert.ok(logs.lines().some((l) => l['msg'] === 'shutdown forced after timeout'))
  })

  it('applies explicit, bounded connection timeouts and reports them', async () => {
    const { app } = createTestApp()
    const logs = captureLogs()
    const running = await startServer({ app, logger: logs.logger, host: '127.0.0.1', port: 0, shutdownTimeoutMs: 1000 })
    try {
      assert.deepEqual(HTTP_SERVER_TIMEOUTS, { keepAliveMs: 65_000, headersMs: 66_000, requestMs: 70_000, socketIdleMs: 120_000, connectionsCheckIntervalMs: 5_000 })
      assert.equal(running.server.keepAliveTimeout, 65_000)
      assert.equal(running.server.headersTimeout, 66_000)
      assert.equal(running.server.requestTimeout, 70_000)
      assert.equal(running.server.timeout, 120_000)
      assert.ok(HTTP_SERVER_TIMEOUTS.requestMs > 30_000, 'the upload body deadline (30 s) stays the stricter, inner bound')
      assert.ok(HTTP_SERVER_TIMEOUTS.requestMs < 300_000, 'tighter than Node\'s 5 min default')
      assert.ok(HTTP_SERVER_TIMEOUTS.keepAliveMs > 60_000, 'longer than the usual 60 s proxy idle timeout')
      const line = logs.lines().find((l) => l['msg'] === 'server listening')
      assert.deepEqual(line?.['timeouts'], HTTP_SERVER_TIMEOUTS)
    } finally {
      await running.shutdown('test')
    }
  })

  it('refuses timeout overrides that would disable a bound or invert keep-alive and headers', () => {
    assert.deepEqual(resolveTimeouts(undefined), HTTP_SERVER_TIMEOUTS)
    assert.equal(resolveTimeouts({ keepAliveMs: 100, headersMs: 200, requestMs: 250 }).requestMs, 250)
    assert.throws(() => resolveTimeouts({ requestMs: 0 }), RangeError)
    assert.throws(() => resolveTimeouts({ socketIdleMs: -1 }), RangeError)
    assert.throws(() => resolveTimeouts({ headersMs: 1.5 }), RangeError)
    assert.throws(() => resolveTimeouts({ keepAliveMs: 70_000, headersMs: 70_000 }), /headersMs must exceed keepAliveMs/)
    assert.throws(() => resolveTimeouts({ requestMs: 65_999 }), /requestMs must be at least headersMs/)
  })

  it('closes a client that never finishes sending its request head', async () => {
    const { app } = createTestApp()
    const logs = captureLogs()
    const running = await startServer({
      app,
      logger: logs.logger,
      host: '127.0.0.1',
      port: 0,
      shutdownTimeoutMs: 1000,
      timeouts: { keepAliveMs: 150, headersMs: 200, requestMs: 200, socketIdleMs: 5_000, connectionsCheckIntervalMs: 25 },
    })
    try {
      const started = Date.now()
      const outcome = await new Promise<{ closed: boolean; response: string }>((resolve, reject) => {
        let response = ''
        const socket = connect(running.port, '127.0.0.1', () => {
          socket.write('GET /health HTTP/1.1\r\nHost: 127.0.0.1\r\nX-Slow: ')
        })
        socket.on('data', (chunk) => {
          response += chunk.toString()
        })
        socket.on('close', () => resolve({ closed: true, response }))
        socket.on('error', reject)
        setTimeout(() => {
          socket.destroy()
          resolve({ closed: false, response })
        }, 3_000).unref()
      })
      assert.equal(outcome.closed, true, 'the slow client must be disconnected')
      assert.ok(Date.now() - started < 2_000, 'disconnection must follow the headers bound closely')
      assert.match(outcome.response, /^HTTP\/1\.1 408 /)
    } finally {
      await running.shutdown('test')
    }
  })

  it('closes an idle keep-alive connection after the keep-alive bound', async () => {
    const { app } = createTestApp()
    const logs = captureLogs()
    const running = await startServer({
      app,
      logger: logs.logger,
      host: '127.0.0.1',
      port: 0,
      shutdownTimeoutMs: 1000,
      timeouts: { keepAliveMs: 150, headersMs: 200, requestMs: 2_000, socketIdleMs: 5_000, connectionsCheckIntervalMs: 25 },
    })
    try {
      const started = Date.now()
      const outcome = await new Promise<{ closedAfterMs: number; response: string }>((resolve, reject) => {
        let response = ''
        const socket = connect(running.port, '127.0.0.1', () => {
          socket.write('GET /health HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: keep-alive\r\n\r\n')
        })
        socket.on('data', (chunk) => {
          response += chunk.toString()
        })
        socket.on('close', () => resolve({ closedAfterMs: Date.now() - started, response }))
        socket.on('error', reject)
        setTimeout(() => {
          socket.destroy()
          reject(new Error('idle keep-alive connection was not closed'))
        }, 3_000).unref()
      })
      assert.match(outcome.response, /^HTTP\/1\.1 200 /, 'the request itself was answered before the idle close')
      assert.ok(outcome.closedAfterMs >= 100 && outcome.closedAfterMs < 2_000, `closed after ${outcome.closedAfterMs} ms`)
    } finally {
      await running.shutdown('test')
    }
  })

  it('lets a request that completes during the HTTP drain hand its e-mail over, then drains delivery with the pool', async () => {
    // Mirrors src/index.ts: the dispatcher is drained inside closeResources,
    // i.e. only after the HTTP server has closed, so intake stays open for
    // every request the drain lets finish.
    const logs = captureLogs()
    const sender = createFakeEmailSender()
    const dispatcher = createEmailDispatcher({ sender, logger: logs.logger })
    const outcomes: string[] = []
    const app = express()
    app.get('/slow', (_req, res) => {
      setTimeout(() => {
        outcomes.push(dispatcher.enqueue({ kind: 'registration', to: 'member@example.test', subject: 'dummy', text: 'dummy #t=dummy-token' }, { operation: 'auth.register.email', log: logs.logger }))
        res.status(202).json({ accepted: true })
      }, 120)
    })
    // What the handler had done by the time resources were closed. The
    // drain cannot finish before the in-flight response has been written,
    // and the handler enqueues before it answers, so a correct shutdown
    // always sees the e-mail queued here. This is an ordering fact, not a
    // timing one, so it holds however slowly the machine runs the timers.
    let outcomesWhenResourcesClosed: string[] | undefined
    const running = await startServer({
      app,
      logger: logs.logger,
      host: '127.0.0.1',
      port: 0,
      shutdownTimeoutMs: 2_000,
      closeResources: async (budgetMs) => {
        outcomesWhenResourcesClosed = [...outcomes]
        const drained = await dispatcher.drain(budgetMs)
        return { forced: drained.forced }
      },
    })
    const response = new Promise<number>((resolve, reject) => {
      const socket = connect(running.port, '127.0.0.1', () => {
        socket.write('GET /slow HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n')
      })
      let head = ''
      socket.on('data', (chunk) => {
        head += chunk.toString()
      })
      socket.on('close', () => resolve(Number(/^HTTP\/1\.1 (\d{3})/.exec(head)?.[1])))
      socket.on('error', reject)
    })
    await new Promise((resolve) => setTimeout(resolve, 30))
    assert.deepEqual(outcomes, [], 'the request is still in flight when shutdown starts')
    const result = await running.shutdown('test')
    assert.equal(await response, 202, 'the in-flight request finished during the drain')
    assert.deepEqual(outcomes, ['queued'], 'intake was still open when the request completed')
    assert.equal(sender.sent.length, 1, 'the message was delivered before shutdown completed')
    assert.equal(result.forced, false)
    assert.deepEqual(outcomesWhenResourcesClosed, ['queued'], 'resources closed only after the HTTP drain let the request finish')
    assert.equal(dispatcher.enqueue({ kind: 'registration', to: 'late@example.test', subject: 'dummy', text: 'dummy' }, { operation: 'auth.register.email', log: logs.logger }), 'dropped', 'intake is closed once resources are closed')
    assert.ok(!logs.raw().includes('member@') && !logs.raw().includes('dummy-token'))
  })

  it('rejects when the port is already in use', async () => {
    const { app } = createTestApp()
    const logs = captureLogs()
    const first = await startServer({ app, logger: logs.logger, host: '127.0.0.1', port: 0, shutdownTimeoutMs: 1000 })
    await assert.rejects(
      startServer({ app, logger: logs.logger, host: '127.0.0.1', port: first.port, shutdownTimeoutMs: 1000 }),
      (error: NodeJS.ErrnoException) => error.code === 'EADDRINUSE',
    )
    await first.shutdown('test')
  })

  it('serialises system errors as allowlisted codes without their message', () => {
    const logs = captureLogs()
    const error = Object.assign(new Error('listen EADDRINUSE: dummy-address-secret 127.0.0.1:1'), { code: 'EADDRINUSE' })
    logs.logger.error({ err: error, operation: 'startup' }, 'startup failed')
    const line = logs.lines()[0]!
    const { location, ...rest } = line['err'] as Record<string, unknown>
    assert.deepEqual(rest, { kind: 'unexpected', errorClass: 'Error', code: 'EADDRINUSE' })
    assert.match(String(location), /^tests\/server\.test\.ts:\d+:\d+$/)
    assert.equal(line['operation'], 'startup')
    assert.ok(!logs.raw().includes('dummy-address-secret'))
  })
})

interface ChildRun {
  readonly code: number | null
  readonly output: string
}

interface RunEntryOptions {
  /** Synthetic files to place in the child's isolated working directory. */
  readonly workdirFiles?: Record<string, string>
}

/**
 * Runs the application entry in an isolated child: fresh temp working
 * directory on the TEMP/TMP root, absolute entry and loader paths, a minimal
 * explicit environment (never the parent's), and the network guard in
 * deny-all mode installed through NODE_OPTIONS before any module loads. The
 * parent registers the child's port with its own guard only for the
 * duration of the run.
 */
function runEntry(
  env: Record<string, string>,
  onReady?: (port: number) => Promise<void>,
  args: readonly string[] = [fileURLToPath(ENTRY_PATH)],
  options: RunEntryOptions = {},
): Promise<ChildRun> {
  return new Promise((resolve, reject) => {
    const guard = offlineGuard()
    const port = Number(env['PORT'])
    const registered = Number.isInteger(port) && port > 0
    if (registered) guard.allowPort(port)
    const workdir = createIsolatedWorkdir('upliftra-entry-', options.workdirFiles)
    const cleanup = () => {
      if (registered) guard.revokePort(port)
      rmSync(workdir, { recursive: true, force: true })
    }

    const child = spawn(process.execPath, ['--import', TSX_LOADER_URL, ...args], {
      cwd: workdir,
      env: createIsolatedChildEnv(workdir, env),
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let output = ''
    let readyHandled = false
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error(`entry process timed out; output so far:\n${output}`))
    }, 20_000)

    const onData = (chunk: Buffer) => {
      output += chunk.toString()
      if (!readyHandled && onReady && output.includes('"startup complete"')) {
        readyHandled = true
        const port = Number(env['PORT'])
        onReady(port)
          .then(() => {
            // Windows has no signal delivery to a child; kill() terminates it
            // outright, so graceful exit is asserted only on POSIX platforms.
            child.kill(process.platform === 'win32' ? undefined : 'SIGTERM')
          })
          .catch((error) => {
            child.kill()
            reject(error)
          })
      }
    }
    child.stdout.on('data', onData)
    child.stderr.on('data', onData)
    child.on('error', (error) => {
      clearTimeout(timer)
      cleanup()
      reject(error)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      cleanup()
      resolve({ code, output })
    })
  })
}

describe('entry point (child process)', () => {
  let CHILD_EMAIL_ENV: Record<string, string> = {}
  let cleanupEmailEnv = () => {}
  before(() => {
    const created = createChildEmailEnv()
    CHILD_EMAIL_ENV = created.env
    cleanupEmailEnv = created.cleanup
  })
  after(() => cleanupEmailEnv())

  it('starts, answers health with request id and security headers, and stops', async () => {
    const port = await getFreePort()
    // The child builds a pg pool from the dummy local-test variables but is
    // never asked for /ready, so it opens no database connection.
    const run = await runEntry(
      { NODE_ENV: 'test', PORT: String(port), HOST: '127.0.0.1', LOG_LEVEL: 'info', APP_ORIGIN: 'http://localhost:5173', ...CHILD_DATABASE_ENV, ...CHILD_EMAIL_ENV },
      async (p) => {
        const res = await fetch(`http://127.0.0.1:${p}/health`)
        assert.equal(res.status, 200)
        assert.ok(res.headers.get('x-request-id'))
        assert.equal(res.headers.get('x-content-type-options'), 'nosniff')
        assert.deepEqual(await res.json(), { success: true, message: 'Upliftra Network API is running.' })
        const missing = await fetch(`http://127.0.0.1:${p}/api/v1/nothing`)
        assert.equal(missing.status, 404)
        const testOnly = await fetch(`http://127.0.0.1:${p}/__test/echo`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: '{}',
        })
        assert.equal(testOnly.status, 404, 'test-only route exposed by the real entry')
      },
    )
    assert.ok(run.output.includes('"server listening"'), run.output)
    assert.ok(run.output.includes('"databaseProfile":"local-test"'), run.output)
    assert.ok(run.output.includes('"request completed"'), run.output)
    assert.ok(!run.output.includes('dummy-child-password'), 'database password reached the logs')
    if (process.platform !== 'win32') {
      assert.equal(run.code, 0)
      assert.ok(run.output.includes('"shutdown complete"'), run.output)
    }
  })

  for (const [name, trigger, logMessage, operation, dummy] of [
    [
      'unhandled promise rejection',
      'Promise.reject(new TypeError("dummy-fatal-rejection-token-111", { cause: new Error("postgres://dummy:dummy-fatal-pass@db/x") }))',
      'unhandled promise rejection',
      'unhandledRejection',
      'dummy-fatal-rejection-token-111',
    ],
    [
      'uncaught exception',
      'throw new Error("dummy-fatal-exception-password-222")',
      'uncaught exception',
      'uncaughtException',
      'dummy-fatal-exception-password-222',
    ],
  ] as const) {
    it(`shuts down and exits with code 1 after an ${name}, logging safe diagnostics only`, async () => {
      const port = await getFreePort()
      // The entry module is imported unchanged; the fault is injected by the
      // test harness after startup, so no test hook exists in production code.
      const script = `import(${JSON.stringify(ENTRY_PATH.href)}); setTimeout(() => { ${trigger} }, 1200)`
      const run = await runEntry(
        { NODE_ENV: 'test', PORT: String(port), HOST: '127.0.0.1', LOG_LEVEL: 'info', ...CHILD_DATABASE_ENV, ...CHILD_EMAIL_ENV },
        undefined,
        ['--input-type=module', '-e', script],
      )
      assert.equal(run.code, 1, run.output)
      assert.ok(run.output.includes('"startup complete"'), run.output)
      assert.ok(run.output.includes(`"${logMessage}"`), run.output)
      assert.ok(run.output.includes(`"operation":"${operation}"`), run.output)
      assert.ok(run.output.includes('"kind":"unexpected"'), run.output)
      for (const value of [dummy, 'postgres://', 'dummy-fatal-pass', 'dummy-fatal']) {
        assert.ok(!run.output.includes(value), `fatal log leaked ${value}`)
      }
      assert.ok(run.output.includes('"shutdown started"'), run.output)
      assert.ok(run.output.includes('"resources closed"'), run.output)
      assert.ok(run.output.includes('"shutdown complete"'), run.output)
    })
  }

  it('ignores a synthetic .env placed in its working directory', async () => {
    const port = await getFreePort()
    const run = await runEntry(
      { NODE_ENV: 'test', PORT: String(port), HOST: '127.0.0.1', LOG_LEVEL: 'info', ...CHILD_DATABASE_ENV, ...CHILD_EMAIL_ENV },
      async (p) => {
        assert.equal((await fetch(`http://127.0.0.1:${p}/health`)).status, 200)
      },
      undefined,
      {
        workdirFiles: {
          '.env': 'APP_ORIGIN=http://sentinel-file.test\nDATABASE_PASSWORD=sentinel-file-password-000\nLOG_LEVEL=trace\n',
        },
      },
    )
    assert.ok(run.output.includes('"appOrigin":"http://localhost:5173"'), run.output)
    assert.ok(!run.output.includes('sentinel-file'), 'a .env in the working directory influenced the child')
    assert.ok(!run.output.includes('"level":10'), 'LOG_LEVEL from the sentinel file took effect')
  })

  it('does not inherit the parent environment', async () => {
    const port = await getFreePort()
    const saved = { APP_ORIGIN: process.env['APP_ORIGIN'], PGPASSWORD: process.env['PGPASSWORD'], DATABASE_URL: process.env['DATABASE_URL'] }
    process.env['APP_ORIGIN'] = 'http://sentinel-parent.test'
    process.env['PGPASSWORD'] = 'sentinel-parent-pg-password'
    process.env['DATABASE_URL'] = 'postgres://sentinel:sentinel-parent-url@127.0.0.1:5432/x'
    try {
      const run = await runEntry(
        { NODE_ENV: 'test', PORT: String(port), HOST: '127.0.0.1', LOG_LEVEL: 'info', ...CHILD_DATABASE_ENV, ...CHILD_EMAIL_ENV },
        async (p) => {
          assert.equal((await fetch(`http://127.0.0.1:${p}/health`)).status, 200)
        },
      )
      // With inheritance, PGPASSWORD/DATABASE_URL would have made startup fail closed.
      assert.ok(run.output.includes('"startup complete"'), run.output)
      assert.ok(run.output.includes('"appOrigin":"http://localhost:5173"'), run.output)
      assert.ok(!run.output.includes('sentinel-parent'), 'parent environment reached the child')
    } finally {
      for (const [name, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[name]
        else process.env[name] = value
      }
    }
  })

  it('refuses to start without database configuration, naming the variables', async () => {
    const run = await runEntry({ NODE_ENV: 'test', PORT: '5999', HOST: '127.0.0.1' })
    assert.equal(run.code, 1)
    assert.ok(run.output.includes('invalid environment configuration'), run.output)
    for (const name of ['DATABASE_HOST', 'DATABASE_USER', 'DATABASE_PASSWORD', 'DATABASE_SSL_MODE']) {
      assert.ok(run.output.includes(`"${name}"`), `${name} missing from output`)
    }
    assert.ok(!run.output.includes('"server listening"'))
  })

  it('refuses to start with ambient PostgreSQL variables present', async () => {
    const run = await runEntry({ NODE_ENV: 'test', PORT: '5999', HOST: '127.0.0.1', ...CHILD_DATABASE_ENV, ...CHILD_EMAIL_ENV, PGPASSWORD: 'dummy-ambient-pg-secret' })
    assert.equal(run.code, 1)
    assert.ok(run.output.includes('"PGPASSWORD"'), run.output)
    assert.ok(!run.output.includes('dummy-ambient-pg-secret'))
    assert.ok(!run.output.includes('"server listening"'))
  })

  it('exits with code 1 on invalid configuration and names the variable without its value', async () => {
    const run = await runEntry({ NODE_ENV: 'test', PORT: '99999-secret-port-value' })
    assert.equal(run.code, 1)
    assert.ok(run.output.includes('invalid environment configuration'), run.output)
    assert.ok(run.output.includes('"PORT"'), run.output)
    assert.ok(!run.output.includes('secret-port-value'), 'env value leaked into output')
  })
})
