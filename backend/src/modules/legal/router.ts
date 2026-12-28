import { Router, type RequestHandler } from 'express'
import type { AuthModule } from '../../auth/module.js'
import { rateLimitByClient } from '../../auth/rateLimit.js'
import { trustedOrigin } from '../../auth/trustedOrigin.js'
import { parseBody } from '../../auth/validation.js'
import { publicLegalRequirements, publicLegalStatus } from '../../legal/contracts.js'
import { LEGAL_FIELD_RULES, legalAcceptBodySchema } from '../../legal/validation.js'
import { authenticate, requireAuthenticated } from '../../middleware/authenticate.js'
import { requireJson } from '../../middleware/requireJson.js'

export const LEGAL_PREFIX = '/legal'

/**
 * `/api/v1/legal/*` (Phase 8A.2 step B).
 *
 * Every response is `Cache-Control: no-store`. `GET /requirements` is
 * public (the registration page needs it before an account exists) and
 * runs the reads limiter. `GET /status` runs the reads limiter, resolves
 * the session and demands it. `POST /accept` runs, in order: trusted-origin
 * check (CSRF), the legal writes limiter, session resolution, the
 * authentication requirement, the JSON requirement and strict validation,
 * then the service. None of these routes demands legal compliance: they
 * are exactly what a restricted member must still reach. The account acted
 * on is always the session's; no route reads an account identifier or a
 * timestamp from the request.
 */
export function createLegalRouter(auth: AuthModule): Router {
  const router = Router()
  const origin = trustedOrigin({ appOrigin: auth.appOrigin })
  const reads = rateLimitByClient(auth.limiters.readsPerIp)
  const writes = rateLimitByClient(auth.limiters.legalWritesPerIp)
  const session = authenticate(auth.sessions, auth.cookies)
  const signedIn = requireAuthenticated()
  const json = requireJson()

  const noStore: RequestHandler = (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store')
    next()
  }
  router.use(noStore)

  router.get('/requirements', reads, (_req, res) => {
    res.status(200).json(publicLegalRequirements(auth.legal.requirements, auth.registrationOpen, auth.registrationCategories))
  })

  router.get('/status', reads, session, signedIn, async (_req, res) => {
    const current = res.locals.auth as NonNullable<typeof res.locals.auth>
    res.status(200).json({ legal: publicLegalStatus(await auth.legal.status(current.account.id)) })
  })

  router.post('/accept', origin, writes, session, signedIn, json, async (req, res) => {
    const current = res.locals.auth as NonNullable<typeof res.locals.auth>
    const body = parseBody(legalAcceptBodySchema, req.body, LEGAL_FIELD_RULES)
    const status = await auth.legal.accept({ account: current.account, declarations: body, log: req.log })
    res.status(200).json({ legal: publicLegalStatus(status) })
  })

  return router
}
