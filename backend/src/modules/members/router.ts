import { Router, type RequestHandler } from 'express'
import type { AuthModule } from '../../auth/module.js'
import { rateLimitByClient } from '../../auth/rateLimit.js'
import { PROFILE_PICTURE_LIMITS } from '../../db/constants.js'
import { memberProfileResponse, mentorDirectoryResponse } from '../../members/contracts.js'
import type { MembersModule } from '../../members/module.js'
import { authenticate, requireAuthenticated } from '../../middleware/authenticate.js'
import { requireLegalCompliance } from '../../middleware/legalCompliance.js'

export const MEMBERS_PREFIX = '/members'

/**
 * `/api/v1/members/*`: what signed-in members may see of each other
 * (Phase 9A, member discovery). Every route is a read: it runs the reads
 * limiter, resolves the session cookie, demands a session and demands
 * legal compliance, then the service applies the visibility policy. There
 * is no state-changing route here, so no origin check is needed; nothing
 * is cacheable (`Cache-Control: no-store`, and the picture is `private,
 * no-store` and never a 304, exactly like the member's own picture route).
 *
 * The account addressed by `:accountId` is the one being viewed; the
 * viewer is the session's account and plays no part in the answer beyond
 * being signed in and compliant.
 */
export function createMembersRouter(members: MembersModule, auth: AuthModule): Router {
  const router = Router()
  const reads = rateLimitByClient(members.limiters.readsPerIp)
  const session = authenticate(auth.sessions, auth.cookies)
  const signedIn = requireAuthenticated()
  const compliant = requireLegalCompliance(auth.legal)
  const service = members.service

  const noStore: RequestHandler = (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store')
    next()
  }
  router.use(noStore)

  router.get('/mentors', reads, session, signedIn, compliant, async (req, res) => {
    const page = await service.listMentors({ cursor: req.query['cursor'], limit: req.query['limit'], log: req.log })
    res.status(200).json(mentorDirectoryResponse(page))
  })

  router.get('/:accountId/profile', reads, session, signedIn, compliant, async (req, res) => {
    const view = await service.getMember({ accountId: req.params['accountId'], log: req.log })
    res.status(200).json(memberProfileResponse(view))
  })

  router.get('/:accountId/picture', reads, session, signedIn, compliant, async (req, res) => {
    const { bytes } = await service.getPicture({ accountId: req.params['accountId'], version: req.query['v'], log: req.log })
    res.status(200)
    res.setHeader('Content-Type', PROFILE_PICTURE_LIMITS.storedContentType)
    res.setHeader('Content-Length', String(bytes.byteLength))
    res.setHeader('Cache-Control', 'private, no-store')
    res.setHeader('Content-Disposition', 'inline; filename="profile.jpg"')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.vary('Cookie')
    // `end`, not `send`: no ETag is computed and no conditional header can ever turn this into a 304.
    res.end(bytes)
  })

  return router
}
