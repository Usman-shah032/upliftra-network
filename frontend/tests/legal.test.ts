import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { ApiError, NetworkError } from '../src/lib/api/client.ts'
import { createAuthController } from '../src/lib/auth/controller.ts'
import { allRolesOpen, offeredRole, registrationRoleOptions } from '../src/lib/auth/registrationRole.ts'
import { guardLegalCompliance } from '../src/lib/auth/guards.ts'
import { LEGAL_ACCEPT_PATH, legalAcceptPathFor, safeRedirectPath } from '../src/lib/auth/redirect.ts'
import { authReducer, initialAuthState } from '../src/lib/auth/state.ts'
import { createLegalApi, parseLegalRequirements, parseLegalStanding, type LegalApi } from '../src/lib/legal/api.ts'
import {
  LEGAL_VERSION_CHANGED_MESSAGE,
  allConfirmed,
  buildDeclarations,
  describeLegalError,
  isLegalAcceptanceRequired,
  isLegalVersionMismatch,
  needsAcceptance,
  outstandingDocuments,
} from '../src/lib/legal/declarations.ts'
import { acceptanceAvailable, formatEffectiveDate, publicationMismatches, registrationAvailability, type LegalPublications } from '../src/lib/legal/publication.ts'
import { createProfileController } from '../src/lib/profile/controller.ts'
import {
  createFakeApi,
  createFakeLegalApi,
  deferred,
  legalAcceptanceRequired,
  outdatedStanding,
  sampleDeclarations,
  sampleRequirements,
  sampleUser,
} from './support/fakeApi.ts'
import { createFakeProfileApi, fullProfile } from './support/fakeProfileApi.ts'

type Recorded = { input: string; init: RequestInit }

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

function recordingFetch(...responses: Response[]) {
  const requests: Recorded[] = []
  const fetch = async (input: string | URL | Request, init: RequestInit = {}) => {
    requests.push({ input: String(input), init })
    const next = responses.shift()
    if (next === undefined) throw new Error('no response queued')
    return next
  }
  return { fetch, requests }
}

describe('legal API client', () => {
  it('reads the requirements from the public route and refuses a partial answer', async () => {
    const { fetch, requests } = recordingFetch(jsonResponse(200, sampleRequirements))
    const api = createLegalApi({ fetch })
    assert.deepEqual(await api.requirements(), sampleRequirements)
    assert.equal(requests[0]!.input, '/api/v1/legal/requirements')
    assert.equal(requests[0]!.init.method, 'GET')

    const partial = createLegalApi({ fetch: recordingFetch(jsonResponse(200, { minimumAge: 18, documents: { terms: { version: '1.0' } } })).fetch })
    await assert.rejects(partial.requirements(), (error: unknown) => error instanceof ApiError && error.status === 200)
  })

  it('posts the declarations exactly as built and answers the standing the backend returned', async () => {
    const { fetch, requests } = recordingFetch(jsonResponse(200, { legal: sampleUser.legal }))
    const api = createLegalApi({ fetch })
    const standing = await api.accept(sampleDeclarations)
    assert.deepEqual(standing, sampleUser.legal)
    assert.equal(requests[0]!.input, '/api/v1/legal/accept')
    assert.equal(requests[0]!.init.method, 'POST')
    assert.deepEqual(JSON.parse(requests[0]!.init.body as string), sampleDeclarations)
  })

  it('never reads a malformed or contradictory standing as compliant', () => {
    assert.equal(parseLegalStanding(undefined), null)
    assert.equal(parseLegalStanding({ compliant: true }), null)
    assert.equal(parseLegalStanding({ compliant: true, documents: { terms: { version: '1.0', accepted: true, acceptedAt: null } } }), null)
    const contradictory = parseLegalStanding({ ...outdatedStanding, compliant: true })
    assert.equal(contradictory?.compliant, false, 'a document marked unaccepted overrides the compliant flag')
    assert.equal(parseLegalRequirements({ minimumAge: 18, documents: { ...sampleRequirements.documents, terms: { version: 'bad version!' } } }), null)
  })

  it('reads registration as open only on an explicit true, and still answers the versions when the flag is missing', () => {
    const withoutFlag: Omit<typeof sampleRequirements, 'registrationOpen' | 'registrationCategories'> = { minimumAge: sampleRequirements.minimumAge, documents: sampleRequirements.documents }
    assert.equal(parseLegalRequirements(withoutFlag)?.registrationOpen, false, 'missing flag: closed, versions kept')
    assert.deepEqual(parseLegalRequirements(withoutFlag)?.documents, sampleRequirements.documents)
    assert.equal(parseLegalRequirements({ ...withoutFlag, registrationOpen: 'true' })?.registrationOpen, false, 'a string is not open')
    assert.equal(parseLegalRequirements({ ...withoutFlag, registrationOpen: false })?.registrationOpen, false)
    assert.equal(parseLegalRequirements({ ...withoutFlag, registrationOpen: true })?.registrationOpen, true)
  })

  it('reads the open registration categories in the fixed order, and offers every category when the backend reports none', () => {
    const all = ['student', 'professional', 'mentor', 'recruiter']
    const base = { minimumAge: sampleRequirements.minimumAge, documents: sampleRequirements.documents, registrationOpen: true }
    assert.deepEqual(parseLegalRequirements(base)?.registrationCategories, all, 'an older backend: every category')
    assert.deepEqual(parseLegalRequirements({ ...base, registrationCategories: ['student'] })?.registrationCategories, ['student'], 'the student-first launch')
    assert.deepEqual(parseLegalRequirements({ ...base, registrationCategories: ['mentor', 'student'] })?.registrationCategories, ['student', 'mentor'], 'fixed order')
    assert.deepEqual(parseLegalRequirements({ ...base, registrationCategories: ['student', 'admin', 42] })?.registrationCategories, ['student'], 'unknown entries dropped')
    assert.deepEqual(parseLegalRequirements({ ...base, registrationCategories: [] })?.registrationCategories, all, 'an empty list cannot close registration on its own')
    assert.deepEqual(parseLegalRequirements({ ...base, registrationCategories: 'student' })?.registrationCategories, all, 'a malformed list is ignored')
  })
})

describe('registration role options', () => {
  it('offers only the open categories, drops a preselection that is not offered, and knows when registration is narrowed', () => {
    assert.deepEqual(
      registrationRoleOptions(['student', 'professional', 'mentor', 'recruiter']).map((option) => option.value),
      ['student', 'professional', 'mentor', 'recruiter'],
    )
    assert.deepEqual(registrationRoleOptions(['student']), [{ value: 'student', label: 'Student' }])
    assert.deepEqual(registrationRoleOptions(['recruiter', 'student']).map((option) => option.label), ['Student', 'Recruiter / Company'])
    assert.equal(offeredRole('mentor', ['student']), '', 'a homepage preselection of a closed role is dropped')
    assert.equal(offeredRole('student', ['student']), 'student')
    assert.equal(offeredRole('', ['student']), '')
    assert.equal(allRolesOpen(['student', 'professional', 'mentor', 'recruiter']), true)
    assert.equal(allRolesOpen(['student']), false)
  })
})

describe('legal publication consistency', () => {
  const published: LegalPublications = {
    terms: { status: 'published', version: '2026-12-draft', effectiveDate: '2026-12-18' },
    privacy: { status: 'published', version: '2026-12-draft', effectiveDate: '2026-12-18' },
    adult_eligibility: { status: 'published', version: '2026-12-draft', effectiveDate: '2026-12-18' },
  }
  const drafts: LegalPublications = {
    terms: { status: 'draft', version: '2026-12-draft', effectiveDate: null },
    privacy: { status: 'draft', version: '2026-12-draft', effectiveDate: null },
    adult_eligibility: { status: 'draft', version: '2026-12-draft', effectiveDate: null },
  }

  it('offers registration only when the backend has it open and every recorded version is published here', () => {
    assert.deepEqual(registrationAvailability(sampleRequirements, published), { open: true })
    assert.deepEqual(registrationAvailability({ ...sampleRequirements, registrationOpen: false }, published), { open: false, reason: 'closed' })
    assert.deepEqual(registrationAvailability(sampleRequirements, drafts), { open: false, reason: 'unpublished' })
    assert.deepEqual(
      registrationAvailability(sampleRequirements, { ...published, privacy: { status: 'published', version: '1.1', effectiveDate: '2027-01-01' } }),
      { open: false, reason: 'version-mismatch' },
    )
    assert.deepEqual(
      registrationAvailability({ ...sampleRequirements, registrationOpen: false }, drafts),
      { open: false, reason: 'closed' },
      'the owner flag is reported first',
    )
    assert.deepEqual(
      registrationAvailability(sampleRequirements, { ...published, terms: drafts.terms, privacy: { status: 'published', version: '1.1', effectiveDate: '2027-01-01' } }),
      { open: false, reason: 'unpublished' },
      'a draft outranks a mismatch in the message',
    )
  })

  it('names every document whose recorded version is not published as that version, and allows acceptance only when none is', () => {
    assert.deepEqual(publicationMismatches(sampleRequirements, published), [])
    assert.deepEqual(publicationMismatches(sampleRequirements, drafts), ['terms', 'privacy', 'adult_eligibility'])
    assert.deepEqual(
      publicationMismatches(sampleRequirements, { ...published, adult_eligibility: { status: 'published', version: '2.0', effectiveDate: '2027-01-01' } }),
      ['adult_eligibility'],
    )
    assert.equal(acceptanceAvailable(sampleRequirements, published), true)
    assert.equal(acceptanceAvailable(sampleRequirements, drafts), false)
    assert.equal(acceptanceAvailable({ ...sampleRequirements, registrationOpen: false }, published), true, 're-acceptance does not depend on registration being open')
  })

  it('formats an ISO calendar date in words and leaves anything else untouched', () => {
    assert.equal(formatEffectiveDate('2026-12-18'), '18 December 2026')
    assert.equal(formatEffectiveDate('2027-01-01'), '1 January 2027')
    assert.equal(formatEffectiveDate('18/12/2026'), '18/12/2026')
  })
})

describe('legal declarations', () => {
  it('declares exactly the versions the requirements named, all accepted', () => {
    assert.deepEqual(buildDeclarations(sampleRequirements), sampleDeclarations)
  })

  it('the submit control stays disabled until every document is confirmed', () => {
    assert.equal(allConfirmed({}), false)
    assert.equal(allConfirmed({ terms: true, privacy: true }), false)
    assert.equal(allConfirmed({ terms: true, privacy: true, adult_eligibility: false }), false)
    assert.equal(allConfirmed({ terms: true, privacy: true, adult_eligibility: true }), true)
  })

  it('reads the standing: outstanding documents, acceptance needed, unknown standing is not compliant', () => {
    assert.deepEqual(outstandingDocuments(outdatedStanding), ['terms'])
    assert.deepEqual(outstandingDocuments(sampleUser.legal!), [])
    assert.equal(needsAcceptance(outdatedStanding), true)
    assert.equal(needsAcceptance(sampleUser.legal), false)
    assert.equal(needsAcceptance(null), false, 'unknown is neither compliant nor a reason to redirect: the guard refreshes')
  })

  it('recognises the two legal error codes and describes them without server text', () => {
    const mismatch = new ApiError(409, 'LEGAL_VERSION_MISMATCH', 'server words', { details: [{ path: 'terms.version', message: 'is not the current version' }] })
    assert.equal(isLegalVersionMismatch(mismatch), true)
    assert.equal(isLegalAcceptanceRequired(legalAcceptanceRequired()), true)
    assert.equal(isLegalVersionMismatch(legalAcceptanceRequired()), false)
    assert.equal(describeLegalError(mismatch), LEGAL_VERSION_CHANGED_MESSAGE)
    assert.ok(!describeLegalError(mismatch)!.includes('server words'))
    assert.equal(typeof describeLegalError(new NetworkError()), 'string')
    assert.equal(describeLegalError(new ApiError(429, 'RATE_LIMITED', 'x', { retryAfterSeconds: 30 })), 'Too many attempts. Please try again in 30 seconds.')
  })
})

describe('legal guard and return path', () => {
  it('waits, redirects to sign-in and shows the retry state exactly like the protected guard', () => {
    assert.deepEqual(guardLegalCompliance('loading', null, '/portal'), { kind: 'wait' })
    assert.deepEqual(guardLegalCompliance('anonymous', null, '/portal'), { kind: 'redirect', to: '/login?next=%2Fportal' })
    assert.deepEqual(guardLegalCompliance('unavailable', null, '/portal'), { kind: 'unavailable' })
  })

  it('renders a compliant member, sends a non-compliant one to accept with a way back, and refreshes an unknown standing', () => {
    assert.deepEqual(guardLegalCompliance('authenticated', sampleUser.legal, '/portal/profile'), { kind: 'render' })
    assert.deepEqual(guardLegalCompliance('authenticated', outdatedStanding, '/portal/profile?tab=skills'), {
      kind: 'redirect',
      to: '/legal/accept?next=%2Fportal%2Fprofile%3Ftab%3Dskills',
    })
    assert.deepEqual(guardLegalCompliance('authenticated', null, '/portal'), { kind: 'refresh' })
  })

  it('never builds a return path into the acceptance page itself or an unsafe value', () => {
    assert.equal(legalAcceptPathFor(LEGAL_ACCEPT_PATH), LEGAL_ACCEPT_PATH)
    assert.equal(legalAcceptPathFor('/legal/accept?next=%2Fportal'), LEGAL_ACCEPT_PATH)
    assert.equal(legalAcceptPathFor('//evil.test'), LEGAL_ACCEPT_PATH)
    assert.equal(legalAcceptPathFor('/portal'), '/legal/accept?next=%2Fportal')
    assert.equal(safeRedirectPath('/legal/accept?next=%2Fportal'), '/portal', 'after sign-in the acceptance page is never the destination')
  })
})

describe('auth state: legal standing', () => {
  it('login and restore carry the standing; a 403 drops it; an acceptance applies only to the same account', () => {
    const signedIn = authReducer(initialAuthState, { type: 'signed_in', ...sampleUser })
    assert.deepEqual(signedIn.legal, sampleUser.legal)

    const unknown = authReducer(signedIn, { type: 'legal_unknown' })
    assert.equal(unknown.status, 'authenticated')
    assert.equal(unknown.legal, null)
    assert.equal(authReducer(unknown, { type: 'legal_unknown' }), unknown, 'already unknown: no change published')

    const other = authReducer(unknown, { type: 'legal_updated', accountId: 'someone-else', legal: sampleUser.legal! })
    assert.equal(other.legal, null, 'a standing for another account is discarded')
    const applied = authReducer(unknown, { type: 'legal_updated', accountId: sampleUser.account.id, legal: sampleUser.legal! })
    assert.deepEqual(applied.legal, sampleUser.legal)

    assert.equal(authReducer(signedIn, { type: 'signed_out' }).legal, null)
  })
})

describe('auth controller: acceptance and the restricted state', () => {
  function controllerWith(legalApi: LegalApi, me = sampleUser) {
    return createAuthController(createFakeApi({ me: async () => me, logout: async () => undefined }).api, { legalApi })
  }

  it('acceptLegal posts the declarations and publishes the standing the backend answered', async () => {
    const legal = createFakeLegalApi({ accept: async () => sampleUser.legal! })
    const auth = controllerWith(legal.api, { ...sampleUser, legal: outdatedStanding })
    await auth.restore()
    assert.equal(auth.getState().legal?.compliant, false)

    const standing = await auth.acceptLegal(sampleDeclarations)
    assert.deepEqual(standing, sampleUser.legal)
    assert.equal(auth.getState().legal?.compliant, true)
    assert.deepEqual(legal.calls[0]!.args[0], sampleDeclarations)
  })

  it('a stale acceptance (409) leaves the standing untouched and surfaces the error', async () => {
    const mismatch = new ApiError(409, 'LEGAL_VERSION_MISMATCH', 'stale', { details: [{ path: 'terms.version', message: 'is not the current version' }] })
    const auth = controllerWith(createFakeLegalApi({ accept: async () => Promise.reject(mismatch) }).api, { ...sampleUser, legal: outdatedStanding })
    await auth.restore()
    await assert.rejects(auth.acceptLegal(sampleDeclarations), (error: unknown) => isLegalVersionMismatch(error))
    assert.deepEqual(auth.getState().legal, outdatedStanding)
  })

  it('an acceptance that answers after a logout, or after another account signed in, is discarded', async () => {
    const pending = deferred<typeof sampleUser.legal & object>()
    const auth = controllerWith(createFakeLegalApi({ accept: () => pending.promise }).api, { ...sampleUser, legal: outdatedStanding })
    await auth.restore()
    const accepting = auth.acceptLegal(sampleDeclarations)
    await auth.logout()
    assert.equal(auth.getState().status, 'anonymous')
    pending.resolve(sampleUser.legal!)
    await accepting
    assert.equal(auth.getState().status, 'anonymous', 'nothing is published for the ended session')
    assert.equal(auth.getState().legal, null)
  })

  it('refuses to accept while nobody is signed in', async () => {
    const auth = controllerWith(createFakeLegalApi().api)
    await assert.rejects(auth.acceptLegal(sampleDeclarations), (error: unknown) => error instanceof ApiError && error.status === 401)
  })

  it('a profile request refused with LEGAL_ACCEPTANCE_REQUIRED drops the standing but keeps the session', async () => {
    const auth = controllerWith(createFakeLegalApi().api)
    await auth.restore()
    assert.equal(auth.getState().legal?.compliant, true)

    const { api } = createFakeProfileApi({ get: async () => Promise.reject(legalAcceptanceRequired()) })
    const profile = createProfileController(api, { onSessionEnded: auth.markSignedOut, onLegalAcceptanceRequired: auth.markLegalAcceptanceRequired })
    await profile.load()

    assert.equal(auth.getState().status, 'authenticated', 'a 403 is not a 401: the session stays')
    assert.equal(auth.getState().legal, null, 'the standing is re-read before the next member page')
    assert.equal(profile.getState().status, 'unavailable')
    assert.deepEqual(guardLegalCompliance('authenticated', auth.getState().legal, '/portal'), { kind: 'refresh' })
  })

  it('a refused write reports the restricted state too, and a detached controller reports nothing', async () => {
    const auth = controllerWith(createFakeLegalApi().api)
    await auth.restore()
    const { api } = createFakeProfileApi({
      get: async () => fullProfile,
      updateHead: async () => Promise.reject(legalAcceptanceRequired()),
    })
    const profile = createProfileController(api, { onLegalAcceptanceRequired: auth.markLegalAcceptanceRequired })
    await profile.load()
    await assert.rejects(profile.updateHead({ headline: 'x' }), (error: unknown) => isLegalAcceptanceRequired(error))
    assert.equal(auth.getState().legal, null)

    const again = controllerWith(createFakeLegalApi().api)
    await again.restore()
    const detached = createProfileController(api, { onLegalAcceptanceRequired: again.markLegalAcceptanceRequired })
    await detached.load()
    const write = detached.updateHead({ headline: 'x' })
    detached.detach()
    await assert.rejects(write)
    assert.deepEqual(again.getState().legal, sampleUser.legal, 'a detached controller (logout, account switch) reports nothing')
  })
})
