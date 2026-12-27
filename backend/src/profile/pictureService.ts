import { randomBytes } from 'node:crypto'
import { accountInactive } from '../auth/errors.js'
import type { AccountRecord } from '../auth/store.js'
import { PROFILE_PICTURE_LIMITS, PROFILE_PICTURE_VERSION_PATTERN } from '../db/constants.js'
import type { Logger } from '../lib/logger.js'
import { describeStorageFailure, isStorageError, type ObjectStorage } from '../storage/index.js'
import { profilePictureInvalid, profilePictureNotFound, storageUnavailable } from './errors.js'
import { PICTURE_REJECTION_MESSAGES, PictureRejectedError, processProfilePicture, type PictureProcessor, type ProcessedPicture } from './pictureImage.js'
import { StoreCommitUncertainError, type ProfileStore } from './store.js'
import type { ProfilePictureRecord } from './types.js'

/**
 * Use cases of the profile picture. Object storage is always touched
 * outside the database transaction, and the two are reconciled by one
 * rule: a request deletes only the object key that its own committed
 * transaction dereferenced (the previous key on a replacement, the row's
 * key on a removal), or an object it created itself that no committed row
 * can reference. On an uncertain commit the row is re-read and, when the
 * reference cannot be established, the object is preserved for the
 * owner-operated reconciliation and the failure is reported. Object keys
 * may appear in log lines (they are needed for reconciliation); bytes,
 * credentials and provider responses never do.
 *
 * Failure handling, upload (`save`): a refused or failed `put` means no
 * object (nothing to clean); a `put` whose outcome is unknown (timeout,
 * unreadable success answer) is followed by a best-effort delete of the new
 * key, which no committed row can reference yet; a definite transaction
 * failure or an inactive account deletes the new object; an uncertain
 * commit re-reads the row (see above); after a committed replacement the
 * previous object is deleted best-effort and a failure is logged
 * (`profile.picture.cleanup_failed`). Removal: with the provider
 * unconfigured the request is refused with 503 before any mutation; after
 * a committed deletion the object is deleted best-effort; an uncertain
 * commit re-reads the row and acts only when the row is gone. Retrieval:
 * a row whose object is missing from storage answers 404 and logs
 * `profile.picture.missing_object`.
 */

export interface PictureServiceDependencies {
  readonly store: ProfileStore
  readonly storage: ObjectStorage
  /** The image pipeline; tests may inject a fake. */
  readonly process?: PictureProcessor
  /** Version generator; tests may inject a deterministic one. */
  readonly newVersion?: () => string
}

interface RequestContext {
  readonly log: Logger
  readonly account: AccountRecord
}

export interface PictureService {
  /** The stored bytes for the account's current picture when `version` names it; 404 otherwise. */
  get(input: RequestContext & { readonly version: string }): Promise<{ readonly bytes: Buffer; readonly record: ProfilePictureRecord }>
  /**
   * The same read for an account that is not the session's: the caller has
   * established that the account may be read (member discovery, Phase 9A).
   * Same answers as `get`.
   */
  getOf(input: { readonly accountId: string; readonly version: string; readonly log: Logger }): Promise<{ readonly bytes: Buffer; readonly record: ProfilePictureRecord }>
  /** Decodes and re-encodes an upload (CPU-bound; run under the admission limiter). Throws 400 on refusal. */
  prepare(bytes: Uint8Array, declaredType: string): Promise<ProcessedPicture>
  /** Stores a prepared picture as the account's new picture, replacing and cleaning up the previous one. */
  save(input: RequestContext & { readonly picture: ProcessedPicture }): Promise<ProfilePictureRecord>
  /** Removes the account's picture; 404 when it has none. */
  remove(input: RequestContext): Promise<void>
  /** The account's current picture row for the account summary, or `undefined`; never throws on a missing row. */
  current(accountId: string): Promise<ProfilePictureRecord | undefined>
}

export function newPictureVersion(): string {
  return randomBytes(16).toString('hex')
}

export function pictureObjectKey(accountId: string, version: string): string {
  return `${accountId}/${version}.jpg`
}

export function isPictureVersion(value: unknown): value is string {
  return typeof value === 'string' && PROFILE_PICTURE_VERSION_PATTERN.test(value)
}

export function createPictureService(deps: PictureServiceDependencies): PictureService {
  const process = deps.process ?? ((bytes, type) => processProfilePicture(bytes, type))
  const newVersion = deps.newVersion ?? newPictureVersion
  const storage = deps.storage

  /**
   * Deletes an object the caller has established as unreferenced; a failure
   * is logged, never thrown. Log lines carry the operation and the result
   * only: an object key embeds the account id and the picture version, and
   * neither belongs in the log (the reconciliation procedure works from the
   * bucket listing and the table, not from the log).
   */
  async function cleanup(log: Logger, objectKey: string, operation: string): Promise<void> {
    try {
      const result = await storage.delete(objectKey)
      log.info({ operation, result }, 'profile picture object cleanup')
    } catch (error) {
      log.warn({ operation: 'profile.picture.cleanup_failed', cleanup: operation, err: error, ...describeStorageFailure(error) }, 'profile picture object cleanup failed; left for reconciliation')
    }
  }

  /** The stored bytes of one account's current picture when `version` names it; 404 otherwise, 503 when storage cannot answer. */
  async function read(accountId: string, version: string, log: Logger): Promise<{ readonly bytes: Buffer; readonly record: ProfilePictureRecord }> {
    const record = await deps.store.loadPicture(accountId)
    if (!record || record.version !== version) throw profilePictureNotFound()
    if (!storage.configured) throw storageUnavailable()
    let bytes: Buffer | undefined
    try {
      bytes = await storage.get(record.objectKey)
    } catch (error) {
      log.warn({ operation: 'profile.picture.get', err: error, ...describeStorageFailure(error) }, 'profile picture retrieval failed')
      throw storageUnavailable(error)
    }
    if (bytes === undefined) {
      log.warn({ operation: 'profile.picture.missing_object' }, 'profile picture row references an object that is missing from storage')
      throw profilePictureNotFound()
    }
    return { bytes, record }
  }

  return {
    async current(accountId) {
      return deps.store.loadPicture(accountId)
    },

    async get({ account, version, log }) {
      return read(account.id, version, log)
    },

    async getOf({ accountId, version, log }) {
      return read(accountId, version, log)
    },

    async prepare(bytes, declaredType) {
      if (bytes.byteLength === 0 || bytes.byteLength > PROFILE_PICTURE_LIMITS.maxUploadBytes) throw profilePictureInvalid(PICTURE_REJECTION_MESSAGES.malformed)
      try {
        return await process(bytes, declaredType)
      } catch (error) {
        if (error instanceof PictureRejectedError) throw profilePictureInvalid(PICTURE_REJECTION_MESSAGES[error.reason])
        throw error
      }
    },

    async save({ account, picture, log }) {
      if (!storage.configured) throw storageUnavailable()
      const version = newVersion()
      const objectKey = pictureObjectKey(account.id, version)

      try {
        await storage.put(objectKey, picture.bytes, picture.contentType)
      } catch (error) {
        log.warn({ operation: 'profile.picture.put', err: error, ...describeStorageFailure(error) }, 'profile picture upload to storage failed')
        if (isStorageError(error) && error.accepted === 'unknown') {
          // The object may exist; no committed row can reference it, so removing it is safe.
          await cleanup(log, objectKey, 'profile.picture.put.cleanup')
        }
        throw storageUnavailable(error)
      }

      let outcome
      try {
        outcome = await deps.store.replacePicture({
          accountId: account.id,
          picture: { version, objectKey, contentType: picture.contentType, byteSize: picture.bytes.byteLength, width: picture.width, height: picture.height },
        })
      } catch (error) {
        if (error instanceof StoreCommitUncertainError) {
          // One re-read settles it. The row read here is the committed one, so it is returned as is:
          // a second read could only disagree if another replacement raced in between, and that
          // must not turn a commit that did go through into a reported failure.
          const committed = await verifyReference(log, account.id, objectKey)
          if (committed.reference === 'referenced') {
            // The previous key is unknown here (the outcome was lost), so the previous object
            // stays for reconciliation.
            log.warn({ operation: 'profile.picture.replace', outcome: 'committed_after_uncertain' }, 'profile picture replacement committed despite an uncertain commit; previous object left for reconciliation')
            return committed.record
          }
          log.error({ operation: 'profile.picture.orphan_preserved', reference: committed.reference, err: error }, 'profile picture object preserved for reconciliation after an uncertain commit')
          throw error
        }
        // Definite rollback: the new object is unreferenced.
        await cleanup(log, objectKey, 'profile.picture.replace.rollback_cleanup')
        throw error
      }

      log.info({ operation: 'profile.picture.replace', outcome: outcome.kind }, 'profile picture replacement handled')
      if (outcome.kind === 'account_inactive') {
        await cleanup(log, objectKey, 'profile.picture.replace.refused_cleanup')
        throw accountInactive()
      }
      if (outcome.previousObjectKey !== null && outcome.previousObjectKey !== objectKey) {
        await cleanup(log, outcome.previousObjectKey, 'profile.picture.replace.previous_cleanup')
      }
      return outcome.record
    },

    async remove({ account, log }) {
      if (!storage.configured) throw storageUnavailable()
      const before = await deps.store.loadPicture(account.id)
      if (!before) throw profilePictureNotFound()

      let outcome
      try {
        outcome = await deps.store.deletePicture({ accountId: account.id })
      } catch (error) {
        if (error instanceof StoreCommitUncertainError) {
          const after = await deps.store.loadPicture(account.id).catch(() => 'unknown' as const)
          if (after === undefined) {
            // The row is gone, so no committed row references the object any more; whichever
            // transaction removed it, deleting the object is now safe and idempotent.
            log.warn({ operation: 'profile.picture.remove', outcome: 'committed_after_uncertain' }, 'profile picture removal committed despite an uncertain commit')
            await cleanup(log, before.objectKey, 'profile.picture.remove.cleanup')
            return
          }
          log.error({ operation: 'profile.picture.orphan_preserved', reference: after === 'unknown' ? 'unknown' : 'referenced', err: error }, 'profile picture object preserved after an uncertain commit')
        }
        throw error
      }

      log.info({ operation: 'profile.picture.remove', outcome: outcome.kind }, 'profile picture removal handled')
      switch (outcome.kind) {
        case 'deleted':
          await cleanup(log, outcome.objectKey, 'profile.picture.remove.cleanup')
          return
        case 'not_found':
          throw profilePictureNotFound()
        case 'account_inactive':
          throw accountInactive()
      }
    },
  }

  /** Whether a committed row references `objectKey` (with that row); `unknown` when the row cannot be read. */
  async function verifyReference(
    log: Logger,
    accountId: string,
    objectKey: string,
  ): Promise<{ reference: 'referenced'; record: ProfilePictureRecord } | { reference: 'unreferenced' | 'unknown' }> {
    try {
      const record = await deps.store.loadPicture(accountId)
      return record?.objectKey === objectKey ? { reference: 'referenced', record } : { reference: 'unreferenced' }
    } catch (error) {
      log.warn({ operation: 'profile.picture.verify_reference', err: error }, 'could not re-read the profile picture row')
      return { reference: 'unknown' }
    }
  }
}
