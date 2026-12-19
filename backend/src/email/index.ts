import type { Clock } from '../lib/clock.js'
import type { EmailConfig } from './config.js'
import { createFileOutboxEmailSender } from './fileOutbox.js'
import { createResendEmailSender, type HttpTransport } from './resend.js'
import type { EmailSender } from './types.js'

export type { EmailConfig } from './config.js'
export { parseEmailBudgetEnv, parseEmailEnv } from './config.js'
export { createEmailDispatcher, EMAIL_OUTBOUND_BUDGET, type EmailDispatcher, type EmailOutboundBudget } from './dispatcher.js'
export { describeDeliveryFailure, EmailDeliveryError } from './resend.js'
export type { EmailKind, EmailSender, OutboundEmail } from './types.js'

export interface EmailSenderOptions {
  /** HTTP transport for the Resend provider; tests inject a fake, production uses `fetch`. */
  readonly transport?: HttpTransport
}

/** Builds the configured provider; there is never a fallback from one provider to another. */
export function createEmailSender(config: EmailConfig, clock: Clock, options: EmailSenderOptions = {}): EmailSender {
  switch (config.provider) {
    case 'file':
      return createFileOutboxEmailSender({ directory: config.directory, from: config.from, clock })
    case 'resend':
      return createResendEmailSender({ apiKey: config.apiKey, from: config.from, ...(options.transport ? { transport: options.transport } : {}) })
  }
}
