import { Router } from 'express'
import type { AuthModule } from '../../auth/module.js'
import { requireJson } from '../../middleware/requireJson.js'
import { AUTH_PREFIX, createAuthRouter } from '../../modules/auth/router.js'

export const API_V1_PREFIX = '/api/v1'

export interface ApiV1Options {
  /** When absent (tests of the shell, or a process without the auth wiring) no `/auth` routes exist. */
  readonly auth?: AuthModule
}

/**
 * Mount point for versioned endpoints.
 *
 * The authentication router is attached first because two of its routes
 * (`POST /logout`, `POST /logout-all`) take no body and must not be
 * answered 415; it applies the JSON requirement itself on every route that
 * reads a body. The router-level JSON requirement below still covers every
 * other `/api/v1/*` path, so an unknown path with a non-JSON body keeps
 * answering 415 before 404.
 */
export function createApiV1Router({ auth }: ApiV1Options = {}): Router {
  const router = Router()
  if (auth) router.use(AUTH_PREFIX, createAuthRouter(auth))
  router.use(requireJson())
  return router
}
