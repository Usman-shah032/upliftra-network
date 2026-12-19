import { createRateLimiter, type RateLimiter } from '../auth/rateLimit.js'
import { systemClock, type Clock } from '../lib/clock.js'
import type { Logger } from '../lib/logger.js'
import { describeDeliveryFailure } from './resend.js'
import type { EmailSender, OutboundEmail } from './types.js'

/**
 * Bounded background delivery of transactional e-mail.
 *
 * Why it exists: registration and password-recovery requests used to await
 * the provider round trip before answering. The answer body was identical
 * for every address, but only addresses that triggered a message paid for
 * the HTTPS call (up to two 10 s attempts), so the response time told an
 * observer whether an address was registered. Handing the message to this
 * dispatcher is synchronous and costs the same whether or not a message is
 * involved, which removes the provider round trip from the request path.
 *
 * What it is NOT: unbounded fire-and-forget. At most `maxConcurrent` sends
 * run at once and at most `maxPending` messages wait; a message that finds
 * the queue full is dropped and logged (the member can request a new link
 * after the cooldown, and the database token rules make that safe). On top
 * of that, a process-wide outbound budget (Phase 8B.1) caps how many
 * messages may be handed over per hour and per day, whatever the address
 * or the client: the per-address and per-client limiters bound one
 * sender, this bounds the whole process against address spraying, so an
 * attacker cannot exhaust the provider's quota or the sending domain's
 * reputation. A message over budget is dropped and logged with the same
 * `dropped` outcome; the response the member saw is unchanged. Every
 * failure is caught and logged through the safe serializer, so nothing here
 * can become an unhandled rejection. Shutdown is explicit: `drain()` stops
 * accepting messages, waits for the ones in flight within a budget, and
 * reports how many it had to abandon. The entry point calls it only once
 * the HTTP server has closed, so a request that completes during the HTTP
 * drain can still hand its message over.
 *
 * What it does not claim: full timing-enumeration resistance. The database
 * work before the hand-off still differs slightly between a known and an
 * unknown address (a token is generated and stored for a known one); that
 * residual difference is small and local, not a network round trip.
 */

export interface EmailDispatchLimits {
  readonly maxConcurrent: number
  readonly maxPending: number
}

export const EMAIL_DISPATCH_LIMITS: EmailDispatchLimits = {
  maxConcurrent: 2,
  maxPending: 64,
}

/** Process-wide outbound budget: messages accepted per sliding hour and per sliding day. */
export interface EmailOutboundBudget {
  readonly perHour: number
  readonly perDay: number
}

/**
 * Defaults for the beta: a handful of registrations and resets per hour
 * is normal; sixty an hour or three hundred a day is far beyond it and
 * well inside the provider's free quota. Configurable through
 * `EMAIL_BUDGET_PER_HOUR` and `EMAIL_BUDGET_PER_DAY` (`config.ts`).
 */
export const EMAIL_OUTBOUND_BUDGET: EmailOutboundBudget = {
  perHour: 60,
  perDay: 300,
}

export const HOUR_MS = 60 * 60 * 1000
export const DAY_MS = 24 * HOUR_MS

export interface DispatchContext {
  /** Log operation for the delivery lines (`auth.register.email`, ...). */
  readonly operation: string
  /** Request-bound logger: lines carry the request id and never any input. */
  readonly log: Logger
}

export type DispatchOutcome = 'queued' | 'dropped'

export type DropReason = 'draining' | 'queue_full' | 'budget_hour' | 'budget_day'

export interface DrainResult {
  readonly forced: boolean
  /** Messages still queued or in flight when the budget ran out. */
  readonly abandoned: number
}

export interface EmailDispatcher {
  /**
   * Hands a message to the background worker. Returns at once; never throws.
   * `dropped` means the queue was full or the dispatcher is draining; the
   * reason is logged.
   */
  enqueue(message: OutboundEmail, context: DispatchContext): DispatchOutcome
  /** Messages queued plus in flight. */
  readonly pending: number
  /**
   * Refuses new messages, waits for the pending ones to settle within
   * `budgetMs`, and reports what was abandoned; abandoned queued messages
   * are discarded from memory at that moment. Idempotent: later calls
   * return the first result.
   */
  drain(budgetMs: number): Promise<DrainResult>
  /** Resolves once nothing is pending (tests); does not refuse new messages. */
  idle(): Promise<void>
}

export interface CreateEmailDispatcherOptions {
  readonly sender: EmailSender
  readonly logger: Logger
  readonly limits?: EmailDispatchLimits
  /** Process-wide outbound budget; defaults to `EMAIL_OUTBOUND_BUDGET`. */
  readonly budget?: EmailOutboundBudget
  /** Time source for the budget windows; tests pass a manual clock. */
  readonly clock?: Clock
}

interface Job {
  readonly message: OutboundEmail
  readonly context: DispatchContext
}

const BUDGET_KEY = 'process'

export function createEmailDispatcher({
  sender,
  logger,
  limits = EMAIL_DISPATCH_LIMITS,
  budget = EMAIL_OUTBOUND_BUDGET,
  clock = systemClock,
}: CreateEmailDispatcherOptions): EmailDispatcher {
  if (!Number.isInteger(limits.maxConcurrent) || limits.maxConcurrent < 1) throw new RangeError('maxConcurrent must be a positive integer')
  if (!Number.isInteger(limits.maxPending) || limits.maxPending < 1) throw new RangeError('maxPending must be a positive integer')
  if (!Number.isInteger(budget.perHour) || budget.perHour < 1) throw new RangeError('perHour must be a positive integer')
  if (!Number.isInteger(budget.perDay) || budget.perDay < budget.perHour) throw new RangeError('perDay must be an integer of at least perHour')

  // One sliding window per bound, keyed by a single constant: the same
  // bounded counter the per-client limiters use, applied to the whole process.
  const hourly: RateLimiter = createRateLimiter({ rule: { limit: budget.perHour, windowMs: HOUR_MS }, clock, maxKeys: 1 })
  const daily: RateLimiter = createRateLimiter({ rule: { limit: budget.perDay, windowMs: DAY_MS }, clock, maxKeys: 1 })

  function overBudget(): { readonly reason: DropReason; readonly retryAfterSeconds: number } | undefined {
    const hour = hourly.hit(BUDGET_KEY)
    if (!hour.allowed) return { reason: 'budget_hour', retryAfterSeconds: hour.retryAfterSeconds }
    const day = daily.hit(BUDGET_KEY)
    if (!day.allowed) return { reason: 'budget_day', retryAfterSeconds: day.retryAfterSeconds }
    return undefined
  }

  const queue: Job[] = []
  let inFlight = 0
  let draining = false
  let drainPromise: Promise<DrainResult> | undefined
  const idleWaiters: Array<() => void> = []

  function pending(): number {
    return queue.length + inFlight
  }

  function settleIdle(): void {
    if (pending() > 0) return
    while (idleWaiters.length > 0) idleWaiters.shift()!()
  }

  async function run(job: Job): Promise<void> {
    // A sender that throws synchronously is caught here too: the call sits
    // inside the try, so the throw becomes a logged failure, never an
    // exception out of `pump`.
    try {
      await sender.send(job.message)
      job.context.log.info({ operation: job.context.operation, provider: sender.provider, outcome: 'sent' }, 'e-mail delivered')
    } catch (err) {
      job.context.log.warn(
        { err, operation: job.context.operation, provider: sender.provider, ...describeDeliveryFailure(err) },
        'e-mail delivery failed',
      )
    }
  }

  function pump(): void {
    while (inFlight < limits.maxConcurrent && queue.length > 0) {
      const job = queue.shift()!
      inFlight += 1
      // `run` never rejects (every failure is caught above); the `finally`
      // keeps the counters right even so.
      void run(job).finally(() => {
        inFlight -= 1
        pump()
        settleIdle()
      })
    }
  }

  return {
    enqueue(message, context) {
      if (draining) {
        context.log.warn({ operation: context.operation, outcome: 'dropped', reason: 'draining' }, 'e-mail not queued: shutting down')
        return 'dropped'
      }
      if (pending() >= limits.maxPending) {
        context.log.warn(
          { operation: context.operation, outcome: 'dropped', reason: 'queue_full', pending: pending() },
          'e-mail not queued: delivery queue is full',
        )
        return 'dropped'
      }
      // Checked last so a message refused by the queue does not spend budget.
      const exceeded = overBudget()
      if (exceeded) {
        context.log.warn(
          { operation: context.operation, outcome: 'dropped', reason: exceeded.reason, retryAfterSeconds: exceeded.retryAfterSeconds },
          'e-mail not queued: outbound budget exceeded',
        )
        return 'dropped'
      }
      queue.push({ message, context })
      pump()
      return 'queued'
    },
    get pending() {
      return pending()
    },
    idle() {
      if (pending() === 0) return Promise.resolve()
      return new Promise<void>((resolve) => idleWaiters.push(resolve))
    },
    drain(budgetMs) {
      if (drainPromise) return drainPromise
      draining = true
      drainPromise = new Promise<DrainResult>((resolve) => {
        const finish = (forced: boolean) => {
          clearTimeout(timer)
          const abandoned = pending()
          // Messages still waiting carry live links; they are discarded now
          // rather than kept in memory until the process ends. Sends already
          // in flight settle on their own (the provider client has its own
          // timeout) and are logged when they do.
          queue.length = 0
          logger.info({ operation: 'email.dispatcher', forced, abandoned }, forced ? 'e-mail delivery drain forced' : 'e-mail delivery drained')
          resolve({ forced, abandoned })
        }
        // Deliberately keeps the event loop alive: the drain must settle at
        // its budget even when a provider call never answers.
        const timer = setTimeout(() => finish(true), Math.max(0, budgetMs))
        if (pending() === 0) {
          finish(false)
          return
        }
        idleWaiters.push(() => finish(false))
      })
      return drainPromise
    },
  }
}
