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
import { EMAIL_COLORS, EMAIL_TAGLINE, escapeHtml, renderEmailHtml } from '../src/email/html.js'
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
      // The random token inside the link is excluded: the check is about the copy.
      assert.doesNotMatch(message.text.replace(/#t=[A-Za-z0-9_-]+/g, '#t='), /IP|user agent|browser|requested by/i)
      assert.ok(!message.subject.includes('\n'))
      assert.ok(message.text.includes(EMAIL_TAGLINE))
    }
  })

  it('render a self-contained branded HTML alternative with the link as button and fallback, escaped', () => {
    const link = `${TEST_ORIGIN}${AUTH_LINK_PATHS.registrationComplete}?a=1&b="2"<x>#t=${token}`
    const registration = registrationEmail('member@example.test', link)
    const html = registration.html
    assert.ok(html !== undefined)
    assert.ok(html.startsWith('<!DOCTYPE html>'))
    const escaped = escapeHtml(link)
    assert.ok(escaped.includes('&amp;b=&quot;2&quot;&lt;x&gt;#t='))
    assert.ok(!html.includes('"2"<x>'), 'raw characters never reach the markup')
    const hrefs = [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1])
    assert.deepEqual(hrefs, [escaped, escaped], 'button and fallback link only')
    assert.ok(html.includes(`>${escaped}</a>`), 'the fallback shows the full link')
    assert.match(html, /60 minutes and only once/)
    assert.ok(html.includes(EMAIL_TAGLINE))
    assert.ok(html.includes(EMAIL_COLORS.navy900) && html.includes(EMAIL_COLORS.brand600))
    for (const forbidden of [/<img/i, /<script/i, /<link/i, /@import/i, /url\(/i, /src=/i, /\.(png|gif|jpg|svg)/i, /\?utm_/]) {
      assert.doesNotMatch(html, forbidden)
    }
    assert.equal((html.match(/https?:\/\//g) ?? []).length, 3, 'no URL other than the button href, the fallback href and the fallback text')
    assert.doesNotMatch(html, /requested by|user agent/i)

    const reset = passwordResetEmail('member@example.test', links.passwordReset(token))
    assert.match(reset.html!, /30 minutes and only once/)
    assert.ok(reset.html!.includes('Choose a new password'))
    assert.equal(escapeHtml(`<a href='x'>&</a>`), '&lt;a href=&#39;x&#39;&gt;&amp;&lt;/a&gt;')
    const custom = renderEmailHtml({ title: 'T<', intro: ['I&'], action: { label: 'L>', link: 'https://x.test/#t="' }, expiry: 'E', notice: 'N' })
    assert.ok(custom.includes('T&lt;') && custom.includes('I&amp;') && custom.includes('L&gt;') && custom.includes('#t=&quot;'))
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

  it('requires an absolute directory and is selected only by its own configuration', () => {
    assert.throws(() => createFileOutboxEmailSender({ directory: 'relative', from: 'f@example.test', clock: createManualClock(TEST_EPOCH) }), RangeError)
    const sender = createEmailSender({ provider: 'file', from: 'f@example.test', directory: join(root, 'cfg') }, createManualClock(TEST_EPOCH))
    assert.equal(sender.provider, 'file')
  })
})
