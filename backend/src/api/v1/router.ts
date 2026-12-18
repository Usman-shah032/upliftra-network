import { Router } from 'express'
import type { AuthModule } from '../../auth/module.js'
import { requireJson } from '../../middleware/requireJson.js'
import { AUTH_PREFIX, createAuthRouter } from '../../modules/auth/router.js'
import { LEGAL_PREFIX, createLegalRouter } from '../../modules/legal/router.js'
import { PROFILE_PREFIX, createProfileRouter } from '../../modules/profile/router.js'
import { publicPicture } from '../../profile/contracts.js'
import type { ProfileModule } from '../../profile/module.js'

export const API_V1_PREFIX = '/api/v1'

export interface ApiV1Options {
  /** When absent (tests of the shell, or a process without the auth wiring) no `/auth` routes exist. */
  readonly auth?: AuthModule
  /** Needs `auth` for sessions; when either is absent no `/profile` routes exist. */
  readonly profile?: ProfileModule
}

/**
 * Mount point for versioned endpoints.
 *
 * The authentication, legal and profile routers are attached first because
 * some of their routes (`POST /logout`, `POST /logout-all`, every profile
 * `DELETE`, the legal `GET`s) take no body and must not be answered 415; each applies the
 * JSON requirement itself on every route that reads a body. The
 * router-level JSON requirement below still covers every other
 * `/api/v1/*` path, so an unknown path with a non-JSON body keeps
 * answering 415 before 404.
 */
export function createApiV1Router({ auth, profile }: ApiV1Options = {}): Router {
  const router = Router()
  if (auth) {
    router.use(AUTH_PREFIX, createAuthRouter(auth, profile ? { pictures: async (accountId) => publicPicture(await profile.pictures.current(accountId)) } : {}))
    router.use(LEGAL_PREFIX, createLegalRouter(auth))
  }
  if (auth && profile) router.use(PROFILE_PREFIX, createProfileRouter(profile, auth))
  router.use(requireJson())
  return router
}
