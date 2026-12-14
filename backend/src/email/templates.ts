import { REGISTRATION_INTENT_POLICY, TOKEN_LIFETIMES } from '../db/constants.js'
import { AUTH_LINK_PATHS, TOKEN_FRAGMENT_PARAMETER } from '../auth/policy.js'
import { EMAIL_TAGLINE, renderEmailHtml } from './html.js'
import type { OutboundEmail } from './types.js'

/**
 * Message templates: a plain-text body and a branded HTML alternative built
 * from the same sentences. Links put the token in the URL fragment so that a
 * GET by the recipient, a mail scanner or a link preview carries no token
 * to any server. Templates never mention who requested the message, an IP
 * address or a user agent, so a message to a stranger's address reveals
 * nothing about the requester.
 */

export interface LinkBuilder {
  registrationComplete(token: string): string
  passwordReset(token: string): string
}

export function createLinkBuilder(appOrigin: string): LinkBuilder {
  const fragment = (token: string) => `#${TOKEN_FRAGMENT_PARAMETER}=${token}`
  return {
    registrationComplete: (token) => `${appOrigin}${AUTH_LINK_PATHS.registrationComplete}${fragment(token)}`,
    passwordReset: (token) => `${appOrigin}${AUTH_LINK_PATHS.passwordReset}${fragment(token)}`,
  }
}

const minutes = (ms: number) => Math.round(ms / 60_000)

interface MessageCopy {
  readonly subject: string
  readonly title: string
  readonly intro: readonly [string, string]
  readonly buttonLabel: string
  readonly expiry: string
  readonly notice: string
}

function render(kind: OutboundEmail['kind'], to: string, link: string, copy: MessageCopy): OutboundEmail {
  return {
    kind,
    to,
    subject: copy.subject,
    text: ['Hello,', '', copy.intro[0], copy.intro[1], '', link, '', copy.expiry, '', copy.notice, '', 'Upliftra Network', EMAIL_TAGLINE].join('\n'),
    html: renderEmailHtml({
      title: copy.title,
      intro: ['Hello,', ...copy.intro],
      action: { label: copy.buttonLabel, link },
      expiry: copy.expiry,
      notice: copy.notice,
    }),
  }
}

export function registrationEmail(to: string, link: string): OutboundEmail {
  return render('registration', to, link, {
    subject: 'Finish creating your Upliftra Network account',
    title: 'Finish creating your account',
    intro: [
      'Someone entered this e-mail address to create an Upliftra Network account.',
      'If that was you, open the link below to choose a password and finish:',
    ],
    buttonLabel: 'Finish creating my account',
    expiry: `The link works for ${minutes(REGISTRATION_INTENT_POLICY.lifetimeMs)} minutes and only once. Requesting a new link replaces this one.`,
    notice: 'If you did not ask for an account, you can ignore this message; nothing has been created.',
  })
}

export function passwordResetEmail(to: string, link: string): OutboundEmail {
  return render('password_reset', to, link, {
    subject: 'Reset your Upliftra Network password',
    title: 'Reset your password',
    intro: [
      'A password reset was requested for your Upliftra Network account.',
      'If that was you, open the link below to choose a new password:',
    ],
    buttonLabel: 'Choose a new password',
    expiry: `The link works for ${minutes(TOKEN_LIFETIMES.password_reset)} minutes and only once. Requesting a new link replaces this one.`,
    notice: 'If you did not request this, you can ignore this message; your password has not changed.',
  })
}
