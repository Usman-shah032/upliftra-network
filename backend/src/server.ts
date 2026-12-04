import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Express } from 'express'
import type { Logger } from './lib/logger.js'

export interface CloseResult {
  readonly forced: boolean
}

export interface StartServerOptions {
  readonly app: Express
  readonly logger: Logger
  readonly host: string
  /** Port to bind. Tests pass 0 to receive an ephemeral port. */
  readonly port: number
  /** Overall shutdown deadline: HTTP drain plus resource cleanup. */
  readonly shutdownTimeoutMs: number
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
}: StartServerOptions): Promise<RunningServer> {
  const server = createServer(app)

  return new Promise<RunningServer>((resolve, reject) => {
    const onError = (error: Error) => {
      server.close()
      reject(error)
    }
    server.once('error', onError)

    server.listen(port, host, () => {
      server.off('error', onError)
      const address = server.address() as AddressInfo
      logger.info({ host: address.address, port: address.port }, 'server listening')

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
