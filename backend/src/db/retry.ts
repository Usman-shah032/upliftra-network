import { classifyDatabaseError, type DatabaseErrorClassification } from '../lib/errors.js'

/**
 * Transaction helpers shared by every Drizzle store.
 *
 * Drizzle wraps every driver failure in a `DrizzleQueryError` whose `cause`
 * is the pg error carrying the SQLSTATE and constraint name. The classifier
 * only recognises the pg error itself, so the (bounded) cause chain is
 * walked until something classifies.
 */
export function classifyThrown(error: unknown): DatabaseErrorClassification | undefined {
  let current: unknown = error
  for (let depth = 0; depth < 5 && current !== undefined && current !== null; depth += 1) {
    const classified = classifyDatabaseError(current)
    if (classified) return classified
    current = typeof current === 'object' ? (current as { cause?: unknown }).cause : undefined
  }
  return undefined
}

/** One retry for 40001 / 40P01, which PostgreSQL asks the client to repeat; anything else propagates. */
export async function withRetry<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    if (classifyThrown(error)?.retryable) return await run()
    throw error
  }
}
