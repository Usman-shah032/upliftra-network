/**
 * Provider-independent outbound e-mail. Services build an `OutboundEmail`
 * from a template and hand it to an `EmailSender`; nothing above this
 * interface knows whether the message is recorded in memory (tests),
 * written to a local outbox file (development) or sent by a real provider
 * (a later, separately approved phase). Messages are plain text only.
 */
export type EmailKind = 'registration' | 'password_reset'

export interface OutboundEmail {
  readonly kind: EmailKind
  /** Canonical recipient address. */
  readonly to: string
  readonly subject: string
  readonly text: string
}

export interface EmailSender {
  /** Resolves once the provider accepted the message; rejects on failure. */
  send(message: OutboundEmail): Promise<void>
  /** Short label for the startup log (`fake`, `file`); never configuration values. */
  readonly provider: string
}
