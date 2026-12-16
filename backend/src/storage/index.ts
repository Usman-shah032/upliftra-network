import type { StorageConfig } from './config.js'
import { createNoneStorage } from './none.js'
import { createSupabaseStorage, type StorageHttpTransport } from './supabase.js'
import type { ObjectStorage } from './types.js'

export type { StorageConfig, SupabaseStorageConfig, NoStorageConfig } from './config.js'
export { parseStorageEnv, STORAGE_ENV_VARIABLES } from './config.js'
export { createNoneStorage } from './none.js'
export { createSupabaseStorage, isCanonicalObjectKey, OBJECT_KEY_PATTERN } from './supabase.js'
export type { StorageHttpRequest, StorageHttpTransport } from './supabase.js'
export { describeStorageFailure, isStorageError, StorageError } from './types.js'
export type { ObjectStorage, StorageFailureReason, StorageProviderName } from './types.js'

export interface ObjectStorageOptions {
  /** HTTP transport for the Supabase provider; tests inject a fake, production uses `fetch`. */
  readonly transport?: StorageHttpTransport
}

/** Builds the configured provider; there is never a fallback from one provider to another. */
export function createObjectStorage(config: StorageConfig, options: ObjectStorageOptions = {}): ObjectStorage {
  switch (config.provider) {
    case 'none':
      return createNoneStorage()
    case 'supabase':
      return createSupabaseStorage({ url: config.url, key: config.key, bucket: config.bucket, ...(options.transport ? { transport: options.transport } : {}) })
  }
}
