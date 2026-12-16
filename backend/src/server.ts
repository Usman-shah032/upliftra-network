import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Express } from 'express'
import type { Logger } from './lib/logger.js'

export interface CloseResult {
  readonly forced: boolean
}

/**
 * Explicit bounds on every HTTP connection, replacing Node's defaults
 * (5 s keep-alive, 60 s headers, 5 min request, no socket inactivity limit,
 * 30 s enforcement interval):
 *
 * - `keepAliveMs` 65 s: how long an idle keep-alive connection is kept. It
 *   is deliberately LONGER than the 60 s idle timeout common to load
 *   balancers and reverse proxies, so the proxy, not this server, closes an
 *   idle upstream connection and no request lands on a socket this server
 *   is closing (the usual cause of sporadic 502s). A proxy whose upstream
 *   idle timeout exceeds 65 s must be lowered, or this value raised.
 * - `headersMs` 66 s: the whole request head must arrive within this time
 *   (must exceed `keepAliveMs` so an idle connection is not misreported as
 *   a slow client). A client that trickles headers gets 408 and is closed.
 * - `requestMs` 70 s: the entire request, body included, must arrive within
 *   this time (Node requires it to be at least `headersMs`); the
 *   profile-picture upload keeps its own stricter 30 s absolute body
 *   deadline inside it (`src/profile/uploadBody.ts`), so this is the outer
 *   bound for every other route and a backstop for that one. Far below
 *   Node's 5 min default, so slow-client protection is tightened, not
 *   weakened.
 * - `socketIdleMs` 120 s: no bytes in either direction for this long closes
 *   the socket. The slowest legitimate exchange (an upload waiting in the
 *   decoding queue, or a registration waiting on the e-mail provider) stays
 *   far inside it.
 * - `connectionsCheckIntervalMs` 5 s: how often Node enforces the headers
 *   and request timeouts, so a violation is acted on within five seconds of
 *   the limit instead of up to thirty.
 */
export interface HttpServerTimeouts {
  readonly keepAliveMs: number
  readonly headersMs: number
  readonly requestMs: number
  readonly socketIdleMs: number
  readonly connectionsCheckIntervalMs: number
}

export const HTTP_SERVER_TIMEOUTS: HttpServerTimeouts = {
  keepAliveMs: 65_000,
  headersMs: 66_000,
  requestMs: 70_000,
  socketIdleMs: 120_000,
  connectionsCheckIntervalMs: 5_000,
}

export interface StartServerOptions {
  readonly app: Express
  readonly logger: Logger
  readonly host: string
  /** Port to bind. Tests pass 0 to receive an ephemeral port. */
  readonly port: number
  /** Overall shutdown deadline: HTTP drain plus resource cleanup. */
  readonly shutdownTimeoutMs: number
  /** Test hook: shorter connection bounds so enforcement can be observed offline. */
  readonly timeouts?: Partial<HttpServerTimeouts>
  /**
   * Closes resources owned by the process (the database pool) after the HTTP
   * server has stopped. Receives the time still available inside the overall
   * deadline and must settle within it; the server treats an overrun as a
   * forced close.
   */
  readonly closeResources?: (budgetMs: number) => Promise<CloseResult>
}

export interface ShutdownResult {
  /** True when any phase exceeded its deadline and connections or resources were cut off. */
  readonly forced: boolean
  /** Present only when `closeResources` was supplied. */
  readonly resources?: CloseResult
}

export interface RunningServer {
  readonly server: Server
  readonly host: string
  readonly port: number
  /**
   * Stops accepting connections, lets active requests finish, closes
   * resources, all within `shutdownTimeoutMs`. Safe to call more than once:
   * later calls return the first call's promise.
   */
  shutdown(reason: string): Promise<ShutdownResult>
}

/** Part of the deadline held back for resource cleanup when resources exist. */
export const RESOURCE_CLOSE_RESERVE_MS = 2_000

export interface ShutdownBudgets {
  readonly httpMs: number
  readonly reserveMs: number
}

/**
 * HTTP drain gets the deadline minus a reserve for resource cleanup; the
 * reserve is at most 2 s and at most a quarter of the deadline, so the
 * default 10 s becomes 8 s for HTTP and about 2 s for the database. With no
 * resources the HTTP phase keeps the whole deadline, as before. The two
 * phases run sequentially inside the single `SHUTDOWN_TIMEOUT_MS` deadline;
 * the resource phase receives only what the HTTP phase left.
 */
export function shutdownBudgets(timeoutMs: number, hasResources: boolean): ShutdownBudgets {
  const reserveMs = hasResources ? Math.min(RESOURCE_CLOSE_RESERVE_MS, Math.floor(timeoutMs / 4)) : 0
  return { httpMs: timeoutMs - reserveMs, reserveMs }
}

/**
 * Binds the application to a port. Nothing here touches `process` signals or
 * exit codes; that is the entry point's job, so tests can start and stop
 * servers freely.
 */
export function startServer({
  app,
  logger,
  host,
  port,
  shutdownTimeoutMs,
  closeResources,
  timeouts,
}: StartServerOptions): Promise<RunningServer> {
  const bounds = resolveTimeouts(timeouts)
  const server = createServer(
    {
      keepAliveTimeout: bounds.keepAliveMs,
      headersTimeout: bounds.headersMs,
      requestTimeout: bounds.requestMs,
      connectionsCheckingInterval: bounds.connectionsCheckIntervalMs,
    },
    app,
  )
  server.timeout = bounds.socketIdleMs

  return new Promise<RunningServer>((resolve, reject) => {
    const onError = (error: Error) => {
      server.close()
      reject(error)
    }
    server.once('error', onError)

    server.listen(port, host, () => {
      server.off('error', onError)
      const address = server.address() as AddressInfo
      logger.info({ host: address.address, port: address.port, timeouts: bounds }, 'server listening')

      let pending: Promise<ShutdownResult> | undefined

      const shutdown = (reason: string): Promise<ShutdownResult> => {
        if (!pending) {
          pending = performShutdown(server, logger, reason, shutdownTimeoutMs, closeResources)
        }
        return pending
      }

      resolve({ server, host: address.address, port: address.port, shutdown })
    })
  })
}

/** Merges overrides over the defaults and refuses bounds that would disable a limit or break the keep-alive < headers <= request order. */
export function resolveTimeouts(overrides: Partial<HttpServerTimeouts> | undefined): HttpServerTimeouts {
  const bounds = { ...HTTP_SERVER_TIMEOUTS, ...overrides }
  for (const [name, value] of Object.entries(bounds)) {
    if (!Number.isInteger(value) || value < 1) throw new RangeError(`${name} must be a positive integer of milliseconds`)
  }
  if (bounds.headersMs <= bounds.keepAliveMs) throw new RangeError('headersMs must exceed keepAliveMs')
  if (bounds.requestMs < bounds.headersMs) throw new RangeError('requestMs must be at least headersMs')
  return bounds
}

async function performShutdown(
  server: Server,
  logger: Logger,
  reason: string,
  timeoutMs: number,
  closeResources: StartServerOptions['closeResources'],
): Promise<ShutdownResult> {
  const started = Date.now()
  const budgets = shutdownBudgets(timeoutMs, closeResources !== undefined)
  logger.info({ reason, timeoutMs, httpBudgetMs: budgets.httpMs }, 'shutdown started')

  const http = await closeHttpServer(server, budgets.httpMs)
  logger.info({ reason, forced: http.forced }, http.forced ? 'http server closed forcibly' : 'http server closed')

  let resources: CloseResult | undefined
  if (closeResources) {
    // Whatever the HTTP phase left of the overall deadline, never more. If the
    // HTTP phase was forced at its own budget this is the reserve, minus the
    // milliseconds timer scheduling took; a closer that cannot finish in that
    // time is reported as forced rather than allowed to overrun the deadline.
    const remainingMs = Math.max(0, timeoutMs - (Date.now() - started))
    resources = await closeWithinBudget(closeResources, remainingMs)
    logger.info({ reason, forced: resources.forced, budgetMs: remainingMs }, resources.forced ? 'resources closed forcibly' : 'resources closed')
  }

  const forced = http.forced || resources?.forced === true
  logger.info({ reason, forced }, forced ? 'shutdown forced after timeout' : 'shutdown complete')
  return resources ? { forced, resources } : { forced }
}

const IDLE_SWEEP_INTERVAL_MS = 50

function closeHttpServer(server: Server, timeoutMs: number): Promise<CloseResult> {
  return new Promise<CloseResult>((resolve) => {
    let settled = false
    const finish = (forced: boolean) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      clearInterval(sweep)
      resolve({ forced })
    }

    // A keep-alive socket that is busy now becomes idle when its response
    // finishes and would otherwise stay open until the keep-alive timeout, so
    // idle sockets are swept repeatedly until the server reports closed.
    const sweep = setInterval(() => server.closeIdleConnections(), IDLE_SWEEP_INTERVAL_MS)
    sweep.unref()

    const timer = setTimeout(() => {
      server.closeAllConnections()
      finish(true)
    }, timeoutMs)
    timer.unref()

    // Stop accepting new connections; the callback fires once every existing
    // connection has ended.
    server.close(() => finish(false))
    server.closeIdleConnections()
  })
}

/**
 * Runs the resource closer with a hard stop at `budgetMs`. The closer is told
 * the same budget and is expected to settle inside it; this outer timer is
 * the guarantee that an unresponsive closer cannot stall shutdown, so the
 * whole shutdown never exceeds `SHUTDOWN_TIMEOUT_MS` by more than timer
 * scheduling jitter (single-digit milliseconds on an idle event loop).
 */
async function closeWithinBudget(closeResources: (budgetMs: number) => Promise<CloseResult>, budgetMs: number): Promise<CloseResult> {
  // This timer deliberately keeps the event loop alive.
  let timer: NodeJS.Timeout | undefined
  const overrun = new Promise<CloseResult>((resolve) => {
    timer = setTimeout(() => resolve({ forced: true }), budgetMs)
  })
  try {
    return await Promise.race([closeResources(budgetMs), overrun])
  } catch {
    return { forced: true }
  } finally {
    if (timer) clearTimeout(timer)
  }
}
