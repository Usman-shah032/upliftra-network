import { Router } from 'express'
import type { AuthModule } from '../../auth/module.js'
import { requireJson } from '../../middleware/requireJson.js'
import { AUTH_PREFIX, createAuthRouter } from '../../modules/auth/router.js'
import { LEGAL_PREFIX, createLegalRouter } from '../../modules/legal/router.js'
import { MEMBERS_PREFIX, createMembersRouter } from '../../modules/members/router.js'
import type { MembersModule } from '../../members/module.js'
import { PROFILE_PREFIX, createProfileRouter } from '../../modules/profile/router.js'
import { publicPicture } from '../../profile/contracts.js'
import type { ProfileModule } from '../../profile/module.js'

export const API_V1_PREFIX = '/api/v1'

export interface ApiV1Options {
  /** When absent (tests of the shell, or a process without the auth wiring) no `/auth` routes exist. */
  readonly auth?: AuthModule
  /** Needs `auth` for sessions; when either is absent no `/profile` routes exist. */
  readonly profile?: ProfileModule
  /** Needs `auth` and `profile`; when any is absent no `/members` routes exist. */
  readonly members?: MembersModule
}

/**
 * Mount point for versioned endpoints.
 *
 * The authentication, legal, profile and members routers are attached first
 * because some of their routes (`POST /logout`, `POST /logout-all`, every
 * profile `DELETE`, the legal and members `GET`s) take no body and must not be answered 415; each applies the
 * JSON requirement itself on every route that reads a body. The
 * router-level JSON requirement below still covers every other
 * `/api/v1/*` path, so an unknown path with a non-JSON body keeps
 * answering 415 before 404.
 */
export function createApiV1Router({ auth, profile, members }: ApiV1Options = {}): Router {
  const router = Router()
  if (auth) {
    router.use(AUTH_PREFIX, createAuthRouter(auth, profile ? { pictures: async (accountId) => publicPicture(await profile.pictures.current(accountId)) } : {}))
    router.use(LEGAL_PREFIX, createLegalRouter(auth))
  }
  if (auth && profile) router.use(PROFILE_PREFIX, createProfileRouter(profile, auth))
  if (auth && profile && members) router.use(MEMBERS_PREFIX, createMembersRouter(members, auth))
  router.use(requireJson())
  return router
}
