import { createApp } from './app.js'
import { parseAuthEnv, type AuthConfig } from './auth/config.js'
import { createAuthModule } from './auth/module.js'
import { DrizzleAuthStore } from './auth/store.drizzle.js'
import { parseEdgeEnv, type EdgeConfig } from './config/edge.js'
import { EnvValidationError, parseEnv, type AppConfig } from './config/env.js'
import { parseDatabaseEnv, type DatabaseConfig } from './db/config.js'
import { createDatabase, DATABASE_TIMEOUTS, type DatabaseHandle } from './db/pool.js'
import { createEmailDispatcher, createEmailSender, parseEmailBudgetEnv, parseEmailEnv, type EmailConfig, type EmailOutboundBudget } from './email/index.js'
import { systemClock } from './lib/clock.js'
import { createLogger } from './lib/logger.js'
import { createMembersModule } from './members/module.js'
import { DrizzleMembersStore } from './members/store.drizzle.js'
import { createProfileModule } from './profile/module.js'
import { DrizzleProfileStore } from './profile/store.drizzle.js'
import { startServer } from './server.js'
import { createObjectStorage, parseStorageEnv, type StorageConfig } from './storage/index.js'

/**
 * Process entry point: validate configuration from the process environment,
 * build the database handle and the app, listen, and wire process-level
 * lifecycle handling.
 *
 * This file never reads an environment file. The owner-invoked scripts load
 * `backend/.env` explicitly (`npm run dev` and `npm start` pass Node's
 * `--env-file-if-exists=.env`); running the entry any other way sees only
 * the variables already present in the process environment, so tests and
 * tooling cannot pick up real credentials by importing or executing it.
 *
 * Startup requires complete database configuration but performs no database
 * query: the pool connects lazily, so an unreachable database shows up as
 * `503` on `GET /ready`, not as a failed start. Signals: SIGINT and SIGTERM
 * trigger a graceful shutdown (SIGBREAK too on Windows). Unhandled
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

function loadConfig():
  | { app: AppConfig; edge: EdgeConfig; database: DatabaseConfig; auth: AuthConfig; email: EmailConfig; emailBudget: EmailOutboundBudget; storage: StorageConfig }
  | undefined {
  try {
    const app = parseEnv(process.env)
    const edge = parseEdgeEnv(process.env, app.nodeEnv)
    const database = parseDatabaseEnv(process.env, app.nodeEnv)
    const auth = parseAuthEnv(process.env, app.nodeEnv, app.appOrigin)
    const email = parseEmailEnv(process.env, app.nodeEnv)
    const emailBudget = parseEmailBudgetEnv(process.env)
    const storage = parseStorageEnv(process.env, app.nodeEnv)
    return { app, edge, database, auth, email, emailBudget, storage }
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

  const logger = createLogger({ level: config.app.logLevel })

  let database: DatabaseHandle
  try {
    database = createDatabase({ config: config.database, logger })
  } catch (error) {
    if (error instanceof EnvValidationError) {
      logger.fatal({ issues: error.issues }, 'invalid database configuration')
      process.exitCode = 1
      return
    }
    throw error
  }

  // The e-mail provider and the authentication module are built from the
  // validated configuration only; neither performs I/O until a request
  // needs it (the outbox directory is created on first send).
  const email = createEmailSender(config.email, systemClock)
  // Background delivery with the process-wide outbound budget (Phase 8B.1).
  const delivery = createEmailDispatcher({ sender: email, logger, budget: config.emailBudget, clock: systemClock })
  const auth = createAuthModule({
    store: new DrizzleAuthStore(database.orm),
    email,
    delivery,
    logger,
    appOrigin: config.app.appOrigin,
    legal: config.auth.legal,
    cookieSecure: config.auth.cookieSecure,
    registrationOpen: config.auth.registrationOpen,
    registrationCategories: config.auth.registrationCategories,
    clock: systemClock,
  })
  // Object storage for profile pictures: built from validated configuration only; no request
  // is made until a picture route needs one. The "none" provider answers those routes 503.
  const storage = createObjectStorage(config.storage)
  const profileStore = new DrizzleProfileStore(database.orm)
  const profile = createProfileModule({ store: profileStore, storage, clock: systemClock })
  // Member discovery (Phase 9A): read-only queries over the same tables and pool; a visible
  // member's records and picture are read through the profile store and picture service.
  const members = createMembersModule({ store: new DrizzleMembersStore(database.orm), profiles: profileStore, pictures: profile.pictures, clock: systemClock })

  const app = createApp({ config: config.app, logger, edge: config.edge, database, auth, profile, members })

  let running
  try {
    running = await startServer({
      app,
      logger,
      host: config.app.host,
      port: config.app.port,
      shutdownTimeoutMs: config.app.shutdownTimeoutMs,
      // Runs once the HTTP server has closed, so a request that was still
      // completing during the drain could hand its e-mail over. From here no
      // request can arrive: the dispatcher refuses intake, gives queued and
      // in-flight messages the remaining budget alongside the pool close,
      // and whatever is left is counted as abandoned (a forced close).
      closeResources: async (budgetMs) => {
        const [pool, delivery] = await Promise.all([database.close(budgetMs), auth.delivery.drain(budgetMs)])
        return { forced: pool.forced || delivery.forced }
      },
    })
  } catch (error) {
    await database.close(DATABASE_TIMEOUTS.closeMs)
    throw error
  }

  logger.info(
    {
      nodeEnv: config.app.nodeEnv,
      appOrigin: config.app.appOrigin,
      logLevel: config.app.logLevel,
      trustProxy: config.app.trustProxy,
      edgeProtection: config.edge.mode,
      edgeSecrets: config.edge.secrets.length,
      emailBudget: config.emailBudget,
      databaseProfile: config.database.profile,
      databaseSsl: config.database.ssl.mode,
      emailProvider: email.provider,
      storageProvider: storage.provider,
      cookieSecure: config.auth.cookieSecure,
    },
    'startup complete',
  )
  if (config.app.nodeEnv === 'production' && config.edge.mode !== 'enforce') {
    // The staged activation (docs/DEPLOYMENT.md, "Edge authentication"):
    // `off` and `observe` leave the direct path to this host open.
    logger.warn(
      { operation: 'startup', edgeProtection: config.edge.mode },
      `EDGE_PROTECTION=${config.edge.mode} in production: /api accepts requests that did not come through the edge; set enforce once observe shows every request validating`,
    )
  }
  if (config.app.nodeEnv === 'production' && config.app.trustProxy === false && config.edge.mode === 'off') {
    // Not an error: a directly exposed backend is a valid topology. Behind a
    // reverse proxy, though, this setting makes every client share the
    // proxy's address for rate limiting and the audit trail. With edge
    // authentication on, the identity comes from the edge and this value
    // is expected to be false.
    logger.warn(
      { operation: 'startup', trustProxy: false },
      'TRUST_PROXY=false in production without edge authentication: clients must reach the API directly; behind a reverse proxy set the exact hop count',
    )
  }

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
