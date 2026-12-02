import 'dotenv/config'
import { createApp } from './app.js'
import { EnvValidationError, parseEnv, type AppConfig } from './config/env.js'
import { createLogger } from './lib/logger.js'
import { startServer } from './server.js'

/**
 * Process entry point: load `.env` (if present), validate configuration,
 * build the app, listen, and wire process-level lifecycle handling.
 *
 * Signals: SIGINT and SIGTERM trigger a graceful shutdown (SIGBREAK too on
 * Windows, where Ctrl+Break is delivered instead of SIGTERM). Unhandled
 * rejections and uncaught exceptions are logged as fatal and also shut the
 * server down, exiting with code 1. The compiled entry (`dist/index.js`) and
 * the development watcher (`tsx watch src/index.ts`) both run this file.
 *
 * Every `{ err }` below passes through the logger's safe-error serializer, so
 * fatal and startup lines carry the allowlisted diagnostic fields only.
 */

const SIGNALS: readonly NodeJS.Signals[] =
  process.platform === 'win32' ? ['SIGINT', 'SIGTERM', 'SIGBREAK'] : ['SIGINT', 'SIGTERM']

/** Extra time allowed for the event loop to drain after shutdown before forcing exit. */
const EXIT_GRACE_MS = 1_000

function loadConfig(): AppConfig | undefined {
  try {
    return parseEnv(process.env)
  } catch (error) {
    if (error instanceof EnvValidationError) {
      createLogger({ level: 'fatal' }).fatal({ issues: error.issues }, 'invalid environment configuration')
      return undefined
    }
    throw error
  }
}

async function main(): Promise<void> {
  const config = loadConfig()
  if (!config) {
    process.exitCode = 1
    return
  }

  const logger = createLogger({ level: config.logLevel })
  const app = createApp({ config, logger })

  const running = await startServer({
    app,
    logger,
    host: config.host,
    port: config.port,
    shutdownTimeoutMs: config.shutdownTimeoutMs,
  })

  logger.info({ nodeEnv: config.nodeEnv, appOrigin: config.appOrigin, logLevel: config.logLevel }, 'startup complete')

  const stop = (reason: string, exitCode: number): void => {
    void running.shutdown(reason).then((result) => {
      process.exitCode = result.forced ? Math.max(exitCode, 1) : exitCode
      // Normally the loop is empty now and the process exits on its own. The
      // unref'd timer only fires if something else keeps the loop alive.
      setTimeout(() => process.exit(process.exitCode ?? 0), EXIT_GRACE_MS).unref()
    })
  }

  for (const signal of SIGNALS) {
    process.once(signal, () => stop(signal, 0))
  }
  process.once('unhandledRejection', (reason) => {
    logger.fatal({ err: reason, operation: 'unhandledRejection' }, 'unhandled promise rejection')
    stop('unhandledRejection', 1)
  })
  process.once('uncaughtException', (error) => {
    logger.fatal({ err: error, operation: 'uncaughtException' }, 'uncaught exception')
    stop('uncaughtException', 1)
  })
}

main().catch((error: unknown) => {
  createLogger({ level: 'fatal' }).fatal({ err: error, operation: 'startup' }, 'startup failed')
  process.exitCode = 1
})
