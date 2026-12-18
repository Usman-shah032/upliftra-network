import { accountInactive } from '../auth/errors.js'
import type { AccountRecord, AuthStore } from '../auth/store.js'
import type { LegalDocument } from '../db/constants.js'
import type { Logger } from '../lib/logger.js'
import { legalVersionMismatch } from './errors.js'
import {
  computeLegalCompliance,
  legalRequirements,
  staleDeclarations,
  type LegalComplianceStatus,
  type LegalDeclarations,
  type LegalRequirement,
  type LegalVersions,
} from './requirements.js'

/**
 * Use-case layer for legal compliance. The requirements are fixed for the
 * life of the process (validated configuration); the member's standing is
 * read fresh from the history on every call, never cached, so a version
 * change at the next deployment restricts every outdated account at its
 * next request and an acceptance is effective at once.
 */

export interface LegalServiceDependencies {
  readonly store: AuthStore
  readonly legal: LegalVersions
}

export interface LegalAcceptanceResult extends LegalComplianceStatus {
  /** Documents for which this call wrote a new history row; empty for a retry that found everything recorded. */
  readonly recorded: readonly LegalDocument[]
}

export interface LegalService {
  readonly requirements: readonly LegalRequirement[]
  /**
   * Refuses declarations that do not name the current version of every
   * document (`409 LEGAL_VERSION_MISMATCH`). `pathPrefix` places the detail
   * paths inside a larger body. Pure; nothing is read or written.
   */
  assertCurrent(declarations: LegalDeclarations, pathPrefix?: string): void
  /** The account's standing against the current requirements, from its explicit history. */
  status(accountId: string): Promise<LegalComplianceStatus>
  /**
   * Records the signed-in member's explicit acceptance of the current
   * versions. The account comes from the authenticated server context, the
   * versions from configuration (the declarations only prove the member saw
   * them); the store writes under the account lock, re-checks the status,
   * and never duplicates or rewrites a row. Resolves with the new standing,
   * which is compliant.
   */
  accept(input: { readonly account: AccountRecord; readonly declarations: LegalDeclarations; readonly log: Logger }): Promise<LegalAcceptanceResult>
}

export function createLegalService(deps: LegalServiceDependencies): LegalService {
  const requirements = legalRequirements(deps.legal)
  return {
    requirements,

    assertCurrent(declarations, pathPrefix = '') {
      const stale = staleDeclarations(requirements, declarations)
      if (stale.length > 0) throw legalVersionMismatch(stale, pathPrefix)
    },

    async status(accountId) {
      return computeLegalCompliance(requirements, await deps.store.findLegalAcceptances(accountId))
    },

    async accept({ account, declarations, log }) {
      const stale = staleDeclarations(requirements, declarations)
      if (stale.length > 0) {
        log.info({ operation: 'legal.accept', outcome: 'version_mismatch', documents: stale }, 'legal acceptance refused')
        throw legalVersionMismatch(stale)
      }
      const outcome = await deps.store.recordLegalAcceptance({ accountId: account.id, versions: deps.legal })
      if (outcome.kind === 'account_inactive') {
        log.info({ operation: 'legal.accept', outcome: outcome.kind }, 'legal acceptance refused')
        throw accountInactive()
      }
      const status = computeLegalCompliance(requirements, outcome.acceptances)
      if (!status.compliant) {
        // The store verified one explicit row per current version before committing; anything else is a defect, never a silent partial state.
        throw new Error('legal acceptance committed without reaching compliance')
      }
      log.info({ operation: 'legal.accept', outcome: outcome.kind, recorded: outcome.inserted }, 'legal acceptance handled')
      return { ...status, recorded: outcome.inserted }
    },
  }
}
