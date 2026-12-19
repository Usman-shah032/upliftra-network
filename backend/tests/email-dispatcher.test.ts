import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createEmailDispatcher, DAY_MS, EMAIL_DISPATCH_LIMITS, EMAIL_OUTBOUND_BUDGET, HOUR_MS } from '../src/email/dispatcher.js'
import { EnvValidationError } from '../src/config/env.js'
import { EMAIL_BUDGET_ENV_VARIABLES, EMAIL_BUDGET_MAX, parseEmailBudgetEnv } from '../src/email/config.js'
import type { EmailSender, OutboundEmail } from '../src/email/types.js'
import { createManualClock } from '../src/lib/clock.js'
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

describe('e-mail dispatcher: process-wide outbound budget', () => {
  const ctx = (logs: ReturnType<typeof captureLogs>) => ({ operation: 'auth.register.email', log: logs.logger })

  it('ships beta defaults and refuses nonsensical budgets', () => {
    assert.deepEqual(EMAIL_OUTBOUND_BUDGET, { perHour: 60, perDay: 300 })
    assert.equal(HOUR_MS, 3_600_000)
    assert.equal(DAY_MS, 86_400_000)
    const logs = captureLogs()
    assert.throws(() => createEmailDispatcher({ sender: controllableSender().sender, logger: logs.logger, budget: { perHour: 0, perDay: 10 } }), RangeError)
    assert.throws(() => createEmailDispatcher({ sender: controllableSender().sender, logger: logs.logger, budget: { perHour: 10, perDay: 9 } }), RangeError)
    assert.throws(() => createEmailDispatcher({ sender: controllableSender().sender, logger: logs.logger, budget: { perHour: 1.5, perDay: 9 } }), RangeError)
  })

  it('drops messages over the hourly budget whatever their address, and admits again once the window slides', async () => {
    const c = controllableSender()
    const logs = captureLogs()
    const clock = createManualClock(new Date('2026-12-19T10:00:00.000Z'))
    const d = createEmailDispatcher({ sender: c.sender, logger: logs.logger, limits: { maxConcurrent: 100, maxPending: 100 }, budget: { perHour: 3, perDay: 5 }, clock })
    assert.equal(d.enqueue(message(1), ctx(logs)), 'queued')
    assert.equal(d.enqueue(message(2), ctx(logs)), 'queued')
    assert.equal(d.enqueue(message(3), ctx(logs)), 'queued')
    assert.equal(d.enqueue(message(4), ctx(logs)), 'dropped', 'a fourth distinct address in the same hour')
    const dropped = logs.lines().filter((l) => l['outcome'] === 'dropped')
    assert.equal(dropped.length, 1)
    assert.equal(dropped[0]!['reason'], 'budget_hour')
    assert.equal(typeof dropped[0]!['retryAfterSeconds'], 'number')
    assert.ok(!logs.raw().includes('member4@') && !logs.raw().includes('token-secret'), 'no recipient or link in logs')
    assert.equal(d.pending, 3, 'the dropped message never entered the queue')

    clock.advance(HOUR_MS)
    assert.equal(d.enqueue(message(5), ctx(logs)), 'queued', 'the hour window slid')
    assert.equal(d.enqueue(message(6), ctx(logs)), 'queued')
    assert.equal(d.enqueue(message(7), ctx(logs)), 'dropped', 'five in the day: the daily budget now binds')
    assert.equal(logs.lines().filter((l) => l['reason'] === 'budget_day').length, 1)
    clock.advance(DAY_MS)
    assert.equal(d.enqueue(message(8), ctx(logs)), 'queued', 'the day window slid')
    for (let i = 0; i < c.open.length; i += 1) c.settle(i)
    await d.idle()
  })

  it('checks the budget after the queue bound, so a queue-full refusal spends no budget', () => {
    const c = controllableSender()
    const logs = captureLogs()
    const d = createEmailDispatcher({ sender: c.sender, logger: logs.logger, limits: { maxConcurrent: 1, maxPending: 1 }, budget: { perHour: 2, perDay: 2 } })
    assert.equal(d.enqueue(message(1), ctx(logs)), 'queued')
    assert.equal(d.enqueue(message(2), ctx(logs)), 'dropped')
    assert.equal(logs.lines().at(-1)!['reason'], 'queue_full')
    c.settle(0)
    return d
      .idle()
      .then(() => {
        assert.equal(d.enqueue(message(3), ctx(logs)), 'queued', 'one budget unit was left because the refused message spent none')
        c.settle(1)
        return d.idle()
      })
      .then(() => {
        assert.equal(d.enqueue(message(4), ctx(logs)), 'dropped', 'the queue is empty, so only the budget can refuse')
        assert.equal(logs.lines().at(-1)!['reason'], 'budget_hour')
      })
  })
})

describe('parseEmailBudgetEnv', () => {
  const failure = (source: Record<string, string | undefined>) => {
    try {
      parseEmailBudgetEnv(source)
    } catch (error) {
      if (error instanceof EnvValidationError) return error.issues.map((i) => i.variable).sort()
      throw error
    }
    assert.fail('expected EnvValidationError')
  }

  it('defaults to the shipped budget and accepts explicit integers', () => {
    assert.deepEqual(EMAIL_BUDGET_ENV_VARIABLES, ['EMAIL_BUDGET_PER_HOUR', 'EMAIL_BUDGET_PER_DAY'])
    assert.deepEqual(parseEmailBudgetEnv({}), EMAIL_OUTBOUND_BUDGET)
    assert.deepEqual(parseEmailBudgetEnv({ EMAIL_BUDGET_PER_HOUR: ' 10 ', EMAIL_BUDGET_PER_DAY: '10' }), { perHour: 10, perDay: 10 })
    assert.deepEqual(parseEmailBudgetEnv({ EMAIL_BUDGET_PER_HOUR: '5' }), { perHour: 5, perDay: 300 })
    assert.deepEqual(parseEmailBudgetEnv({ EMAIL_BUDGET_PER_DAY: String(EMAIL_BUDGET_MAX) }), { perHour: 60, perDay: EMAIL_BUDGET_MAX })
  })

  it('rejects non-integers, zero, values above the ceiling and a day budget below the hour budget', () => {
    assert.deepEqual(failure({ EMAIL_BUDGET_PER_HOUR: '0' }), ['EMAIL_BUDGET_PER_HOUR'])
    assert.deepEqual(failure({ EMAIL_BUDGET_PER_HOUR: '1.5' }), ['EMAIL_BUDGET_PER_HOUR'])
    assert.deepEqual(failure({ EMAIL_BUDGET_PER_DAY: 'many' }), ['EMAIL_BUDGET_PER_DAY'])
    assert.deepEqual(failure({ EMAIL_BUDGET_PER_DAY: String(EMAIL_BUDGET_MAX + 1) }), ['EMAIL_BUDGET_PER_DAY'])
    assert.deepEqual(failure({ EMAIL_BUDGET_PER_HOUR: '100', EMAIL_BUDGET_PER_DAY: '99' }), ['EMAIL_BUDGET_PER_DAY'])
    assert.deepEqual(failure({ EMAIL_BUDGET_PER_HOUR: '-1', EMAIL_BUDGET_PER_DAY: 'x' }), ['EMAIL_BUDGET_PER_DAY', 'EMAIL_BUDGET_PER_HOUR'])
  })
})
