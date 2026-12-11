import { AppError } from '../lib/errors.js'

export interface WorkLimiter {
  /**
   * Runs `task` once a slot is free. Rejects immediately with
   * `AppError('SERVER_BUSY', 503)` when `maxConcurrent` tasks are running and
   * `maxQueued` more are already waiting.
   */
  run<T>(task: () => Promise<T>): Promise<T>
  readonly running: number
  readonly queued: number
}

export interface WorkLimiterOptions {
  readonly maxConcurrent: number
  readonly maxQueued: number
  readonly retryAfterSeconds: number
}

/**
 * Small FIFO admission controller for CPU- and memory-heavy work (password
 * hashing). It bounds both the parallelism and the backlog so a burst of
 * login or registration requests degrades into fast 503s rather than into
 * unbounded memory growth or a thread-pool pile-up.
 */
export function createWorkLimiter({ maxConcurrent, maxQueued, retryAfterSeconds }: WorkLimiterOptions): WorkLimiter {
  if (!Number.isInteger(maxConcurrent) || maxConcurrent < 1) throw new RangeError('maxConcurrent must be a positive integer')
  if (!Number.isInteger(maxQueued) || maxQueued < 0) throw new RangeError('maxQueued must be a non-negative integer')

  let running = 0
  const waiting: Array<() => void> = []

  function release(): void {
    running -= 1
    const next = waiting.shift()
    if (next) next()
  }

  function acquire(): Promise<void> {
    if (running < maxConcurrent) {
      running += 1
      return Promise.resolve()
    }
    if (waiting.length >= maxQueued) {
      return Promise.reject(
        new AppError('SERVER_BUSY', 503, 'The server is busy. Try again shortly.', {
          headers: { 'Retry-After': String(retryAfterSeconds) },
        }),
      )
    }
    return new Promise<void>((resolve) => {
      waiting.push(() => {
        running += 1
        resolve()
      })
    })
  }

  return {
    async run(task) {
      await acquire()
      try {
        return await task()
      } finally {
        release()
      }
    },
    get running() {
      return running
    },
    get queued() {
      return waiting.length
    },
  }
}
