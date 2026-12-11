import { REGISTRATION_INTENT_POLICY, TOKEN_LIFETIMES } from '../db/constants.js'
import { AUTH_LINK_PATHS, TOKEN_FRAGMENT_PARAMETER } from '../auth/policy.js'
import type { OutboundEmail } from './types.js'

/**
 * Plain-text templates. Links put the token in the URL fragment so that a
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

export function registrationEmail(to: string, link: string): OutboundEmail {
  return {
    kind: 'registration',
    to,
    subject: 'Finish creating your Upliftra Network account',
    text: [
      'Hello,',
      '',
      'Someone entered this e-mail address to create an Upliftra Network account.',
      'If that was you, open the link below to choose a password and finish:',
      '',
      link,
      '',
      `The link works for ${minutes(REGISTRATION_INTENT_POLICY.lifetimeMs)} minutes and only once. Requesting a new link replaces this one.`,
      '',
      'If you did not ask for an account, you can ignore this message; nothing has been created.',
      '',
      'Upliftra Network',
    ].join('\n'),
  }
}

export function passwordResetEmail(to: string, link: string): OutboundEmail {
  return {
    kind: 'password_reset',
    to,
    subject: 'Reset your Upliftra Network password',
    text: [
      'Hello,',
      '',
      'A password reset was requested for your Upliftra Network account.',
      'If that was you, open the link below to choose a new password:',
      '',
      link,
      '',
      `The link works for ${minutes(TOKEN_LIFETIMES.password_reset)} minutes and only once. Requesting a new link replaces this one.`,
      '',
      'If you did not request this, you can ignore this message; your password has not changed.',
      '',
      'Upliftra Network',
    ].join('\n'),
  }
}
