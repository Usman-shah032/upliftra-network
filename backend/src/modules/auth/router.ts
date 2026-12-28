import { Router, type Request, type RequestHandler, type Response } from 'express'
import { publicAuthorization } from '../../auth/authorization.js'
import { clearSessionCookie, setSessionCookie } from '../../auth/cookies.js'
import type { AuthModule } from '../../auth/module.js'
import { enforceLimit, rateLimitByClient } from '../../auth/rateLimit.js'
import { clientIp, clientUserAgent } from '../../auth/request.js'
import type { AccountRecord, SessionRecord } from '../../auth/store.js'
import { trustedOrigin } from '../../auth/trustedOrigin.js'
import {
  forgotPasswordBodySchema,
  loginBodySchema,
  parseBody,
  registerCompleteBodySchema,
  registerStartBodySchema,
  resetPasswordBodySchema,
} from '../../auth/validation.js'
import { registrationCategoryClosed, registrationClosed } from '../../auth/errors.js'
import { publicLegalStatus } from '../../legal/contracts.js'
import { authenticate, requireAuthenticated } from '../../middleware/authenticate.js'
import { requireJson } from '../../middleware/requireJson.js'
import type { PublicPicture } from '../../profile/contracts.js'

export const AUTH_PREFIX = '/auth'

/** Public view of an account; never the hash, never legal timestamps or internal flags. */
export function publicAccount(account: AccountRecord, picture: PublicPicture | null = null) {
  return {
    id: account.id,
    email: account.email,
    displayName: account.displayName,
    category: account.category,
    status: account.status,
    createdAt: account.createdAt.toISOString(),
    picture,
  }
}

export interface AuthRouterOptions {
  /**
   * The account's current profile picture summary (`null` when none), read
   * for `POST /login` and `GET /me` so the browser can show the avatar
   * without a profile request. Absent when no profile module is mounted.
   */
  readonly pictures?: (accountId: string) => Promise<PublicPicture | null>
}

export function publicSession(session: SessionRecord) {
  return {
    remembered: session.remembered,
    createdAt: session.createdAt.toISOString(),
    expiresAt: session.expiresAt.toISOString(),
  }
}

export const ACCEPTED_RESPONSE = { accepted: true } as const

/**
 * `/api/v1/auth/*`.
 *
 * Every response is `Cache-Control: no-store`. State-changing routes run,
 * in order: trusted-origin check (CSRF), per-IP limiter (before the body
 * is parsed), JSON requirement, body validation, per-address limiter
 * where the key is an address, then the service. `GET /me`, `POST /logout`
 * and `POST /logout-all` use the separate reads budget and the session
 * cookie; the two logouts take no body. `GET /me` also returns the member's
 * own authorization (capabilities and role-request statuses), read fresh
 * from the role tables on every call. `POST /login` and `GET /me` both carry
 * the member's own legal compliance standing (`legal`), read fresh from the
 * acceptance history, so the client learns at once whether re-acceptance is
 * required; no route here demands compliance, because signing in, inspecting
 * the session, signing out and recovering the account must stay available to
 * a restricted member.
 */
export function createAuthRouter(auth: AuthModule, options: AuthRouterOptions = {}): Router {
  const router = Router()
  const pictureOf = options.pictures ?? (async () => null)
  const origin = trustedOrigin({ appOrigin: auth.appOrigin })
  const attempts = rateLimitByClient(auth.limiters.attemptsPerIp)
  const reads = rateLimitByClient(auth.limiters.readsPerIp)
  const session = authenticate(auth.sessions, auth.cookies)
  const json = requireJson()

  const noStore: RequestHandler = (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store')
    next()
  }
  router.use(noStore)

  // Public registration is closed until the owner opens it (`REGISTRATION_OPEN`):
  // refused before the limiter and the body, so a closed deployment neither
  // spends attempt budget nor parses anything for it.
  const registrationOpen: RequestHandler = (_req, _res, next) => {
    next(auth.registrationOpen ? undefined : registrationClosed())
  }

  const context = (req: Request) => ({ ip: clientIp(req), log: req.log })

  const startOrResend = async (req: Request, res: Response) => {
    const body = parseBody(registerStartBodySchema, req.body)
    enforceLimit(auth.limiters.deliveryPerEmail, body.email)
    await auth.registration.start({ ...context(req), email: body.email })
    res.status(202).json(ACCEPTED_RESPONSE)
  }
  router.post('/register/start', origin, registrationOpen, attempts, json, startOrResend)
  router.post('/register/resend', origin, registrationOpen, attempts, json, startOrResend)

  router.post('/register/complete', origin, registrationOpen, attempts, json, async (req, res) => {
    const body = parseBody(registerCompleteBodySchema, req.body)
    // A category outside the configured list (`REGISTRATION_CATEGORIES`) is
    // refused here, before the token is looked up or consumed, so the link
    // keeps its own lifetime and the person can complete with an open one.
    if (!auth.registrationCategories.includes(body.category)) throw registrationCategoryClosed()
    const account = await auth.registration.complete({
      ...context(req),
      token: body.token,
      password: body.password,
      displayName: body.displayName,
      category: body.category,
      legal: body.legal,
    })
    res.status(201).json({ account: publicAccount(account) })
  })

  router.post('/login', origin, attempts, json, async (req, res) => {
    const body = parseBody(loginBodySchema, req.body)
    enforceLimit(auth.limiters.loginPerEmail, body.email)
    const result = await auth.sessions.login({
      ...context(req),
      email: body.email,
      password: body.password,
      rememberMe: body.rememberMe,
      userAgent: clientUserAgent(req),
    })
    // Everything the answer needs is read before the cookie is written: a
    // lookup that fails here answers 500 without a Set-Cookie header, so the
    // browser never holds a session the client was told did not start.
    const picture = await pictureOf(result.account.id)
    const legal = publicLegalStatus(await auth.legal.status(result.account.id))
    setSessionCookie(res, result.token, { ...auth.cookies, remembered: result.remembered, maxAgeMs: result.absoluteMs })
    res.status(200).json({
      account: publicAccount(result.account, picture),
      session: publicSession(result.session),
      legal,
    })
  })

  router.post('/logout', origin, reads, session, requireAuthenticated(), async (req, res) => {
    await auth.sessions.logout({ ...context(req), current: res.locals.auth as NonNullable<typeof res.locals.auth> })
    clearSessionCookie(res, auth.cookies)
    res.status(204).end()
  })

  router.post('/logout-all', origin, reads, session, requireAuthenticated(), async (req, res) => {
    await auth.sessions.logoutAll({ ...context(req), current: res.locals.auth as NonNullable<typeof res.locals.auth> })
    clearSessionCookie(res, auth.cookies)
    res.status(204).end()
  })

  router.get('/me', reads, session, requireAuthenticated(), async (_req, res) => {
    const current = res.locals.auth as NonNullable<typeof res.locals.auth>
    const granted = await auth.authorization.current(current)
    res.status(200).json({
      account: publicAccount(current.account, await pictureOf(current.account.id)),
      session: publicSession(current.session),
      authorization: publicAuthorization(granted.capabilities, granted.records),
      legal: publicLegalStatus(await auth.legal.status(current.account.id)),
    })
  })

  router.post('/password/forgot', origin, attempts, json, async (req, res) => {
    const body = parseBody(forgotPasswordBodySchema, req.body)
    enforceLimit(auth.limiters.deliveryPerEmail, body.email)
    await auth.passwordReset.forgot({ ...context(req), email: body.email })
    res.status(202).json(ACCEPTED_RESPONSE)
  })

  router.post('/password/reset', origin, attempts, json, async (req, res) => {
    const body = parseBody(resetPasswordBodySchema, req.body)
    await auth.passwordReset.reset({ ...context(req), token: body.token, password: body.password })
    // Every session of the account was revoked; drop the caller's cookie too.
    clearSessionCookie(res, auth.cookies)
    res.status(204).end()
  })

  return router
}
