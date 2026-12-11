/**
 * Injectable time source. Production uses the system clock; tests pass a
 * fixed or advancing clock so expiry, cooldown and rate-limit arithmetic is
 * deterministic. Only `now()` exists on purpose: nothing in the backend
 * schedules timers through this interface.
 */
export interface Clock {
  now(): Date
}

export const systemClock: Clock = {
  now: () => new Date(),
}

/** Test helper shape: a clock whose time can be moved forward explicitly. */
export interface ManualClock extends Clock {
  set(date: Date): void
  advance(ms: number): void
}

export function createManualClock(start: Date): ManualClock {
  let current = start.getTime()
  return {
    now: () => new Date(current),
    set: (date) => {
      current = date.getTime()
    },
    advance: (ms) => {
      current += ms
    },
  }
}
