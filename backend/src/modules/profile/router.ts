import { Router, type Request, type RequestHandler } from 'express'
import type { AuthModule } from '../../auth/module.js'
import { rateLimitByClient } from '../../auth/rateLimit.js'
import type { SessionLookup } from '../../auth/store.js'
import { trustedOrigin } from '../../auth/trustedOrigin.js'
import { authenticate, requireAuthenticated } from '../../middleware/authenticate.js'
import { requireJson } from '../../middleware/requireJson.js'
import { publicAchievement, publicEducation, publicExperience, publicProfileResponse, publicSkill } from '../../profile/contracts.js'
import { profileRecordNotFound } from '../../profile/errors.js'
import type { ProfileModule } from '../../profile/module.js'
import {
  achievementCreateSchema,
  achievementPatchSchema,
  educationCreateSchema,
  educationPatchSchema,
  experienceCreateSchema,
  experiencePatchSchema,
  parseProfileBody,
  profilePatchSchema,
  skillsReplaceSchema,
} from '../../profile/validation.js'

export const PROFILE_PREFIX = '/profile'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/** The `:id` path parameter; anything that is not a UUID is treated exactly like an unknown record. */
function recordId(req: Request): string {
  const id = req.params['id']
  if (typeof id !== 'string' || !UUID.test(id)) throw profileRecordNotFound()
  return id
}

/**
 * `/api/v1/profile/*`: the signed-in member's own profile and nothing else.
 *
 * Every response is `Cache-Control: no-store`. `GET /me` runs the reads
 * limiter, resolves the session cookie and demands a session. Every
 * state-changing route (`PATCH`, `POST`, `PUT` and the body-less `DELETE`)
 * runs, in order: trusted-origin check (CSRF), per-IP writes limiter,
 * session resolution, authentication requirement, then the JSON
 * requirement and body validation where a body exists, then the service.
 * The account acted on is always the session's; no route reads an account
 * identifier from the path, query or body.
 */
export function createProfileRouter(profile: ProfileModule, auth: AuthModule): Router {
  const router = Router()
  const origin = trustedOrigin({ appOrigin: auth.appOrigin })
  const reads = rateLimitByClient(profile.limiters.readsPerIp)
  const writes = rateLimitByClient(profile.limiters.writesPerIp)
  const session = authenticate(auth.sessions, auth.cookies)
  const signedIn = requireAuthenticated()
  const json = requireJson()
  const service = profile.service

  const noStore: RequestHandler = (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store')
    next()
  }
  router.use(noStore)

  const context = (req: Request) => {
    const current = req.res?.locals.auth as SessionLookup
    return { log: req.log, account: current.account }
  }

  router.get('/me', reads, session, signedIn, async (req, res) => {
    const view = await service.get(context(req))
    res.status(200).json(publicProfileResponse(view.displayName, view.aggregate, view.completion))
  })

  router.patch('/me', origin, writes, session, signedIn, json, async (req, res) => {
    const patch = parseProfileBody(profilePatchSchema, req.body)
    const view = await service.update({ ...context(req), patch })
    res.status(200).json(publicProfileResponse(view.displayName, view.aggregate, view.completion))
  })

  /* Education */
  router.post('/me/education', origin, writes, session, signedIn, json, async (req, res) => {
    const record = parseProfileBody(educationCreateSchema, req.body)
    res.status(201).json({ education: publicEducation(await service.addEducation({ ...context(req), record })) })
  })
  router.patch('/me/education/:id', origin, writes, session, signedIn, json, async (req, res) => {
    const id = recordId(req)
    const patch = parseProfileBody(educationPatchSchema, req.body)
    res.status(200).json({ education: publicEducation(await service.updateEducation({ ...context(req), id, patch })) })
  })
  router.delete('/me/education/:id', origin, writes, session, signedIn, async (req, res) => {
    await service.deleteEducation({ ...context(req), id: recordId(req) })
    res.status(204).end()
  })

  /* Experience */
  router.post('/me/experience', origin, writes, session, signedIn, json, async (req, res) => {
    const record = parseProfileBody(experienceCreateSchema, req.body)
    res.status(201).json({ experience: publicExperience(await service.addExperience({ ...context(req), record })) })
  })
  router.patch('/me/experience/:id', origin, writes, session, signedIn, json, async (req, res) => {
    const id = recordId(req)
    const patch = parseProfileBody(experiencePatchSchema, req.body)
    res.status(200).json({ experience: publicExperience(await service.updateExperience({ ...context(req), id, patch })) })
  })
  router.delete('/me/experience/:id', origin, writes, session, signedIn, async (req, res) => {
    await service.deleteExperience({ ...context(req), id: recordId(req) })
    res.status(204).end()
  })

  /* Skills: the whole list, replaced atomically */
  router.put('/me/skills', origin, writes, session, signedIn, json, async (req, res) => {
    const body = parseProfileBody(skillsReplaceSchema, req.body)
    const skills = await service.replaceSkills({ ...context(req), skills: body.skills })
    res.status(200).json({ skills: skills.map(publicSkill) })
  })

  /* Achievements */
  router.post('/me/achievements', origin, writes, session, signedIn, json, async (req, res) => {
    const record = parseProfileBody(achievementCreateSchema, req.body)
    res.status(201).json({ achievement: publicAchievement(await service.addAchievement({ ...context(req), record })) })
  })
  router.patch('/me/achievements/:id', origin, writes, session, signedIn, json, async (req, res) => {
    const id = recordId(req)
    const patch = parseProfileBody(achievementPatchSchema, req.body)
    res.status(200).json({ achievement: publicAchievement(await service.updateAchievement({ ...context(req), id, patch })) })
  })
  router.delete('/me/achievements/:id', origin, writes, session, signedIn, async (req, res) => {
    await service.deleteAchievement({ ...context(req), id: recordId(req) })
    res.status(204).end()
  })

  return router
}
