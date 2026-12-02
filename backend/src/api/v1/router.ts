import { Router } from 'express'
import { requireJson } from '../../middleware/requireJson.js'

export const API_V1_PREFIX = '/api/v1'

/**
 * Mount point for versioned endpoints. Feature routers (auth, profiles, ...)
 * will be attached here in later phases. There are no endpoints yet, so every
 * `/api/v1/*` path currently resolves to the standard JSON 404.
 *
 * The JSON requirement is applied once at this level so each future endpoint
 * inherits the 415 behaviour for non-JSON bodies.
 */
export function createApiV1Router(): Router {
  const router = Router()
  router.use(requireJson())
  return router
}
