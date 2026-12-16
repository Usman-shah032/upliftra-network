import { isCanonicalObjectKey } from '../../src/storage/supabase.js'
import { StorageError, type ObjectStorage } from '../../src/storage/types.js'

/**
 * In-memory `ObjectStorage` for service and router tests. It behaves like
 * the Supabase client at the interface: canonical keys only, `put` never
 * overwrites, `delete` of a missing object reports `missing`. Hooks let a
 * test fail the next operation with a chosen `StorageError`, or make the
 * next `put` store the object and still report an ambiguous outcome (a
 * timeout after the provider accepted the bytes).
 */
export class MemoryObjectStorage implements ObjectStorage {
  readonly provider = 'memory' as const
  readonly configured = true
  readonly objects = new Map<string, { readonly bytes: Buffer; readonly contentType: string }>()
  /** Every operation attempted, in order. */
  readonly calls: Array<{ readonly op: 'put' | 'get' | 'delete'; readonly key: string }> = []
  /** Test hook: the next operation of that kind throws this error before doing anything. */
  readonly failNext: { put?: StorageError; get?: StorageError; delete?: StorageError } = {}
  /** Test hook: the next `put` stores the object and then throws this error (outcome unknown to the caller). */
  putAcceptedThenFail: StorageError | undefined

  private take(op: 'put' | 'get' | 'delete', key: string): void {
    this.calls.push({ op, key })
    if (!isCanonicalObjectKey(key)) throw new StorageError('invalid_key')
    const error = this.failNext[op]
    if (error) {
      delete this.failNext[op]
      throw error
    }
  }

  async put(key: string, bytes: Uint8Array, contentType: string): Promise<void> {
    this.take('put', key)
    if (this.objects.has(key)) throw new StorageError('conflict', { status: 409 })
    this.objects.set(key, { bytes: Buffer.from(bytes), contentType })
    if (this.putAcceptedThenFail) {
      const error = this.putAcceptedThenFail
      this.putAcceptedThenFail = undefined
      throw error
    }
  }

  async get(key: string): Promise<Buffer | undefined> {
    this.take('get', key)
    const stored = this.objects.get(key)
    return stored ? Buffer.from(stored.bytes) : undefined
  }

  async delete(key: string): Promise<'deleted' | 'missing'> {
    this.take('delete', key)
    return this.objects.delete(key) ? 'deleted' : 'missing'
  }

  keys(): string[] {
    return [...this.objects.keys()].sort()
  }
}
