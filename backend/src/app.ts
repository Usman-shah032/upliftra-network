import express, { type Express } from 'express'
import helmet from 'helmet'
import { API_V1_PREFIX, createApiV1Router } from './api/v1/router.js'
import type { AuthModule } from './auth/module.js'
import type { EdgeConfig } from './config/edge.js'
import type { AppConfig } from './config/env.js'
import type { Logger } from './lib/logger.js'
import type { ProfileModule } from './profile/module.js'
import type { MembersModule } from './members/module.js'
import { corsPolicy } from './middleware/corsPolicy.js'
import { EDGE_PROTECTED_PREFIX, edgeAuthentication } from './middleware/edgeAuthentication.js'
import { errorHandler } from './middleware/errorHandler.js'
import { httpLogger } from './middleware/httpLogger.js'
import { notFound } from './middleware/notFound.js'
import { requestId } from './middleware/requestId.js'
import { createHealthRouter } from './modules/health/router.js'
import { createReadinessRouter, type ReadinessDependency } from './modules/readiness/router.js'

/**
 * Maximum accepted JSON body. 32 KiB comfortably covers the account and
 * profile payloads planned for the next phases (a few short strings) while
 * keeping a single request from tying up parser memory. Endpoints that
 * genuinely need more will declare their own limit when they are added.
 */
export const JSON_BODY_LIMIT = '32kb'

export interface CreateAppOptions {
  readonly config: AppConfig
  readonly logger: Logger
  /**
   * Edge authentication (Phase 8B.1). `observe` or `enforce` mounts the
   * secret check on `/api` before the JSON parser, every router and every
   * limiter; absent or `off` mounts nothing. `/health` and `/ready` are
   * outside `/api` and never affected.
   */
  readonly edge?: EdgeConfig
  /**
   * Database probe used by `GET /ready`. Injected so the factory never
   * builds or contacts a database itself; when absent, `/ready` answers 503.
   */
  readonly database?: ReadinessDependency
  /**
   * Authentication module (store, services, limiters, cookie policy). Built
   * by `index.ts` from the database handle and configuration; when absent
   * no `/api/v1/auth` route exists.
   */
  readonly auth?: AuthModule
  /** Profile module (store, service, limiters); needs `auth`. When absent no `/api/v1/profile` route exists. */
  readonly profile?: ProfileModule
  /** Member discovery (Phase 9A); omitted means no `/api/v1/members` routes. Needs `auth` and `profile`. */
  readonly members?: MembersModule
  /**
   * Test hook: mounts extra routes after the real ones and before the 404 and
   * error handlers, so tests can exercise parsing and error paths without
   * adding fake endpoints to the API.
   */
  readonly configureTestRoutes?: (app: Express) => void
}

/**
 * Builds the Express application without listening on a port. Importing this
 * module has no side effects; `server.ts` and `index.ts` own the lifecycle.
 *
 * Middleware order matters and is explicit:
 *  1. request id      - so every later line and error carries it
 *  2. HTTP logger     - one line per request, bound to the id
 *  3. helmet          - security headers on every response, errors included
 *  4. CORS policy     - before parsing so preflights never read a body
 *  5. edge check      - on `/api` only, when configured: refuses or records
 *                       before any body is read or any limiter is consulted
 *  6. JSON parser     - bounded, strict, JSON only
 *  7. routes          - health, readiness, versioned API, optional test routes
 *  8. JSON 404
 *  9. JSON error handler
 */
export function createApp({ config, logger, edge, database, auth, profile, members, configureTestRoutes }: CreateAppOptions): Express {
  const app = express()

  app.disable('x-powered-by')
  app.set('env', config.nodeEnv)
  app.set('trust proxy', config.trustProxy)

  app.use(requestId())
  app.use(httpLogger(logger))
  app.use(
    helmet({
      // The API only ever returns JSON. This policy forbids a browser from
      // running or embedding anything from these responses. It is unrelated
      // to the React application's own CSP, which its host must set.
      contentSecurityPolicy: {
        useDefaults: false,
        directives: { 'default-src': ["'none'"], 'frame-ancestors': ["'none'"] },
      },
    }),
  )
  app.use(corsPolicy({ allowedOrigins: [config.appOrigin] }))
  if (edge && edge.mode !== 'off') app.use(EDGE_PROTECTED_PREFIX, edgeAuthentication(edge))
  app.use(express.json({ limit: JSON_BODY_LIMIT, strict: true, type: 'application/json' }))

  app.use(createHealthRouter())
  app.use(createReadinessRouter(database))
  app.use(API_V1_PREFIX, createApiV1Router({ auth, profile, members }))
  configureTestRoutes?.(app)

  app.use(notFound())
  app.use(errorHandler({ logger }))

  return app
}
