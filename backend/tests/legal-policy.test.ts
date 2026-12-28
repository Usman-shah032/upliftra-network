import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { ADULT_ELIGIBILITY_MINIMUM_AGE, LEGAL_DOCUMENTS } from '../src/db/constants.js'
import { publicLegalRequirements, publicLegalStatus } from '../src/legal/contracts.js'
import { LEGAL_ERROR_CODES, legalAcceptanceRequired, legalVersionMismatch } from '../src/legal/errors.js'
import {
  computeLegalCompliance,
  isExplicitAcceptance,
  legalRequirements,
  staleDeclarations,
  type LegalAcceptanceRecord,
} from '../src/legal/requirements.js'
import { LEGAL_FIELD_RULES, legalAcceptBodySchema } from '../src/legal/validation.js'
import { parseBody } from '../src/auth/validation.js'
import { isAppError } from '../src/lib/errors.js'
import { legalDeclarations } from './helpers.js'

/**
 * The legal compliance policy as pure functions: what the requirements
 * are, what satisfies them, and what the public shapes look like. No
 * store, no HTTP.
 */

const CURRENT = { termsVersion: '1.0', privacyVersion: '1.0', adultEligibilityVersion: '1.0' }
const T0 = new Date('2026-12-01T00:00:00.000Z')
const T1 = new Date('2026-12-17T12:00:00.000Z')

const row = (document: LegalAcceptanceRecord['document'], version: string, origin: LegalAcceptanceRecord['origin'], acceptedAt = T1): LegalAcceptanceRecord => ({
  document,
  version,
  origin,
  acceptedAt,
  recordedAt: origin === 'legacy' ? T1 : acceptedAt,
})

describe('legal requirements and compliance', () => {
  it('derives one requirement per document, in the fixed order, from the configured versions', () => {
    const requirements = legalRequirements({ termsVersion: '2.0', privacyVersion: '1.1', adultEligibilityVersion: '1.0' })
    assert.deepEqual(requirements, [
      { document: 'terms', version: '2.0' },
      { document: 'privacy', version: '1.1' },
      { document: 'adult_eligibility', version: '1.0' },
    ])
    assert.deepEqual(requirements.map((r) => r.document), [...LEGAL_DOCUMENTS])
  })

  it('is satisfied only by an explicit row of exactly the current version of every document', () => {
    const requirements = legalRequirements(CURRENT)
    const full = computeLegalCompliance(requirements, [row('terms', '1.0', 'registration', T0), row('privacy', '1.0', 'reacceptance'), row('adult_eligibility', '1.0', 'reacceptance')])
    assert.equal(full.compliant, true)
    assert.deepEqual(full.outstanding, [])
    assert.deepEqual(full.documents, [
      { document: 'terms', version: '1.0', accepted: true, acceptedAt: T0 },
      { document: 'privacy', version: '1.0', accepted: true, acceptedAt: T1 },
      { document: 'adult_eligibility', version: '1.0', accepted: true, acceptedAt: T1 },
    ])

    const partial = computeLegalCompliance(requirements, [row('terms', '1.0', 'registration'), row('privacy', '1.0', 'registration')])
    assert.equal(partial.compliant, false)
    assert.deepEqual(partial.outstanding, ['adult_eligibility'])

    const none = computeLegalCompliance(requirements, [])
    assert.equal(none.compliant, false)
    assert.deepEqual(none.outstanding, [...LEGAL_DOCUMENTS])
    assert.ok(none.documents.every((d) => d.acceptedAt === null && d.accepted === false))
  })

  it('never counts legacy evidence, even of the same version, and never an older or newer explicit version', () => {
    const requirements = legalRequirements(CURRENT)
    const legacySameVersion = computeLegalCompliance(requirements, [row('terms', '1.0', 'legacy', T0), row('privacy', '1.0', 'legacy', T0), row('adult_eligibility', '1.0', 'reacceptance')])
    assert.equal(legacySameVersion.compliant, false)
    assert.deepEqual(legacySameVersion.outstanding, ['terms', 'privacy'])
    assert.equal(legacySameVersion.documents[0]!.acceptedAt, null, 'legacy evidence contributes no timestamp either')

    const otherVersions = computeLegalCompliance(requirements, [row('terms', '0.9', 'registration'), row('privacy', '1.1', 'reacceptance'), row('adult_eligibility', '1.0', 'registration')])
    assert.deepEqual(otherVersions.outstanding, ['terms', 'privacy'])

    assert.equal(isExplicitAcceptance({ origin: 'registration' }), true)
    assert.equal(isExplicitAcceptance({ origin: 'reacceptance' }), true)
    assert.equal(isExplicitAcceptance({ origin: 'legacy' }), false)
  })

  it('lets a legacy row and an explicit acceptance of the same version coexist, the explicit one deciding', () => {
    const requirements = legalRequirements({ termsVersion: '2026-12-draft', privacyVersion: '2026-12-draft', adultEligibilityVersion: '1.0' })
    const status = computeLegalCompliance(requirements, [
      row('terms', '2026-12-draft', 'legacy', T0),
      row('privacy', '2026-12-draft', 'legacy', T0),
      row('terms', '2026-12-draft', 'reacceptance'),
      row('privacy', '2026-12-draft', 'reacceptance'),
      row('adult_eligibility', '1.0', 'reacceptance'),
    ])
    assert.equal(status.compliant, true)
    assert.deepEqual(status.documents.map((d) => d.acceptedAt), [T1, T1, T1], 'the explicit timestamps, not the legacy ones')
  })

  it('finds the declarations whose version is not the current one', () => {
    const requirements = legalRequirements(CURRENT)
    assert.deepEqual(staleDeclarations(requirements, legalDeclarations(CURRENT)), [])
    assert.deepEqual(staleDeclarations(requirements, { ...legalDeclarations(CURRENT), privacy: { version: '0.9' } }), ['privacy'])
    assert.deepEqual(staleDeclarations(requirements, legalDeclarations({ termsVersion: '2.0', privacyVersion: '1.0', adultEligibilityVersion: '2.0' })), ['terms', 'adult_eligibility'])
    assert.deepEqual(staleDeclarations(requirements, { ...legalDeclarations(CURRENT), terms: { version: '1.0 ' } }), ['terms'], 'exact string equality, no trimming here')
  })
})

describe('legal errors and public contracts', () => {
  it('names the outstanding documents in the restricted-state error and the stale ones in the mismatch error', () => {
    const required = legalAcceptanceRequired(['terms', 'adult_eligibility'])
    assert.ok(isAppError(required))
    assert.equal(required.code, LEGAL_ERROR_CODES.acceptanceRequired)
    assert.equal(required.statusCode, 403)
    assert.deepEqual(required.details, [
      { path: 'terms', message: 'the current version must be accepted' },
      { path: 'adult_eligibility', message: 'the current version must be accepted' },
    ])
    const mismatch = legalVersionMismatch(['privacy'], 'legal.')
    assert.equal(mismatch.code, LEGAL_ERROR_CODES.versionMismatch)
    assert.equal(mismatch.statusCode, 409)
    assert.deepEqual(mismatch.details, [{ path: 'legal.privacy.version', message: 'is not the current version' }])
    assert.deepEqual(legalVersionMismatch(['terms']).details, [{ path: 'terms.version', message: 'is not the current version' }])
    for (const error of [required, mismatch]) assert.ok(!JSON.stringify(error.details).includes('1.0'), 'no version value is echoed')
  })

  it('serialises the requirements with the minimum age and the status with ISO timestamps, keyed by document', () => {
    const requirements = legalRequirements(CURRENT)
    assert.deepEqual(publicLegalRequirements(requirements, true, ['student', 'professional', 'mentor', 'recruiter']), {
      minimumAge: 18,
      documents: { terms: { version: '1.0' }, privacy: { version: '1.0' }, adult_eligibility: { version: '1.0' } },
      registrationOpen: true,
      registrationCategories: ['student', 'professional', 'mentor', 'recruiter'],
    })
    assert.equal(publicLegalRequirements(requirements, false, ['student']).registrationOpen, false)
    assert.deepEqual(publicLegalRequirements(requirements, true, ['student']).registrationCategories, ['student'])
    assert.equal(ADULT_ELIGIBILITY_MINIMUM_AGE, 18)
    const status = computeLegalCompliance(requirements, [row('terms', '1.0', 'registration', T0), row('privacy', '1.0', 'legacy', T0)])
    assert.deepEqual(publicLegalStatus(status), {
      compliant: false,
      documents: {
        terms: { version: '1.0', accepted: true, acceptedAt: T0.toISOString() },
        privacy: { version: '1.0', accepted: false, acceptedAt: null },
        adult_eligibility: { version: '1.0', accepted: false, acceptedAt: null },
      },
    })
    assert.ok(!JSON.stringify(publicLegalStatus(status)).includes('legacy'), 'origins are never serialised')
  })

  it('validates the acceptance body strictly with fixed, value-free rules', () => {
    assert.deepEqual(parseBody(legalAcceptBodySchema, legalDeclarations(CURRENT), LEGAL_FIELD_RULES), legalDeclarations(CURRENT))
    const fail = (body: unknown) => {
      try {
        parseBody(legalAcceptBodySchema, body, LEGAL_FIELD_RULES)
      } catch (error) {
        assert.ok(isAppError(error))
        return error.details ?? []
      }
      assert.fail('expected a validation error')
    }
    assert.deepEqual(fail({}).map((d) => d.path), ['terms', 'privacy', 'adult_eligibility'])
    assert.deepEqual(fail({ ...legalDeclarations(CURRENT), terms: { version: '1.0', accepted: false } }), [{ path: 'terms.accepted', message: 'must be true to accept this document' }])
    assert.deepEqual(fail({ ...legalDeclarations(CURRENT), terms: { version: 'not a version!', accepted: true } }), [{ path: 'terms.version', message: 'must be the version identifier shown with the document' }])
    assert.deepEqual(fail({ ...legalDeclarations(CURRENT), terms: { version: '1.0', accepted: true, signature: 'x' } }), [{ path: 'terms', message: 'contains unknown fields' }])
    assert.deepEqual(fail({ ...legalDeclarations(CURRENT), accountId: 'someone-else' }), [{ path: 'body', message: 'contains unknown fields' }])
    assert.deepEqual(fail({ ...legalDeclarations(CURRENT), terms: { version: '1.0', accepted: true, acceptedAt: '2020-01-01T00:00:00Z' } }), [{ path: 'terms', message: 'contains unknown fields' }], 'no client-supplied timestamp')
  })
})
