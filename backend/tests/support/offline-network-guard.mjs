// Offline test network guard: default-deny outbound TCP for the test process.
//
// Loaded with `node --import ./tests/support/offline-network-guard.mjs` by
// `npm test`, and injected into child processes through NODE_OPTIONS, so it
// is installed before any application module runs. It is plain JavaScript
// (no TypeScript loader needed) and has no dependencies.
//
// Policy
//   registry mode (default): an outbound connection is allowed only when the
//     destination is a loopback IP address AND the port was registered as a
//     test-owned endpoint. Ports are registered automatically when a server
//     bound by THIS process starts listening and removed when it closes, and
//     may be registered explicitly (for a child process the test spawned).
//   deny-all mode (UPLIFTRA_OFFLINE_GUARD_MODE=deny-all): every outbound
//     connection is refused. Used for child processes that only need to
//     listen.
//   Always refused: non-loopback destinations, hostnames (including
//   "localhost", which would need DNS), Unix-domain socket and Windows named
//   pipe paths, and invalid ports.
//
// Mechanism: `net.Socket.prototype.connect` is wrapped. Every outbound TCP
// connection Node makes through the public API goes through it: net.connect
// and net.createConnection (they call socket.connect with a normalized
// argument array), http/https/undici (node fetch), supertest, pg (which
// creates a net.Socket and calls connect(port, host)), and tls.connect
// (TLSSocket inherits connect). A refused socket is destroyed on the next
// tick with an error whose code is EOFFLINEGUARD, so callers see an ordinary
// connection failure instead of a hang.
//
// Scope and limits: this is an in-process JavaScript hook, not an operating
// system firewall or a sandbox. It does not cover UDP (dgram), DNS
// resolution, worker threads or child processes that are started without
// NODE_OPTIONS, native addons, or code that deliberately restores the
// original method. Its purpose is to make accidental database or network
// access from the offline test path fail loudly.

import net from 'node:net'

const MODE = process.env.UPLIFTRA_OFFLINE_GUARD_MODE === 'deny-all' ? 'deny-all' : 'registry'

const loopback = new net.BlockList()
loopback.addSubnet('127.0.0.0', 8, 'ipv4')
loopback.addAddress('::1', 'ipv6')

const allowedPorts = new Set()
const blockedAttempts = []

function normalizeHost(host) {
  if (typeof host !== 'string') return undefined
  let value = host.trim()
  if (value.startsWith('[') && value.endsWith(']')) value = value.slice(1, -1)
  const zone = value.indexOf('%')
  if (zone !== -1) value = value.slice(0, zone)
  return value
}

function isLoopbackAddress(host) {
  const version = net.isIP(host)
  if (version === 0) return false
  // BlockList matches IPv4-mapped IPv6 addresses (::ffff:127.0.0.1 and the
  // hexadecimal form ::ffff:7f00:1) against the IPv4 subnet rule.
  return loopback.check(host, version === 6 ? 'ipv6' : 'ipv4')
}

/** Extracts { port, host, path } from the argument forms Socket.connect accepts. */
export function parseConnectArguments(args) {
  let first = args[0]
  let second = args[1]
  // net.connect / net.createConnection pass their normalized [options, cb] array.
  if (Array.isArray(first)) {
    first = first[0]
    second = undefined
  }
  if (first !== null && typeof first === 'object') {
    // Node treats only a truthy `path` as a socket path; http agents pass
    // `path: null` alongside port and host for ordinary TCP connections.
    if (typeof first.path === 'string' && first.path !== '') return { path: first.path }
    if (first.path && typeof first.path !== 'string') return { path: String(first.path) }
    return { port: first.port, host: first.host === undefined ? 'localhost' : first.host }
  }
  if (typeof first === 'string' && Number.isNaN(Number(first))) return { path: first }
  return { port: first, host: typeof second === 'string' ? second : 'localhost' }
}

/** Pure policy decision; exported for tests. */
export function evaluate(target) {
  if (target.path !== undefined) return { allowed: false, reason: 'socket path connections are not permitted' }
  const port = Number(target.port)
  if (!Number.isInteger(port) || port < 1 || port > 65535) return { allowed: false, reason: 'invalid port' }
  const host = normalizeHost(target.host ?? 'localhost') ?? ''
  if (!isLoopbackAddress(host)) return { allowed: false, reason: 'destination is not a loopback IP address' }
  if (MODE === 'deny-all') return { allowed: false, reason: 'all outbound connections are denied in this process' }
  if (!allowedPorts.has(port)) return { allowed: false, reason: 'loopback port is not a registered test endpoint' }
  return { allowed: true, reason: 'registered test endpoint' }
}

function describe(target) {
  return target.path !== undefined ? `path=${target.path}` : `${normalizeHost(target.host ?? 'localhost')}:${target.port}`
}

const originalConnect = net.Socket.prototype.connect
net.Socket.prototype.connect = function guardedConnect(...args) {
  const target = parseConnectArguments(args)
  const verdict = evaluate(target)
  if (!verdict.allowed) {
    blockedAttempts.push({ ...target, reason: verdict.reason })
    const error = new Error(`offline network guard: ${verdict.reason} (${describe(target)})`)
    error.code = 'EOFFLINEGUARD'
    process.nextTick(() => {
      if (!this.destroyed) this.destroy(error)
    })
    return this
  }
  return originalConnect.apply(this, args)
}

// Servers bound by this process register their port while listening. A bind
// to an IP address completes synchronously inside listen() (supertest then
// sends its request before the 'listening' event fires), so the port is
// registered immediately when address() is already available and on
// 'listening' otherwise (hostname binds resolve asynchronously).
const originalListen = net.Server.prototype.listen
net.Server.prototype.listen = function guardedListen(...args) {
  const result = originalListen.apply(this, args)
  let registered = false
  const register = () => {
    if (registered) return
    const address = this.address()
    if (address && typeof address === 'object') {
      registered = true
      allowedPorts.add(address.port)
      this.once('close', () => allowedPorts.delete(address.port))
    }
  }
  register()
  // Prepend so the port is registered before any listener attached earlier
  // (supertest sends its first request from inside its own 'listening'
  // handler, which it attaches before calling listen()).
  if (!registered) this.prependOnceListener('listening', register)
  return result
}

const api = Object.freeze({
  installed: true,
  mode: MODE,
  evaluate,
  parseConnectArguments,
  allowPort(port) {
    allowedPorts.add(Number(port))
  },
  revokePort(port) {
    allowedPorts.delete(Number(port))
  },
  allowedPorts: () => [...allowedPorts],
  blockedAttempts: () => blockedAttempts.map((a) => ({ ...a })),
})

Object.defineProperty(globalThis, '__upliftraOfflineGuard', { value: api, writable: false, configurable: false, enumerable: false })
