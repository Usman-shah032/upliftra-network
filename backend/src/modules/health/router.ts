import { Router } from 'express'

/**
 * Liveness probe. The contract below predates Phase 7B1 and must stay stable:
 * `GET /health` -> 200 `{ success: true, message: 'Upliftra Network API is running.' }`.
 *
 * It only proves the process is up and serving HTTP. It does not check a
 * database or any other dependency; a readiness endpoint will be added once
 * there is a dependency to check.
 */
export const HEALTH_PATH = '/health'

export const HEALTH_RESPONSE = {
  success: true,
  message: 'Upliftra Network API is running.',
} as const

export function createHealthRouter(): Router {
  const router = Router()
  router.get(HEALTH_PATH, (_req, res) => {
    res.status(200).json(HEALTH_RESPONSE)
  })
  return router
}
