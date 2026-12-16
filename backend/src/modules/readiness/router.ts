import { Router } from 'express'
import { AppError } from '../../lib/errors.js'

export const READINESS_PATH = '/ready'

export const READY_RESPONSE = {
  status: 'ready',
  checks: { database: 'ok' },
} as const

export interface ReadinessDependency {
  ping(): Promise<void>
}

/**
 * Readiness probe: `GET /ready`.
 *
 * - 200 `{ "status": "ready", "checks": { "database": "ok" } }` when one
 *   bounded, read-only catalogue query through the managed pool succeeds
 *   and every required application table is present in schema `upliftra`
 *   with the privilege the runtime role needs (`src/db/pool.ts`,
 *   `READINESS_REQUIRED_TABLES`).
 * - 503 `{ "error": { "code": "NOT_READY", "message": "The service is not
 *   ready.", "requestId": "..." } }` when the check fails, a required table
 *   is missing or not accessible, the check times out, the server is
 *   shutting down, or no database was attached.
 *
 * Both carry `Cache-Control: no-store`. The underlying failure is logged
 * through the safe serializer (category and allowlisted code only) and never
 * reaches the response. Liveness (`/health`) is unaffected by this route.
 */
export function createReadinessRouter(database: ReadinessDependency | undefined): Router {
  const router = Router()
  router.get(READINESS_PATH, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    if (!database) {
      req.log.warn({ operation: 'readiness' }, 'readiness requested without a database dependency')
      throw new AppError('NOT_READY', 503, 'The service is not ready.')
    }
    try {
      await database.ping()
    } catch (cause) {
      // The root cause (a pg error with a SQLSTATE, or the probe's own
      // timeout/closing error) carries the useful category; the serializer
      // reduces it to allowlisted fields either way.
      req.log.warn({ err: rootCause(cause), operation: 'readiness' }, 'readiness check failed')
      throw new AppError('NOT_READY', 503, 'The service is not ready.', { cause })
    }
    res.status(200).json(READY_RESPONSE)
  })
  return router
}

const MAX_CAUSE_WALK = 5

function rootCause(value: unknown): unknown {
  let current = value
  for (let depth = 0; depth < MAX_CAUSE_WALK; depth += 1) {
    const next = current instanceof Error ? (current as { cause?: unknown }).cause : undefined
    if (next === undefined || next === null) break
    current = next
  }
  return current
}
