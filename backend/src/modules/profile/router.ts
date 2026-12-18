import { Router, type Request, type RequestHandler } from 'express'
import type { AuthModule } from '../../auth/module.js'
import { rateLimitByClient } from '../../auth/rateLimit.js'
import type { SessionLookup } from '../../auth/store.js'
import { PROFILE_PICTURE_LIMITS } from '../../db/constants.js'
import { trustedOrigin } from '../../auth/trustedOrigin.js'
import { authenticate, requireAuthenticated } from '../../middleware/authenticate.js'
import { requireLegalCompliance } from '../../middleware/legalCompliance.js'
import { requireJson } from '../../middleware/requireJson.js'
import { publicAchievement, publicEducation, publicExperience, publicPicture, publicProfileResponse, publicSkill } from '../../profile/contracts.js'
import { pictureMediaTypeUnsupported, profilePictureInvalid, profilePictureNotFound, profileRecordNotFound, storageUnavailable } from '../../profile/errors.js'
import { ACCEPTED_PICTURE_TYPES, PICTURE_REJECTION_MESSAGES } from '../../profile/pictureImage.js'
import { isPictureVersion } from '../../profile/pictureService.js'
import { discardUploadBody, receiveUploadBody, type UploadBody } from '../../profile/uploadBody.js'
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
 * limiter, resolves the session cookie, demands a session and demands legal
 * compliance. Every state-changing route (`PATCH`, `POST`, `PUT` and the
 * body-less `DELETE`) runs, in order: trusted-origin check (CSRF), per-IP
 * writes limiter, session resolution, authentication requirement, legal
 * compliance requirement (`403 LEGAL_ACCEPTANCE_REQUIRED` until every current
 * legal document is explicitly accepted; Phase 8A.2 step B), then the JSON
 * requirement and body validation where a body exists, then the service.
 * The account acted on is always the session's; no route reads an account
 * identifier from the path, query or body.
 *
 * Picture routes (`/me/picture`): `GET ?v=<version>` streams the stored
 * JPEG with `Cache-Control: private, no-store` and never answers 304, so
 * every image byte passes session, ownership and version verification;
 * `PUT` takes the raw image body (JPEG, PNG or WebP, 5 MiB, no content
 * encoding) and runs origin, the writes and picture-writes limiters,
 * session, storage availability and the cheap header checks before the
 * body is touched; the body is then received under its own admission
 * limiter (bounded concurrent buffers, bounded queue) and an absolute
 * deadline, and only a complete body takes a decoding slot, so a slow or
 * stalled sender holds neither a decode slot nor a buffer for longer than
 * the deadline; `DELETE` removes it under the same limiters as `PUT`. The
 * response never carries an object key, a URL or a credential.
 */
export function createProfileRouter(profile: ProfileModule, auth: AuthModule): Router {
  const router = Router()
  const origin = trustedOrigin({ appOrigin: auth.appOrigin })
  const reads = rateLimitByClient(profile.limiters.readsPerIp)
  const writes = rateLimitByClient(profile.limiters.writesPerIp)
  const session = authenticate(auth.sessions, auth.cookies)
  const signedIn = requireAuthenticated()
  const compliant = requireLegalCompliance(auth.legal)
  const json = requireJson()
  const pictureWrites = rateLimitByClient(profile.limiters.picturesPerIp)
  const service = profile.service
  const pictures = profile.pictures

  const noStore: RequestHandler = (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store')
    next()
  }
  router.use(noStore)

  const context = (req: Request) => {
    const current = req.res?.locals.auth as SessionLookup
    return { log: req.log, account: current.account }
  }

  router.get('/me', reads, session, signedIn, compliant, async (req, res) => {
    const view = await service.get(context(req))
    res.status(200).json(publicProfileResponse(view.displayName, view.aggregate, view.completion, view.picture))
  })

  router.patch('/me', origin, writes, session, signedIn, compliant, json, async (req, res) => {
    const patch = parseProfileBody(profilePatchSchema, req.body)
    const view = await service.update({ ...context(req), patch })
    res.status(200).json(publicProfileResponse(view.displayName, view.aggregate, view.completion, view.picture))
  })

  /* Picture */
  const requireStorage: RequestHandler = (_req, _res, next) => {
    next(profile.storage.configured ? undefined : storageUnavailable())
  }
  /** Cheap refusals before a decoding slot is taken: a content encoding, or a type outside the allowlist. */
  const pictureHeaders: RequestHandler = (req, _res, next) => {
    const encoding = req.headers['content-encoding']
    if (encoding !== undefined && encoding.trim().toLowerCase() !== 'identity') {
      next(pictureMediaTypeUnsupported())
      return
    }
    const declared = req.is([...ACCEPTED_PICTURE_TYPES])
    if (declared === false) {
      next(pictureMediaTypeUnsupported())
      return
    }
    if (declared === null) {
      next(profilePictureInvalid(PICTURE_REJECTION_MESSAGES.malformed))
      return
    }
    next()
  }
  const uploadLimits = { maxBytes: PROFILE_PICTURE_LIMITS.maxUploadBytes, deadlineMs: profile.uploadDeadlineMs } as const

  router.get('/me/picture', reads, session, signedIn, compliant, async (req, res) => {
    const version = req.query['v']
    if (!isPictureVersion(version)) throw profilePictureNotFound()
    const { bytes } = await pictures.get({ ...context(req), version })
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

  router.put('/me/picture', origin, writes, pictureWrites, session, signedIn, compliant, requireStorage, pictureHeaders, async (req, res) => {
    const declared = req.is([...ACCEPTED_PICTURE_TYPES]) as string
    // Receiving the body and decoding it are admitted separately: the body is buffered under
    // `uploads` (bounded concurrent buffers, absolute deadline), and only a complete body asks
    // for a decoding slot, so a slow sender can hold neither for longer than the deadline.
    let upload: UploadBody | undefined
    let bytes: Buffer
    try {
      bytes = await profile.uploads.run(() => (upload = receiveUploadBody(req, uploadLimits)).body)
    } catch (error) {
      // The slot is already released. The answer waits until the rest of the body has been
      // discarded or the deadline has passed, so a client still sending receives it instead
      // of a connection reset; a body that never ends is cut off a grace after the deadline.
      await (upload?.drained ?? discardUploadBody(req, uploadLimits))
      throw error
    }
    const prepared = await profile.processing.run(() => pictures.prepare(bytes, declared))
    const record = await pictures.save({ ...context(req), picture: prepared })
    res.status(200).json({ picture: publicPicture(record) })
  })

  router.delete('/me/picture', origin, writes, pictureWrites, session, signedIn, compliant, async (req, res) => {
    await pictures.remove(context(req))
    res.status(204).end()
  })

  /* Education */
  router.post('/me/education', origin, writes, session, signedIn, compliant, json, async (req, res) => {
    const record = parseProfileBody(educationCreateSchema, req.body)
    res.status(201).json({ education: publicEducation(await service.addEducation({ ...context(req), record })) })
  })
  router.patch('/me/education/:id', origin, writes, session, signedIn, compliant, json, async (req, res) => {
    const id = recordId(req)
    const patch = parseProfileBody(educationPatchSchema, req.body)
    res.status(200).json({ education: publicEducation(await service.updateEducation({ ...context(req), id, patch })) })
  })
  router.delete('/me/education/:id', origin, writes, session, signedIn, compliant, async (req, res) => {
    await service.deleteEducation({ ...context(req), id: recordId(req) })
    res.status(204).end()
  })

  /* Experience */
  router.post('/me/experience', origin, writes, session, signedIn, compliant, json, async (req, res) => {
    const record = parseProfileBody(experienceCreateSchema, req.body)
    res.status(201).json({ experience: publicExperience(await service.addExperience({ ...context(req), record })) })
  })
  router.patch('/me/experience/:id', origin, writes, session, signedIn, compliant, json, async (req, res) => {
    const id = recordId(req)
    const patch = parseProfileBody(experiencePatchSchema, req.body)
    res.status(200).json({ experience: publicExperience(await service.updateExperience({ ...context(req), id, patch })) })
  })
  router.delete('/me/experience/:id', origin, writes, session, signedIn, compliant, async (req, res) => {
    await service.deleteExperience({ ...context(req), id: recordId(req) })
    res.status(204).end()
  })

  /* Skills: the whole list, replaced atomically */
  router.put('/me/skills', origin, writes, session, signedIn, compliant, json, async (req, res) => {
    const body = parseProfileBody(skillsReplaceSchema, req.body)
    const skills = await service.replaceSkills({ ...context(req), skills: body.skills })
    res.status(200).json({ skills: skills.map(publicSkill) })
  })

  /* Achievements */
  router.post('/me/achievements', origin, writes, session, signedIn, compliant, json, async (req, res) => {
    const record = parseProfileBody(achievementCreateSchema, req.body)
    res.status(201).json({ achievement: publicAchievement(await service.addAchievement({ ...context(req), record })) })
  })
  router.patch('/me/achievements/:id', origin, writes, session, signedIn, compliant, json, async (req, res) => {
    const id = recordId(req)
    const patch = parseProfileBody(achievementPatchSchema, req.body)
    res.status(200).json({ achievement: publicAchievement(await service.updateAchievement({ ...context(req), id, patch })) })
  })
  router.delete('/me/achievements/:id', origin, writes, session, signedIn, compliant, async (req, res) => {
    await service.deleteAchievement({ ...context(req), id: recordId(req) })
    res.status(204).end()
  })

  return router
}
