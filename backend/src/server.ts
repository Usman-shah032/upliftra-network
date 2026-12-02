import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Express } from 'express'
import type { Logger } from './lib/logger.js'

export interface StartServerOptions {
  readonly app: Express
  readonly logger: Logger
  readonly host: string
  /** Port to bind. Tests pass 0 to receive an ephemeral port. */
  readonly port: number
  /** How long in-flight requests may take to finish before sockets are destroyed. */
  readonly shutdownTimeoutMs: number
}

export interface ShutdownResult {
  /** True when the timeout elapsed and remaining connections were destroyed. */
  readonly forced: boolean
}

export interface RunningServer {
  readonly server: Server
  readonly host: string
  readonly port: number
  /**
   * Stops accepting connections, lets active requests finish within the
   * timeout, then resolves. Safe to call more than once: later calls return
   * the first call's promise.
   */
  shutdown(reason: string): Promise<ShutdownResult>
}

/**
 * Binds the application to a port. Nothing here touches `process` signals or
 * exit codes; that is the entry point's job, so tests can start and stop
 * servers freely. Future resources such as a database pool should be closed
 * by the caller after `shutdown()` resolves.
 */
export function startServer({ app, logger, host, port, shutdownTimeoutMs }: StartServerOptions): Promise<RunningServer> {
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
          pending = performShutdown(server, logger, reason, shutdownTimeoutMs)
        }
        return pending
      }

      resolve({ server, host: address.address, port: address.port, shutdown })
    })
  })
}

function performShutdown(server: Server, logger: Logger, reason: string, timeoutMs: number): Promise<ShutdownResult> {
  logger.info({ reason, timeoutMs }, 'shutdown started')

  return new Promise<ShutdownResult>((resolve) => {
    let settled = false
    const finish = (forced: boolean) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      logger.info({ reason, forced }, forced ? 'shutdown forced after timeout' : 'shutdown complete')
      resolve({ forced })
    }

    // A keep-alive socket that is busy now becomes idle when its response
    // finishes and would otherwise stay open until the keep-alive timeout, so
    // idle sockets are swept repeatedly until the server reports closed.
    const sweep = setInterval(() => server.closeIdleConnections(), IDLE_SWEEP_INTERVAL_MS)
    sweep.unref()

    const timer = setTimeout(() => {
      clearInterval(sweep)
      server.closeAllConnections()
      finish(true)
    }, timeoutMs)
    timer.unref()

    // Stop accepting new connections; the callback fires once every existing
    // connection has ended.
    server.close(() => {
      clearInterval(sweep)
      finish(false)
    })
    server.closeIdleConnections()
  })
}

const IDLE_SWEEP_INTERVAL_MS = 50
