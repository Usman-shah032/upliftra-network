import type { EmailSender, OutboundEmail } from './types.js'

export interface FakeEmailSender extends EmailSender {
  readonly sent: readonly OutboundEmail[]
  /** When set, the next `send` rejects with this error (then clears). */
  failNextWith(error: Error): void
  clear(): void
}

/**
 * Test double: records every message in memory and never touches the
 * network or the file system. Not selectable through configuration.
 */
export function createFakeEmailSender(): FakeEmailSender {
  const sent: OutboundEmail[] = []
  let pendingFailure: Error | undefined
  return {
    provider: 'fake',
    sent,
    failNextWith(error) {
      pendingFailure = error
    },
    clear() {
      sent.length = 0
    },
    async send(message) {
      if (pendingFailure) {
        const error = pendingFailure
        pendingFailure = undefined
        throw error
      }
      sent.push(message)
    },
  }
}
