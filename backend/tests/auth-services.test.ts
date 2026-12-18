import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { AUTH_ERROR_CODES } from '../src/auth/errors.js'
import { createAuthModule } from '../src/auth/module.js'
import { hashToken } from '../src/auth/tokens.js'
import { createEmailDispatcher } from '../src/email/dispatcher.js'
import type { EmailSender } from '../src/email/types.js'
import { REGISTRATION_INTENT_POLICY, SESSION_LIFETIMES, TOKEN_LIFETIMES } from '../src/db/constants.js'
import { isAppError } from '../src/lib/errors.js'
import { createAuthHarness, legalDeclarations, TEST_LEGAL, tokenFromEmail, type AuthHarness } from './helpers.js'

const EMAIL = 'anita.khan@example.test'
const PASSWORD = 'a long and private passphrase'
const MINUTE = 60_000

function ctx(h: AuthHarness) {
  return { ip: '203.0.113.7', log: h.logs.logger }
}

async function expectAppError(promise: Promise<unknown>, code: string, status: number): Promise<void> {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(isAppError(error), 'expected an AppError')
    assert.equal(error.code, code)
    assert.equal(error.statusCode, status)
    return true
  })
}

/** Runs start + complete and returns the account. */
async function registerMember(h: AuthHarness, email = EMAIL, category: 'student' | 'mentor' | 'recruiter' | 'professional' = 'student') {
  await h.module.registration.start({ ...ctx(h), email })
  const token = tokenFromEmail(h.email.sent.at(-1)!.text)
  const account = await h.module.registration.complete({ ...ctx(h), token, password: PASSWORD, displayName: 'Anita Khan', category, legal: legalDeclarations() })
  h.email.clear()
  return account
}

describe('registration service', () => {
  it('starts a registration: one intent, one e-mail with a fragment link, one event', async () => {
    const h = createAuthHarness()
    assert.equal(await h.module.registration.start({ ...ctx(h), email: EMAIL }), 'started')
    assert.equal(h.email.sent.length, 1)
    assert.equal(h.email.sent[0]!.to, EMAIL)
    const token = tokenFromEmail(h.email.sent[0]!.text)
    assert.ok(await h.store.findRegistrationIntent(hashToken(token)))
    assert.deepEqual(h.store.eventTypes(), ['registration_started'])
    assert.equal(h.store.events[0]!.ip, '203.0.113.7')
    assert.ok(!h.logs.raw().includes(token) && !h.logs.raw().includes(EMAIL), 'token and address never logged')
  })

  it('applies the cooldown, the resend budget and expiry exactly as the policy says', async () => {
    const h = createAuthHarness()
    const start = () => h.module.registration.start({ ...ctx(h), email: EMAIL })
    assert.equal(await start(), 'started')
    const first = tokenFromEmail(h.email.sent[0]!.text)
    assert.equal(await start(), 'rejected_cooldown')
    assert.equal(h.email.sent.length, 1)
    h.clock.advance(REGISTRATION_INTENT_POLICY.resendCooldownMs)
    assert.equal(await start(), 'resent')
    const second = tokenFromEmail(h.email.sent[1]!.text)
    assert.notEqual(first, second)
    assert.equal(await h.store.findRegistrationIntent(hashToken(first)), undefined, 'the earlier link died at the resend')
    for (let issue = 3; issue <= REGISTRATION_INTENT_POLICY.maxIssues; issue += 1) {
      h.clock.advance(REGISTRATION_INTENT_POLICY.resendCooldownMs)
      assert.equal(await start(), 'resent')
    }
    h.clock.advance(REGISTRATION_INTENT_POLICY.resendCooldownMs)
    assert.equal(await start(), 'rejected_budget')
    assert.equal(h.email.sent.length, REGISTRATION_INTENT_POLICY.maxIssues)
    h.clock.advance(REGISTRATION_INTENT_POLICY.lifetimeMs)
    assert.equal(await start(), 'started', 'an expired row is replaced with a fresh budget')
    assert.deepEqual(h.store.eventTypes().filter((e) => e === 'registration_rejected').length, 2)
  })

  it('answers an existing account with a duplicate event and no e-mail', async () => {
    const h = createAuthHarness()
    const account = await registerMember(h)
    assert.equal(await h.module.registration.start({ ...ctx(h), email: EMAIL }), 'duplicate')
    assert.equal(h.email.sent.length, 0)
    const last = h.store.events.at(-1)!
    assert.equal(last.eventType, 'registration_duplicate')
    assert.equal(last.accountId, account.id)
  })

  it('treats a concurrent start and an e-mail failure as handled, never as errors', async () => {
    const h = createAuthHarness()
    h.store.simulateConcurrentStart = true
    assert.equal(await h.module.registration.start({ ...ctx(h), email: EMAIL }), 'concurrent')
    assert.equal(h.email.sent.length, 0)
    h.email.failNextWith(new Error('smtp exploded with secret-in-message'))
    assert.equal(await h.module.registration.start({ ...ctx(h), email: EMAIL }), 'started')
    await h.delivery.idle()
    const warning = h.logs.lines().find((line) => line['operation'] === 'auth.register.email' && line['msg'] === 'e-mail delivery failed')
    assert.ok(warning, 'delivery failure is logged')
    assert.ok(!h.logs.raw().includes('secret-in-message') && !h.logs.raw().includes(EMAIL))
    assert.equal(h.email.sent.length, 0, 'the failed delivery sent nothing')
    assert.equal(h.store.intents.size, 1, 'the intent still exists for a resend')
  })

  it('completes with the legal versions, a hashed password and role request for mentors', async () => {
    const h = createAuthHarness()
    const account = await registerMember(h, EMAIL, 'mentor')
    assert.equal(account.email, EMAIL)
    assert.equal(account.displayName, 'Anita Khan')
    assert.equal(account.category, 'mentor')
    assert.equal(account.status, 'active')
    const stored = h.store.accounts.get(account.id)!
    assert.equal(stored.termsVersion, TEST_LEGAL.termsVersion)
    assert.equal(stored.privacyVersion, TEST_LEGAL.privacyVersion)
    assert.equal(h.store.passwords.get(account.id), await h.hasher.hash(PASSWORD))
    assert.deepEqual(h.store.roles, [{ accountId: account.id, role: 'mentor', status: 'pending', requestedAt: h.clock.now(), decidedAt: null }])
    assert.deepEqual(h.store.eventTypes(), ['registration_started', 'registered', 'role_requested'])
    assert.equal(h.store.intents.size, 0, 'the proof is consumed')
    assert.equal(h.store.sessions.size, 0, 'completion never creates a session')
  })

  it('refuses a used, unknown or expired token without hashing', async () => {
    const h = createAuthHarness()
    await h.module.registration.start({ ...ctx(h), email: EMAIL })
    const token = tokenFromEmail(h.email.sent[0]!.text)
    const complete = (t: string) => h.module.registration.complete({ ...ctx(h), token: t, password: PASSWORD, displayName: 'A B', category: 'student', legal: legalDeclarations() })
    // Flip a character in the middle: the last one carries only four
    // significant bits, so changing it may decode to the same bytes.
    const altered = token.slice(0, 10) + (token[10] === 'A' ? 'B' : 'A') + token.slice(11)
    await expectAppError(complete(altered), AUTH_ERROR_CODES.registrationTokenInvalid, 400)
    assert.equal(h.hasher.calls.hash, 0)
    h.clock.advance(REGISTRATION_INTENT_POLICY.lifetimeMs)
    await expectAppError(complete(token), AUTH_ERROR_CODES.registrationTokenInvalid, 400)
    assert.equal(h.hasher.calls.hash, 0)
  })

  it('rejects a weak password with the reason and keeps the proof for a retry', async () => {
    const h = createAuthHarness()
    await h.module.registration.start({ ...ctx(h), email: EMAIL })
    const token = tokenFromEmail(h.email.sent[0]!.text)
    const attempt = (password: string) =>
      h.module.registration.complete({ ...ctx(h), token, password, displayName: 'Anita Khan', category: 'student', legal: legalDeclarations() })
    await assert.rejects(attempt('contains anita.khan somewhere'), (error: unknown) => {
      assert.ok(isAppError(error))
      assert.equal(error.code, AUTH_ERROR_CODES.passwordRejected)
      assert.deepEqual(error.details, [{ path: 'password', message: 'must not contain your e-mail address' }])
      return true
    })
    await expectAppError(attempt('passwordpassword'), AUTH_ERROR_CODES.passwordRejected, 400)
    assert.equal(h.hasher.calls.hash, 0)
    const account = await attempt(PASSWORD)
    assert.equal(account.email, EMAIL)
  })

  it('reports a race with an account created meanwhile as 409 and keeps the proof unconsumed', async () => {
    const h = createAuthHarness()
    await h.module.registration.start({ ...ctx(h), email: EMAIL })
    const token = tokenFromEmail(h.email.sent[0]!.text)
    h.store.seedAccount({ email: EMAIL, passwordHash: '$fake$x' })
    await expectAppError(
      h.module.registration.complete({ ...ctx(h), token, password: PASSWORD, displayName: 'A B', category: 'student', legal: legalDeclarations() }),
      AUTH_ERROR_CODES.accountExists,
      409,
    )
    assert.equal(h.store.intents.size, 1)
  })
})

describe('registration and recovery never wait for the e-mail provider', () => {
  /** A provider that never answers: any request that awaited it would hang. */
  const neverAnswers: EmailSender = { provider: 'stuck', send: () => new Promise<void>(() => undefined) }

  it('answers a registration start promptly even when the provider hangs, with the message queued', async () => {
    const h = createAuthHarness()
    const stuck = createEmailDispatcher({ sender: neverAnswers, logger: h.logs.logger })
    const module = createAuthModule({ store: h.store, email: neverAnswers, logger: h.logs.logger, delivery: stuck, hasher: h.hasher, clock: h.clock, appOrigin: 'http://localhost:5173', legal: TEST_LEGAL, cookieSecure: false })
    // A provider that never answers: if the request path awaited it, this
    // call would hang until the runner's timeout.
    assert.equal(await module.registration.start({ ...ctx(h), email: EMAIL }), 'started')
    assert.equal(stuck.pending, 1)
    const handed = h.logs.lines().find((l) => l['msg'] === 'e-mail handed to delivery')
    assert.equal(handed?.['delivery'], 'queued')
    assert.equal(handed?.['operation'], 'auth.register.email')
  })

  it('answers a password-recovery request for a known address as promptly as for an unknown one', async () => {
    const h = createAuthHarness()
    await registerMember(h)
    const stuck = createEmailDispatcher({ sender: neverAnswers, logger: h.logs.logger })
    const module = createAuthModule({ store: h.store, email: neverAnswers, logger: h.logs.logger, delivery: stuck, hasher: h.hasher, clock: h.clock, appOrigin: 'http://localhost:5173', legal: TEST_LEGAL, cookieSecure: false })
    for (const email of [EMAIL, 'nobody@example.test']) {
      await module.passwordReset.forgot({ ...ctx(h), email })
    }
    assert.equal(stuck.pending, 1, 'only the known address produced a message, queued rather than awaited')
  })

  it('recovers from a saturated queue: registration resends after the cooldown, password reset re-issues, within the issuance limits', async () => {
    const h = createAuthHarness()
    const open: Array<() => void> = []
    const sender: EmailSender = {
      provider: 'controlled',
      send: () =>
        new Promise<void>((resolve) => {
          open.push(resolve)
        }),
    }
    const dispatcher = createEmailDispatcher({ sender, logger: h.logs.logger, limits: { maxConcurrent: 1, maxPending: 1 } })
    const module = createAuthModule({ store: h.store, email: sender, logger: h.logs.logger, delivery: dispatcher, hasher: h.hasher, clock: h.clock, appOrigin: 'http://localhost:5173', legal: TEST_LEGAL, cookieSecure: false })
    const handed = () => h.logs.lines().filter((l) => l['msg'] === 'e-mail handed to delivery').map((l) => l['delivery'])

    // Registration: the first message occupies the only slot; the second address is dropped.
    assert.equal(await module.registration.start({ ...ctx(h), email: 'first@example.test' }), 'started')
    assert.equal(await module.registration.start({ ...ctx(h), email: EMAIL }), 'started')
    assert.deepEqual(handed(), ['queued', 'dropped'])
    // Before the cooldown the store refuses a resend, so nothing is handed over.
    assert.equal(await module.registration.start({ ...ctx(h), email: EMAIL }), 'rejected_cooldown')
    assert.deepEqual(handed(), ['queued', 'dropped'])
    // After the cooldown, with the slot free again, the resend is queued and delivered.
    open.shift()!()
    await dispatcher.idle()
    h.clock.advance(REGISTRATION_INTENT_POLICY.resendCooldownMs)
    assert.equal(await module.registration.start({ ...ctx(h), email: EMAIL }), 'resent')
    assert.deepEqual(handed(), ['queued', 'dropped', 'queued'])
    assert.equal(h.store.intents.size, 2)
    open.shift()!()
    await dispatcher.idle()

    // Password reset: another member's message holds the only slot, so this
    // member's request is dropped; the next request supersedes the dropped
    // token and is queued once the slot is free (no cooldown applies here;
    // the per-client rate limit lives in the router).
    await registerMember(h, 'blocker@example.test')
    await registerMember(h, 'member@example.test')
    await module.passwordReset.forgot({ ...ctx(h), email: 'blocker@example.test' })
    await module.passwordReset.forgot({ ...ctx(h), email: 'member@example.test' })
    assert.deepEqual(handed().slice(-2), ['queued', 'dropped'])
    assert.equal(dispatcher.pending, 1, 'the dropped request was not queued')
    open.shift()!()
    await dispatcher.idle()
    await module.passwordReset.forgot({ ...ctx(h), email: 'member@example.test' })
    assert.equal(handed().at(-1), 'queued', 'a later request is queued once a slot is free, superseding the dropped token')
    open.shift()!()
    await dispatcher.idle()
    assert.ok(!h.logs.raw().includes('member@example.test') && !h.logs.raw().includes('#t='), 'no address or link in the logs')
  })

  it('records a dropped delivery as handled when the queue is full', async () => {
    const h = createAuthHarness({ deliveryLimits: { maxConcurrent: 1, maxPending: 1 } })
    const neverSent = createEmailDispatcher({ sender: neverAnswers, logger: h.logs.logger, limits: { maxConcurrent: 1, maxPending: 1 } })
    const module = createAuthModule({ store: h.store, email: neverAnswers, logger: h.logs.logger, delivery: neverSent, hasher: h.hasher, clock: h.clock, appOrigin: 'http://localhost:5173', legal: TEST_LEGAL, cookieSecure: false })
    assert.equal(await module.registration.start({ ...ctx(h), email: EMAIL }), 'started')
    assert.equal(await module.registration.start({ ...ctx(h), email: 'second@example.test' }), 'started')
    const outcomes = h.logs.lines().filter((l) => l['msg'] === 'e-mail handed to delivery').map((l) => l['delivery'])
    assert.deepEqual(outcomes, ['queued', 'dropped'])
    assert.equal(h.store.intents.size, 2, 'the intent exists; the member can resend after the cooldown')
  })
})

describe('session service', () => {
  it('refuses unknown addresses with a dummy derivation and the same error as a wrong password', async () => {
    const h = createAuthHarness()
    await registerMember(h)
    const login = (email: string, password: string) =>
      h.module.sessions.login({ ...ctx(h), email, password, rememberMe: false, userAgent: 'test' })
    await expectAppError(login('nobody@example.test', PASSWORD), AUTH_ERROR_CODES.invalidCredentials, 401)
    assert.equal(h.hasher.calls.dummy, 1)
    await expectAppError(login(EMAIL, PASSWORD + '!'), AUTH_ERROR_CODES.invalidCredentials, 401)
    assert.equal(h.hasher.calls.verify, 1)
    const failures = h.store.events.filter((e) => e.eventType === 'login_failed')
    assert.equal(failures.length, 2)
    assert.equal(failures[0]!.accountId, null)
    assert.notEqual(failures[1]!.accountId, null)
    assert.equal(h.store.sessions.size, 0)
  })

  it('creates a session with the approved lifetimes and records the event', async () => {
    const h = createAuthHarness()
    const account = await registerMember(h)
    const normal = await h.module.sessions.login({ ...ctx(h), email: EMAIL, password: PASSWORD, rememberMe: false, userAgent: 'UA' })
    assert.equal(normal.account.id, account.id)
    assert.equal(normal.remembered, false)
    assert.equal(normal.absoluteMs, SESSION_LIFETIMES.normal.absoluteMs)
    assert.equal(normal.session.expiresAt.getTime() - normal.session.createdAt.getTime(), SESSION_LIFETIMES.normal.absoluteMs)
    const remembered = await h.module.sessions.login({ ...ctx(h), email: EMAIL, password: PASSWORD, rememberMe: true, userAgent: null })
    assert.equal(remembered.absoluteMs, SESSION_LIFETIMES.remembered.absoluteMs)
    assert.equal(remembered.session.remembered, true)
    assert.notEqual(normal.token, remembered.token)
    assert.equal(h.store.events.filter((e) => e.eventType === 'login_succeeded').length, 2)
    assert.ok(!h.logs.raw().includes(normal.token) && !h.logs.raw().includes(PASSWORD))
  })

  it('verifies NFC-equivalent passwords identically', async () => {
    const h = createAuthHarness()
    await h.module.registration.start({ ...ctx(h), email: EMAIL })
    const token = tokenFromEmail(h.email.sent[0]!.text)
    await h.module.registration.complete({ ...ctx(h), token, password: 'caf\u00e9 au lait every morning', displayName: 'A B', category: 'student', legal: legalDeclarations() })
    const result = await h.module.sessions.login({ ...ctx(h), email: EMAIL, password: 'cafe\u0301 au lait every morning', rememberMe: false, userAgent: null })
    assert.ok(result.token)
  })

  it('refuses suspended and deactivated accounts after the password verified', async () => {
    const h = createAuthHarness()
    const account = await registerMember(h)
    h.store.setStatus(account.id, 'suspended')
    await expectAppError(
      h.module.sessions.login({ ...ctx(h), email: EMAIL, password: PASSWORD, rememberMe: false, userAgent: null }),
      AUTH_ERROR_CODES.accountInactive,
      403,
    )
    await expectAppError(
      h.module.sessions.login({ ...ctx(h), email: EMAIL, password: 'wrong password entirely', rememberMe: false, userAgent: null }),
      AUTH_ERROR_CODES.invalidCredentials,
      401,
    )
    assert.equal(h.store.sessions.size, 0)
  })

  it('authenticates a live session, touches last_seen_at on the interval, and applies idle, absolute, revocation and status rules', async () => {
    const h = createAuthHarness()
    const account = await registerMember(h)
    const { token } = await h.module.sessions.login({ ...ctx(h), email: EMAIL, password: PASSWORD, rememberMe: false, userAgent: null })
    const first = await h.module.sessions.authenticate(token)
    assert.ok(first)
    assert.equal(first.account.id, account.id)
    const seenAt = first.session.lastSeenAt.getTime()

    h.clock.advance(MINUTE)
    const soon = await h.module.sessions.authenticate(token)
    assert.equal(soon?.session.lastSeenAt.getTime(), seenAt, 'not touched inside the interval')

    h.clock.advance(SESSION_LIFETIMES.lastSeenTouchIntervalMs)
    const touched = await h.module.sessions.authenticate(token)
    assert.equal(touched?.session.lastSeenAt.getTime(), h.clock.now().getTime(), 'touched after the interval')

    h.clock.advance(SESSION_LIFETIMES.normal.idleMs)
    assert.equal(await h.module.sessions.authenticate(token), undefined, 'idle expiry')

    const { token: second } = await h.module.sessions.login({ ...ctx(h), email: EMAIL, password: PASSWORD, rememberMe: true, userAgent: null })
    h.clock.advance(SESSION_LIFETIMES.normal.idleMs + MINUTE)
    assert.ok(await h.module.sessions.authenticate(second), 'remembered sessions idle out later')
    h.clock.advance(SESSION_LIFETIMES.remembered.absoluteMs)
    assert.equal(await h.module.sessions.authenticate(second), undefined, 'absolute expiry')

    const { token: third } = await h.module.sessions.login({ ...ctx(h), email: EMAIL, password: PASSWORD, rememberMe: false, userAgent: null })
    const current = await h.module.sessions.authenticate(third)
    assert.ok(current)
    await h.module.sessions.logout({ ...ctx(h), current })
    assert.equal(await h.module.sessions.authenticate(third), undefined, 'revoked')
    assert.equal(h.store.events.at(-1)!.eventType, 'logout')

    const { token: fourth } = await h.module.sessions.login({ ...ctx(h), email: EMAIL, password: PASSWORD, rememberMe: false, userAgent: null })
    h.store.setStatus(account.id, 'deactivated')
    assert.equal(await h.module.sessions.authenticate(fourth), undefined, 'status enforced on every request')
    assert.equal(await h.module.sessions.authenticate('A'.repeat(43)), undefined, 'unknown token')
  })

  it('logs out every session of the account', async () => {
    const h = createAuthHarness()
    await registerMember(h)
    const a = await h.module.sessions.login({ ...ctx(h), email: EMAIL, password: PASSWORD, rememberMe: false, userAgent: null })
    const b = await h.module.sessions.login({ ...ctx(h), email: EMAIL, password: PASSWORD, rememberMe: true, userAgent: null })
    const current = (await h.module.sessions.authenticate(a.token))!
    assert.equal(await h.module.sessions.logoutAll({ ...ctx(h), current }), 2)
    assert.equal(await h.module.sessions.authenticate(a.token), undefined)
    assert.equal(await h.module.sessions.authenticate(b.token), undefined)
    assert.equal(h.store.events.at(-1)!.eventType, 'logout_all')
  })
})

describe('password reset service', () => {
  it('answers unknown addresses identically: no e-mail, an anonymous event', async () => {
    const h = createAuthHarness()
    await h.module.passwordReset.forgot({ ...ctx(h), email: 'nobody@example.test' })
    assert.equal(h.email.sent.length, 0)
    assert.deepEqual(h.store.events.at(-1), { accountId: null, actorAccountId: null, eventType: 'password_reset_requested', ip: '203.0.113.7', occurredAt: h.clock.now() })
  })

  it('issues a single-use token, supersedes the previous one, and sends the link', async () => {
    const h = createAuthHarness()
    await registerMember(h)
    await h.module.passwordReset.forgot({ ...ctx(h), email: EMAIL })
    const first = tokenFromEmail(h.email.sent[0]!.text)
    await h.module.passwordReset.forgot({ ...ctx(h), email: EMAIL })
    const second = tokenFromEmail(h.email.sent[1]!.text)
    assert.notEqual(first, second)
    assert.equal((await h.store.findPasswordResetToken(hashToken(first)))?.supersededAt !== null, true)
    await expectAppError(h.module.passwordReset.reset({ ...ctx(h), token: first, password: 'brand new secret phrase' }), AUTH_ERROR_CODES.resetTokenInvalid, 400)
    assert.equal(h.hasher.calls.hash, 1, 'only the registration hashed; a dead token never reaches hashing')
  })

  it('resets the password, revokes every session, consumes the token, and refuses reuse or expiry', async () => {
    const h = createAuthHarness()
    await registerMember(h)
    const session = await h.module.sessions.login({ ...ctx(h), email: EMAIL, password: PASSWORD, rememberMe: true, userAgent: null })
    await h.module.passwordReset.forgot({ ...ctx(h), email: EMAIL })
    const token = tokenFromEmail(h.email.sent[0]!.text)
    const NEW = 'brand new secret phrase'

    await expectAppError(h.module.passwordReset.reset({ ...ctx(h), token, password: 'short' }), AUTH_ERROR_CODES.passwordRejected, 400)
    await h.module.passwordReset.reset({ ...ctx(h), token, password: NEW })
    assert.equal(await h.module.sessions.authenticate(session.token), undefined, 'sessions revoked atomically with the change')
    assert.equal([...h.store.sessions.values()][0]!.revokedReason, 'password_reset')
    assert.equal(h.store.events.at(-1)!.eventType, 'password_reset_completed')
    await expectAppError(h.module.passwordReset.reset({ ...ctx(h), token, password: NEW + '2' }), AUTH_ERROR_CODES.resetTokenInvalid, 400)
    await expectAppError(
      h.module.sessions.login({ ...ctx(h), email: EMAIL, password: PASSWORD, rememberMe: false, userAgent: null }),
      AUTH_ERROR_CODES.invalidCredentials,
      401,
    )
    assert.ok(await h.module.sessions.login({ ...ctx(h), email: EMAIL, password: NEW, rememberMe: false, userAgent: null }))

    await h.module.passwordReset.forgot({ ...ctx(h), email: EMAIL })
    const late = tokenFromEmail(h.email.sent.at(-1)!.text)
    h.clock.advance(TOKEN_LIFETIMES.password_reset)
    await expectAppError(h.module.passwordReset.reset({ ...ctx(h), token: late, password: NEW + '3' }), AUTH_ERROR_CODES.resetTokenInvalid, 400)
  })

  it('never issues a token for an inactive account and refuses completion if the account was suspended meanwhile', async () => {
    const h = createAuthHarness()
    const account = await registerMember(h)
    await h.module.passwordReset.forgot({ ...ctx(h), email: EMAIL })
    const token = tokenFromEmail(h.email.sent[0]!.text)
    h.store.setStatus(account.id, 'suspended')
    await expectAppError(h.module.passwordReset.reset({ ...ctx(h), token, password: 'brand new secret phrase' }), AUTH_ERROR_CODES.accountInactive, 403)
    h.email.clear()
    await h.module.passwordReset.forgot({ ...ctx(h), email: EMAIL })
    assert.equal(h.email.sent.length, 0)
  })
})
