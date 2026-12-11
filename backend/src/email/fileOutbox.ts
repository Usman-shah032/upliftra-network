import { randomBytes } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import type { Clock } from '../lib/clock.js'
import type { EmailSender, OutboundEmail } from './types.js'

export interface FileOutboxOptions {
  /** Absolute, owner-controlled directory; created with mode 0700 if missing. */
  readonly directory: string
  readonly from: string
  readonly clock: Clock
  readonly random?: (size: number) => Buffer
}

/**
 * Development-only provider: each message becomes one text file in the
 * outbox directory so the owner can open it and follow the link. It is
 * never selected by default (see `config.ts`), its directory is excluded
 * from Git and must lie outside anything the API or the frontend serves,
 * and nothing about a message (address, subject, link, token) is logged.
 *
 * File handling: names are built from the timestamp, the message kind and
 * random bytes only (never from user data); the file is created
 * exclusively (`wx`) and written in one call, so an existing file is never
 * overwritten or appended to. The owner-only modes (0700 directory, 0600
 * files) apply on POSIX systems; on Windows Node ignores them and the
 * directory's ACL is the only access control, so the owner must keep the
 * outbox directory private there.
 */
export function createFileOutboxEmailSender({ directory, from, clock, random = randomBytes }: FileOutboxOptions): EmailSender {
  if (!isAbsolute(directory)) throw new RangeError('outbox directory must be an absolute path')
  let ready: Promise<void> | undefined

  function ensureDirectory(): Promise<void> {
    if (!ready) {
      ready = mkdir(directory, { recursive: true, mode: 0o700 }).then(() => undefined)
      ready.catch(() => {
        ready = undefined
      })
    }
    return ready
  }

  return {
    provider: 'file',
    async send(message) {
      await ensureDirectory()
      const now = clock.now()
      const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')
      const name = `${stamp}-${message.kind}-${random(6).toString('hex')}`
      await writeFile(join(directory, `${name}.txt`), renderMessage(message, from, now), { flag: 'wx', mode: 0o600, encoding: 'utf8' })
    },
  }
}

/** Header block followed by the plain-text body; headers are sanitised against line injection. */
export function renderMessage(message: OutboundEmail, from: string, date: Date): string {
  const line = (value: string) => value.replace(/[\r\n]+/g, ' ')
  return [
    `From: ${line(from)}`,
    `To: ${line(message.to)}`,
    `Subject: ${line(message.subject)}`,
    `Date: ${date.toUTCString()}`,
    'Content-Type: text/plain; charset=utf-8',
    '',
    message.text,
    '',
  ].join('\n')
}
