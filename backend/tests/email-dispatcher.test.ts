import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createEmailDispatcher, EMAIL_DISPATCH_LIMITS } from '../src/email/dispatcher.js'
import type { EmailSender, OutboundEmail } from '../src/email/types.js'
import { captureLogs } from './helpers.js'

const message = (n: number): OutboundEmail => ({ kind: 'registration', to: `member${n}@example.test`, subject: 'dummy', text: `dummy ${n} #t=token-secret-${n}` })

/** A sender whose every send stays open until the test settles it. */
function controllableSender() {
  const open: Array<{ resolve: () => void; reject: (e: Error) => void }> = []
  const sender: EmailSender = {
    provider: 'controlled',
    send: () =>
      new Promise<void>((resolve, reject) => {
        open.push({ resolve, reject })
      }),
  }
  return { sender, open, settle: (i: number) => open[i]!.resolve(), fail: (i: number, e: Error) => open[i]!.reject(e) }
}

const tick = () => new Promise<void>((resolve) => setImmediate(resolve))

describe('e-mail dispatcher', () => {
  it('ships bounded production limits', () => {
    assert.deepEqual(EMAIL_DISPATCH_LIMITS, { maxConcurrent: 2, maxPending: 64 })
    assert.throws(() => createEmailDispatcher({ sender: controllableSender().sender, logger: captureLogs().logger, limits: { maxConcurrent: 0, maxPending: 1 } }), RangeError)
    assert.throws(() => createEmailDispatcher({ sender: controllableSender().sender, logger: captureLogs().logger, limits: { maxConcurrent: 1, maxPending: 0 } }), RangeError)
  })

  it('starts a send synchronously when a slot is free and returns without waiting for the provider', () => {
    const c = controllableSender()
    const logs = captureLogs()
    const d = createEmailDispatcher({ sender: c.sender, logger: logs.logger })
    const started = Date.now()
    assert.equal(d.enqueue(message(1), { operation: 'auth.register.email', log: logs.logger }), 'queued')
    assert.ok(Date.now() - started < 50)
    assert.equal(c.open.length, 1, 'the provider call began at once')
    assert.equal(d.pending, 1)
  })

  it('runs at most maxConcurrent sends and keeps at most maxPending messages', async () => {
    const c = controllableSender()
    const logs = captureLogs()
    const d = createEmailDispatcher({ sender: c.sender, logger: logs.logger, limits: { maxConcurrent: 2, maxPending: 3 } })
    const ctx = { operation: 'auth.register.email', log: logs.logger }
    assert.equal(d.enqueue(message(1), ctx), 'queued')
    assert.equal(d.enqueue(message(2), ctx), 'queued')
    assert.equal(d.enqueue(message(3), ctx), 'queued')
    assert.equal(c.open.length, 2, 'two in flight, one waiting')
    assert.equal(d.pending, 3)
    assert.equal(d.enqueue(message(4), ctx), 'dropped')
    assert.equal(d.pending, 3)
    const dropped = logs.lines().find((l) => l['outcome'] === 'dropped')
    assert.ok(dropped)
    assert.equal(dropped['reason'], 'queue_full')
    assert.equal(dropped['operation'], 'auth.register.email')
    assert.ok(!logs.raw().includes('member4@') && !logs.raw().includes('token-secret'), 'no recipient or link in logs')

    c.settle(0)
    await tick()
    assert.equal(c.open.length, 3, 'the waiting message started once a slot freed')
    assert.equal(d.pending, 2)
    c.settle(1)
    c.settle(2)
    await d.idle()
    assert.equal(d.pending, 0)
    assert.equal(logs.lines().filter((l) => l['msg'] === 'e-mail delivered').length, 3)
  })

  it('logs a provider failure through the safe serializer and never rejects', async () => {
    const c = controllableSender()
    const logs = captureLogs()
    const d = createEmailDispatcher({ sender: c.sender, logger: logs.logger })
    d.enqueue(message(1), { operation: 'auth.password.email', log: logs.logger })
    c.fail(0, new Error('provider exploded: api-key re_secret_value and member1@example.test'))
    await d.idle()
    const line = logs.lines().find((l) => l['msg'] === 'e-mail delivery failed')
    assert.ok(line)
    assert.equal(line['operation'], 'auth.password.email')
    assert.equal(line['provider'], 'controlled')
    const err = line['err'] as Record<string, unknown>
    assert.ok(!('message' in err) && !('stack' in err))
    assert.ok(!logs.raw().includes('re_secret_value') && !logs.raw().includes('member1@'))
    assert.equal(d.pending, 0)
  })

  it('treats a sender that throws synchronously exactly like a rejected send', async () => {
    const logs = captureLogs()
    const thrower: EmailSender = {
      provider: 'throws',
      send: () => {
        throw new Error('sync failure mentioning member1@example.test and token-secret-1')
      },
    }
    const d = createEmailDispatcher({ sender: thrower, logger: logs.logger })
    assert.equal(d.enqueue(message(1), { operation: 'auth.register.email', log: logs.logger }), 'queued')
    await d.idle()
    assert.equal(d.pending, 0)
    const line = logs.lines().find((l) => l['msg'] === 'e-mail delivery failed')
    assert.ok(line)
    assert.equal(line['provider'], 'throws')
    assert.ok(!logs.raw().includes('member1@') && !logs.raw().includes('token-secret'))
    assert.equal(d.enqueue(message(2), { operation: 'auth.register.email', log: logs.logger }), 'queued', 'the dispatcher keeps working afterwards')
    await d.idle()
    assert.equal(logs.lines().filter((l) => l['msg'] === 'e-mail delivery failed').length, 2)
  })

  it('discards abandoned queued messages on a forced drain and never sends them later', async () => {
    const c = controllableSender()
    const logs = captureLogs()
    const d = createEmailDispatcher({ sender: c.sender, logger: logs.logger, limits: { maxConcurrent: 1, maxPending: 4 } })
    const ctx = { operation: 'auth.password.email', log: logs.logger }
    d.enqueue(message(1), ctx)
    d.enqueue(message(2), ctx)
    d.enqueue(message(3), ctx)
    assert.equal(d.pending, 3)
    assert.deepEqual(await d.drain(40), { forced: true, abandoned: 3 })
    assert.equal(d.pending, 1, 'only the in-flight send remains; the two waiting messages were released')
    c.settle(0)
    await tick()
    assert.equal(d.pending, 0)
    assert.equal(c.open.length, 1, 'the released messages were never sent')
    assert.equal(logs.lines().filter((l) => l['msg'] === 'e-mail delivered').length, 1)
    assert.ok(!logs.raw().includes('token-secret') && !logs.raw().includes('@example.test'))
  })

  it('drains: refuses new messages, waits for in-flight ones within the budget and reports abandoned work', async () => {
    const c = controllableSender()
    const logs = captureLogs()
    const d = createEmailDispatcher({ sender: c.sender, logger: logs.logger, limits: { maxConcurrent: 1, maxPending: 4 } })
    const ctx = { operation: 'auth.register.email', log: logs.logger }
    d.enqueue(message(1), ctx)
    d.enqueue(message(2), ctx)
    const draining = d.drain(1_000)
    assert.equal(d.drain(5), draining, 'drain is idempotent')
    assert.equal(d.enqueue(message(3), ctx), 'dropped')
    assert.equal(logs.lines().find((l) => l['outcome'] === 'dropped')?.['reason'], 'draining')
    c.settle(0)
    await tick()
    c.settle(1)
    assert.deepEqual(await draining, { forced: false, abandoned: 0 })
    assert.ok(logs.lines().some((l) => l['msg'] === 'e-mail delivery drained' && l['abandoned'] === 0))

    const c2 = controllableSender()
    const d2 = createEmailDispatcher({ sender: c2.sender, logger: logs.logger, limits: { maxConcurrent: 1, maxPending: 4 } })
    d2.enqueue(message(1), ctx)
    d2.enqueue(message(2), ctx)
    const started = Date.now()
    assert.deepEqual(await d2.drain(60), { forced: true, abandoned: 2 })
    assert.ok(Date.now() - started < 500, 'the drain settles at its budget')
    assert.ok(logs.lines().some((l) => l['msg'] === 'e-mail delivery drain forced' && l['abandoned'] === 2))

    const d3 = createEmailDispatcher({ sender: c.sender, logger: logs.logger })
    assert.deepEqual(await d3.drain(10), { forced: false, abandoned: 0 }, 'an idle dispatcher drains immediately')
  })
})
