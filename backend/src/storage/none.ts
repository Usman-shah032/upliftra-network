import { StorageError, type ObjectStorage } from './types.js'

/**
 * The explicit "no provider" storage. Development and test may run without
 * any object storage; every picture route then answers 503 before any
 * mutation, and nothing is ever silently dropped. Production refuses to
 * start with this provider (`config.ts`).
 */
export function createNoneStorage(): ObjectStorage {
  const refuse = () => Promise.reject(new StorageError('unconfigured'))
  return {
    provider: 'none',
    configured: false,
    put: refuse,
    get: refuse,
    delete: refuse,
  }
}
