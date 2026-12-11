import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, it } from 'node:test'
import { AUTH_LINK_PATHS } from '../src/auth/policy.js'
import { generateToken } from '../src/auth/tokens.js'
import { createFakeEmailSender } from '../src/email/fake.js'
import { createFileOutboxEmailSender, renderMessage } from '../src/email/fileOutbox.js'
import { createEmailSender } from '../src/email/index.js'
import { createLinkBuilder, passwordResetEmail, registrationEmail } from '../src/email/templates.js'
import { createManualClock } from '../src/lib/clock.js'
import { TEST_EPOCH, TEST_ORIGIN } from './helpers.js'

describe('templates and links', () => {
  const links = createLinkBuilder(TEST_ORIGIN)
  const token = generateToken().raw

  it('put the token in the URL fragment on the application origin', () => {
    assert.equal(links.registrationComplete(token), `${TEST_ORIGIN}${AUTH_LINK_PATHS.registrationComplete}#t=${token}`)
    assert.equal(links.passwordReset(token), `${TEST_ORIGIN}${AUTH_LINK_PATHS.passwordReset}#t=${token}`)
    assert.ok(!links.registrationComplete(token).includes('?'))
  })

  it('render plain text with the link, the lifetime and no requester data', () => {
    const registration = registrationEmail('member@example.test', links.registrationComplete(token))
    assert.equal(registration.kind, 'registration')
    assert.equal(registration.to, 'member@example.test')
    assert.ok(registration.text.includes(links.registrationComplete(token)))
    assert.match(registration.text, /60 minutes/)
    const reset = passwordResetEmail('member@example.test', links.passwordReset(token))
    assert.equal(reset.kind, 'password_reset')
    assert.match(reset.text, /30 minutes/)
    for (const message of [registration, reset]) {
      assert.doesNotMatch(message.text, /IP|user agent|browser|requested by/i)
      assert.ok(!message.subject.includes('\n'))
    }
  })
})

describe('fake sender', () => {
  it('records messages and can fail once on demand', async () => {
    const sender = createFakeEmailSender()
    const message = registrationEmail('a@example.test', 'http://link.test/#t=x')
    await sender.send(message)
    assert.deepEqual(sender.sent, [message])
    sender.failNextWith(new Error('provider down'))
    await assert.rejects(sender.send(message), /provider down/)
    await sender.send(message)
    assert.equal(sender.sent.length, 2)
    sender.clear()
    assert.equal(sender.sent.length, 0)
    assert.equal(sender.provider, 'fake')
  })
})

describe('file outbox', () => {
  const root = mkdtempSync(join(tmpdir(), 'upliftra-outbox-'))
  after(() => rmSync(root, { recursive: true, force: true }))

  it('writes one complete file per message into a directory it creates, with safe names', async () => {
    const directory = join(root, 'nested', 'outbox')
    const clock = createManualClock(TEST_EPOCH)
    const sender = createFileOutboxEmailSender({ directory, from: 'no-reply@example.test', clock, random: (n) => Buffer.alloc(n, 0xcd) })
    const message = passwordResetEmail('member@example.test', `${TEST_ORIGIN}/reset-password#t=${generateToken().raw}`)
    await sender.send(message)
    const files = readdirSync(directory)
    assert.deepEqual(files, ['20261210T100000Z-password_reset-cdcdcdcdcdcd.txt'])
    assert.ok(statSync(join(directory, files[0]!)).isFile())
    const content = readFileSync(join(directory, files[0]!), 'utf8')
    assert.equal(content, renderMessage(message, 'no-reply@example.test', TEST_EPOCH))
    assert.match(content, /^From: no-reply@example\.test\nTo: member@example\.test\nSubject: Reset your Upliftra Network password\nDate: /)
    assert.ok(content.includes(message.text))
  })

  it('refuses to overwrite an existing file of the same name', async () => {
    const directory = join(root, 'dup')
    const clock = createManualClock(TEST_EPOCH)
    const sender = createFileOutboxEmailSender({ directory, from: 'no-reply@example.test', clock, random: (n) => Buffer.alloc(n, 1) })
    const message = registrationEmail('a@example.test', 'http://x.test/#t=y')
    await sender.send(message)
    await assert.rejects(sender.send(message), (error: NodeJS.ErrnoException) => error.code === 'EEXIST')
    assert.equal(readdirSync(directory).length, 1)
  })

  it('strips line breaks from header values', () => {
    const rendered = renderMessage({ kind: 'registration', to: 'a@example.test\r\nBcc: x', subject: 'Hi\nthere', text: 'body' }, 'f@example.test', TEST_EPOCH)
    assert.match(rendered, /^From: f@example\.test\nTo: a@example\.test Bcc: x\nSubject: Hi there\n/)
  })

  it('requires an absolute directory and is the only configurable provider', () => {
    assert.throws(() => createFileOutboxEmailSender({ directory: 'relative', from: 'f@example.test', clock: createManualClock(TEST_EPOCH) }), RangeError)
    const sender = createEmailSender({ provider: 'file', from: 'f@example.test', directory: join(root, 'cfg') }, createManualClock(TEST_EPOCH))
    assert.equal(sender.provider, 'file')
  })
})
