import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it } from 'node:test'
import { createDatabase } from '../src/db/pool.js'
import { isAppError } from '../src/lib/errors.js'
import {
  BACKEND_DIR,
  captureLogs,
  createIsolatedChildEnv,
  createIsolatedWorkdir,
  GUARD_URL,
  offlineGuard,
  testDatabaseConfig,
  TSX_LOADER_URL,
} from './helpers.js'

const backendDir = fileURLToPath(BACKEND_DIR)

/** Attempts a raw TCP connection and reports how it ended; never hangs. */
function attempt(target: { port?: number; host?: string; path?: string }): Promise<string> {
  return new Promise((resolve) => {
    const socket = new net.Socket()
    const timer = setTimeout(() => {
      socket.destroy()
      resolve('TIMEOUT')
    }, 2_000)
    socket.once('error', (error: NodeJS.ErrnoException) => {
      clearTimeout(timer)
      resolve(`${error.code ?? 'ERROR'}: ${error.message}`)
    })
    socket.once('connect', () => {
      clearTimeout(timer)
      socket.destroy()
      resolve('CONNECTED')
    })
    if (target.path !== undefined) socket.connect({ path: target.path })
    else socket.connect(target.port!, target.host!)
  })
}

interface ChildResult {
  readonly code: number | null
  readonly output: string
}

function runIsolatedScript(script: string, extraEnv: Record<string, string> = {}): Promise<ChildResult> {
  return new Promise((resolve, reject) => {
    const workdir = createIsolatedWorkdir('upliftra-isolation-')
    const child = spawn(process.execPath, ['--import', TSX_LOADER_URL, '--input-type=module', '-e', script], {
      cwd: workdir,
      env: createIsolatedChildEnv(workdir, extraEnv),
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let output = ''
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error(`isolated script timed out:\n${output}`))
    }, 20_000)
    child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()))
    child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()))
    child.on('error', reject)
    child.on('close', (code) => {
      clearTimeout(timer)
      rmSync(workdir, { recursive: true, force: true })
      resolve({ code, output })
    })
  })
}

describe('environment-file isolation of application code', () => {
  it('has no dotenv import and reads process.env only in the entry', () => {
    const files: string[] = []
    const walk = (dir: string) => {
      for (const entry of readdirSync(join(backendDir, dir), { withFileTypes: true }) as Array<{ name: string; isDirectory(): boolean }>) {
        const rel = `${dir}/${entry.name}`
        if (entry.isDirectory()) walk(rel)
        else if (entry.name.endsWith('.ts')) files.push(rel)
      }
    }
    walk('src')
    assert.ok(files.includes('src/index.ts'))
    for (const file of files) {
      const source = readFileSync(join(backendDir, file), 'utf8')
      const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
      assert.ok(!/['"]dotenv/.test(code), `${file} imports dotenv`)
      assert.ok(!/env-file/.test(code), `${file} loads an environment file`)
      if (file !== 'src/index.ts') assert.ok(!/process\.env/.test(code), `${file} reads process.env`)
    }
  })

  it('loads environment files only through the owner-invoked scripts', () => {
    const pkg = JSON.parse(readFileSync(join(backendDir, 'package.json'), 'utf8')) as { scripts: Record<string, string> }
    assert.equal(pkg.scripts['dev'], 'tsx watch --env-file-if-exists=.env src/index.ts')
    assert.equal(pkg.scripts['start'], 'node --env-file-if-exists=.env dist/index.js')
    assert.equal(pkg.scripts['test'], 'node --import ./tests/support/offline-network-guard.mjs --import tsx --test "tests/*.test.ts"')
    assert.equal(pkg.scripts['test:db'], 'node --import tsx --test tests/integration/local-db.integration.test.ts')
    assert.ok(!/env-file/.test(pkg.scripts['test']!), 'the offline test script must not load an environment file')
  })

  it("parses representative password values the way the documented rules say (Node's env-file parser)", async () => {
    const workdir = createIsolatedWorkdir('upliftra-envfile-')
    try {
      const file = join(workdir, 'synthetic.env')
      writeFileSync(
        file,
        [
          'P1="p@ss word#1 \'q\'"',
          "P2='back\\slash'",
          'P3=plain',
          'P4="line\\nbreak"',
          'P5=has#hash',
          'P6=trail #comment',
          'P7="  padded  "',
        ].join('\n') + '\n',
      )
      const result = await new Promise<ChildResult>((resolve, reject) => {
        const child = spawn(
          process.execPath,
          [`--env-file=${file}`, '-e', 'console.log(JSON.stringify({P1:process.env.P1,P2:process.env.P2,P3:process.env.P3,P4:process.env.P4,P5:process.env.P5,P6:process.env.P6,P7:process.env.P7}))'],
          { cwd: workdir, env: createIsolatedChildEnv(workdir, {}), stdio: ['ignore', 'pipe', 'pipe'] },
        )
        let output = ''
        child.stdout.on('data', (c: Buffer) => (output += c.toString()))
        child.stderr.on('data', (c: Buffer) => (output += c.toString()))
        child.on('error', reject)
        child.on('close', (code) => resolve({ code, output }))
      })
      assert.equal(result.code, 0, result.output)
      const parsed = JSON.parse(result.output.trim().split('\n').pop()!) as Record<string, string>
      assert.deepEqual(parsed, {
        P1: "p@ss word#1 'q'",
        P2: 'back\\slash',
        P3: 'plain',
        P4: 'line\nbreak',
        P5: 'has',
        P6: 'trail',
        P7: '  padded  ',
      })
    } finally {
      rmSync(workdir, { recursive: true, force: true })
    }
  })
})

describe('offline network guard: policy', () => {
  it('is installed in registry mode for the offline suite', () => {
    const guard = offlineGuard()
    assert.equal(guard.installed, true)
    assert.equal(guard.mode, 'registry')
  })

  it('denies PostgreSQL, alternative database and unregistered loopback ports', () => {
    const guard = offlineGuard()
    for (const port of [5432, 6543, 5433, 15432, 5000, 80, 443, 1]) {
      assert.equal(guard.evaluate({ port, host: '127.0.0.1' }).allowed, false, `port ${port}`)
    }
    assert.equal(guard.evaluate({ port: 5432, host: '::1' }).allowed, false)
  })

  it('denies non-loopback destinations, hostnames and mapped non-loopback addresses', () => {
    const guard = offlineGuard()
    for (const host of ['192.0.2.1', '10.0.0.5', '8.8.8.8', '::ffff:192.0.2.1', 'localhost', 'db.example.test', 'aws-1-ap-northeast-1.pooler.supabase.com']) {
      const verdict = guard.evaluate({ port: 1 + 50_000, host })
      assert.equal(verdict.allowed, false, host)
      assert.equal(verdict.reason, 'destination is not a loopback IP address', host)
    }
  })

  it('denies socket paths and invalid ports', () => {
    const guard = offlineGuard()
    assert.equal(guard.evaluate({ path: '/tmp/postgres.sock' }).allowed, false)
    assert.equal(guard.evaluate({ path: String.raw`\\.\pipe\postgres` }).allowed, false)
    for (const port of [0, -1, 65536, 'abc', '']) {
      assert.equal(guard.evaluate({ port: port as number, host: '127.0.0.1' }).allowed, false, String(port))
    }
  })

  it('allows every loopback representation of a registered port and nothing after revocation', () => {
    const guard = offlineGuard()
    const port = 49_999
    guard.allowPort(port)
    try {
      for (const host of ['127.0.0.1', '127.9.9.9', '::1', '[::1]', '0:0:0:0:0:0:0:1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::1%lo0']) {
        assert.equal(guard.evaluate({ port, host }).allowed, true, host)
      }
      assert.equal(guard.evaluate({ port: String(port), host: '127.0.0.1' }).allowed, true)
    } finally {
      guard.revokePort(port)
    }
    assert.equal(guard.evaluate({ port, host: '127.0.0.1' }).allowed, false)
  })

  it('understands every argument form Socket.connect receives', () => {
    const guard = offlineGuard()
    assert.deepEqual(guard.parseConnectArguments([15432, '127.0.0.1']), { port: 15432, host: '127.0.0.1' })
    assert.deepEqual(guard.parseConnectArguments(['15432', '127.0.0.1']), { port: '15432', host: '127.0.0.1' })
    assert.deepEqual(guard.parseConnectArguments([{ port: 15432, host: '::1' }]), { port: 15432, host: '::1' })
    assert.deepEqual(guard.parseConnectArguments([{ port: 15432 }]), { port: 15432, host: 'localhost' })
    assert.deepEqual(guard.parseConnectArguments([[{ port: 15432, host: '127.0.0.1' }, () => undefined]]), { port: 15432, host: '127.0.0.1' })
    assert.deepEqual(guard.parseConnectArguments([{ path: '/tmp/x.sock' }]), { path: '/tmp/x.sock' })
    // Node's http agent passes path: null with port and host for ordinary TCP.
    assert.deepEqual(guard.parseConnectArguments([[{ port: 15432, host: '127.0.0.1', path: null }, () => undefined]]), { port: 15432, host: '127.0.0.1' })
    assert.deepEqual(guard.parseConnectArguments([{ port: 15432, host: '127.0.0.1', path: '' }]), { port: 15432, host: '127.0.0.1' })
    assert.deepEqual(guard.parseConnectArguments([String.raw`\\.\pipe\x`]), { path: String.raw`\\.\pipe\x` })
  })
})

describe('offline network guard: sockets', () => {
  it('rejects an unregistered loopback port without hanging and records the attempt', async () => {
    const guard = offlineGuard()
    const before = guard.blockedAttempts().length
    const outcome = await attempt({ port: 15432, host: '127.0.0.1' })
    assert.match(outcome, /^EOFFLINEGUARD: offline network guard: loopback port is not a registered test endpoint/)
    assert.ok(guard.blockedAttempts().length > before)
  })

  it('rejects non-loopback destinations and socket paths at the socket layer', async () => {
    assert.match(await attempt({ port: 80, host: '192.0.2.1' }), /EOFFLINEGUARD.*not a loopback IP/)
    assert.match(await attempt({ path: String.raw`\\.\pipe\upliftra-guard-probe` }), /EOFFLINEGUARD.*socket path/)
  })

  it('allows a server this process binds and revokes the port when it closes', async () => {
    const guard = offlineGuard()
    const server = net.createServer((socket) => socket.end())
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as { port: number }
    assert.ok(guard.allowedPorts().includes(port), 'listening server must be registered automatically')
    assert.equal(await attempt({ port, host: '127.0.0.1' }), 'CONNECTED')
    await new Promise<void>((resolve) => server.close(() => resolve()))
    assert.ok(!guard.allowedPorts().includes(port), 'closed server must be revoked')
    assert.match(await attempt({ port, host: '127.0.0.1' }), /EOFFLINEGUARD/)
  })

  it('blocks the pg driver on its ordinary connection path before any packet is sent', async () => {
    const guard = offlineGuard()
    const logs = captureLogs()
    // Synthetic configuration pointing at a loopback port that is neither
    // registered nor a real database port; the guard refuses it regardless.
    const database = createDatabase({ config: testDatabaseConfig({ port: 15432 }), logger: logs.logger, timeouts: { readinessMs: 1_000, closeMs: 500 } })
    try {
      await assert.rejects(database.ping(), (error: unknown) => {
        if (!isAppError(error) || error.code !== 'DATABASE_UNAVAILABLE' || !error.message.includes('(connect)')) return false
        // The driver surfaces the guard's socket error (directly or wrapped); find it in the cause chain.
        let cause: unknown = error.cause
        for (let depth = 0; depth < 5 && cause instanceof Error; depth += 1) {
          if ((cause as NodeJS.ErrnoException).code === 'EOFFLINEGUARD' || /offline network guard/.test(cause.message)) return true
          cause = (cause as { cause?: unknown }).cause
        }
        return false
      })
      const attempts = guard.blockedAttempts()
      assert.ok(attempts.some((a) => a.host === '127.0.0.1' && Number(a.port) === 15432), 'driver attempt was not recorded by the guard')
      assert.ok(!logs.raw().includes('dummy-test-password'), 'password reached the logs')
    } finally {
      await database.close()
    }
  })
})

describe('offline network guard: child processes', () => {
  it('is installed in deny-all mode before any module of the child runs', async () => {
    const script = [
      'const g = globalThis.__upliftraOfflineGuard',
      'console.log(JSON.stringify({ installed: g?.installed === true, mode: g?.mode }))',
      "const net = await import('node:net')",
      'const s = new net.Socket()',
      "s.once('error', (e) => { console.log('attempt:', e.code, e.message); })",
      "s.connect(15432, '127.0.0.1')",
    ].join('\n')
    const result = await runIsolatedScript(script)
    assert.equal(result.code, 0, result.output)
    assert.ok(result.output.includes('{"installed":true,"mode":"deny-all"}'), result.output)
    assert.match(result.output, /attempt: EOFFLINEGUARD offline network guard: all outbound connections are denied/)
  })

  it('receives only the explicitly constructed environment', async () => {
    const saved = process.env['UPLIFTRA_SENTINEL']
    process.env['UPLIFTRA_SENTINEL'] = 'sentinel-should-not-leak'
    try {
      const result = await runIsolatedScript(
        "console.log(JSON.stringify({ sentinel: process.env.UPLIFTRA_SENTINEL ?? null, options: process.env.NODE_OPTIONS, mode: process.env.UPLIFTRA_OFFLINE_GUARD_MODE, keys: Object.keys(process.env).filter(k => /^(PG|DATABASE_|NODE_TLS|NODE_EXTRA)/.test(k)) }))",
      )
      assert.equal(result.code, 0, result.output)
      const line = JSON.parse(result.output.trim().split('\n').pop()!) as { sentinel: string | null; options: string; mode: string; keys: string[] }
      assert.equal(line.sentinel, null)
      assert.equal(line.options, `--import ${GUARD_URL}`)
      assert.equal(line.mode, 'deny-all')
      assert.deepEqual(line.keys, [])
    } finally {
      if (saved === undefined) delete process.env['UPLIFTRA_SENTINEL']
      else process.env['UPLIFTRA_SENTINEL'] = saved
    }
  })
})
