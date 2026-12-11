import type { Clock } from '../lib/clock.js'
import type { EmailConfig } from './config.js'
import { createFileOutboxEmailSender } from './fileOutbox.js'
import type { EmailSender } from './types.js'

export type { EmailConfig } from './config.js'
export { parseEmailEnv } from './config.js'
export type { EmailKind, EmailSender, OutboundEmail } from './types.js'

/** Builds the configured provider. Only the file outbox exists in this build. */
export function createEmailSender(config: EmailConfig, clock: Clock): EmailSender {
  switch (config.provider) {
    case 'file':
      return createFileOutboxEmailSender({ directory: config.directory, from: config.from, clock })
  }
}
