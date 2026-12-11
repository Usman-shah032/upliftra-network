import type { RequestHandler } from 'express'
import { AppError } from '../lib/errors.js'

export interface TrustedOriginOptions {
  /** The exact application origin (`scheme://host[:port]`, lower-case, no path). */
  readonly appOrigin: string
}

export const ORIGIN_NOT_TRUSTED_CODE = 'ORIGIN_NOT_TRUSTED'

/**
 * Cross-site request forgery defence for state-changing authentication
 * endpoints, applied in addition to the `SameSite=Lax` cookie and the
 * JSON-only body rule. Policy, as documented in the README:
 *
 * - `Origin` present: it must equal the application origin exactly
 *   (string comparison; browsers send it lower-case and without a path).
 *   `null`, a different scheme, host or port, a duplicated header
 *   (joined with a comma by Node) or any malformed value is refused.
 * - `Origin` absent: `Referer` is used as the fallback. It must parse as a
 *   URL whose `origin` equals the application origin. A `Referer` that is
 *   missing, unparsable or opaque (`null` origin) is refused.
 * - Neither header: refused. Browsers attach `Origin` to every `POST` made
 *   with `fetch`, `XMLHttpRequest` or an HTML form, so a legitimate browser
 *   request always carries at least one. Non-browser clients (tests,
 *   scripts) must send `Origin` explicitly.
 *
 * The check never reads a body, so it works for body-less requests such as
 * `POST /logout`. Refusals are 403 with a fixed code and message.
 */
export function trustedOrigin({ appOrigin }: TrustedOriginOptions): RequestHandler {
  return (req, _res, next) => {
    const origin = req.headers.origin
    const referer = req.headers.referer
    if (originIsTrusted(origin, referer, appOrigin)) {
      next()
      return
    }
    next(new AppError(ORIGIN_NOT_TRUSTED_CODE, 403, 'This request must come from the application.'))
  }
}

export function originIsTrusted(origin: unknown, referer: unknown, appOrigin: string): boolean {
  if (origin !== undefined) {
    return typeof origin === 'string' && origin === appOrigin
  }
  if (typeof referer !== 'string' || referer.length === 0 || referer.length > 2_048) return false
  let url: URL
  try {
    url = new URL(referer)
  } catch {
    return false
  }
  return url.origin === appOrigin
}
