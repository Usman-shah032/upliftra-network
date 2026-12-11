import { ACCOUNT_CATEGORIES, type AccountCategory } from './types.ts'

/**
 * Client-side mirror of the backend's request rules
 * (`backend/src/auth/validation.ts`, `backend/src/auth/policy.ts`). The
 * backend is authoritative; these checks exist so a person gets the rule
 * before a round trip, with the same limits and the same wording.
 */

export const EMAIL_LIMITS = { minLength: 6, maxLength: 254 } as const
export const DISPLAY_NAME_LIMITS = { minLength: 1, maxLength: 120 } as const
export const PASSWORD_LIMITS = { minCodePoints: 15, maxCodePoints: 128, maxUtf8Bytes: 512 } as const

export const PASSWORD_HINT = `At least ${PASSWORD_LIMITS.minCodePoints} characters. A sentence or a few unrelated words is easiest to remember; spaces are fine.`

const EMAIL_SHAPE = /^[^@]+@[^@]+\.[^@]+$/
const EMAIL_ASCII = /^[\x21-\x7e]+$/
/** C0 and C1 control characters, the same set the backend refuses. */
function hasControlCharacters(value: string): boolean {
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) return true
  }
  return false
}

export type FieldCheck<T> = { ok: true; value: T } | { ok: false; message: string }

/** Canonical address exactly as the backend stores it: trimmed and lower-case. */
export function checkEmail(raw: string): FieldCheck<string> {
  const value = raw.trim().toLowerCase()
  if (value.length === 0) return { ok: false, message: 'Enter your email address.' }
  if (value.length < EMAIL_LIMITS.minLength || value.length > EMAIL_LIMITS.maxLength || !EMAIL_ASCII.test(value) || !EMAIL_SHAPE.test(value)) {
    return { ok: false, message: 'Enter a valid email address.' }
  }
  return { ok: true, value }
}

export function checkDisplayName(raw: string): FieldCheck<string> {
  const value = raw.normalize('NFC').replace(/\s+/g, ' ').trim()
  if (value.length < DISPLAY_NAME_LIMITS.minLength) return { ok: false, message: 'Enter the name you want shown on Upliftra.' }
  if (value.length > DISPLAY_NAME_LIMITS.maxLength) {
    return { ok: false, message: `Use at most ${DISPLAY_NAME_LIMITS.maxLength} characters.` }
  }
  if (hasControlCharacters(value)) return { ok: false, message: 'The name contains characters that cannot be used.' }
  return { ok: true, value }
}

export function checkCategory(raw: string): FieldCheck<AccountCategory> {
  return (ACCOUNT_CATEGORIES as readonly string[]).includes(raw)
    ? { ok: true, value: raw as AccountCategory }
    : { ok: false, message: 'Choose how you are joining.' }
}

/**
 * Length rules only. The backend also refuses common passwords and ones
 * that contain the e-mail address or name; those answers come back as
 * field errors and are shown in the same place.
 */
export function checkNewPassword(raw: string): FieldCheck<string> {
  if (raw.length === 0) return { ok: false, message: 'Enter a password.' }
  const value = raw.normalize('NFC')
  const codePoints = Array.from(value).length
  if (codePoints < PASSWORD_LIMITS.minCodePoints) {
    return { ok: false, message: `Use at least ${PASSWORD_LIMITS.minCodePoints} characters.` }
  }
  if (codePoints > PASSWORD_LIMITS.maxCodePoints) {
    return { ok: false, message: `Use at most ${PASSWORD_LIMITS.maxCodePoints} characters.` }
  }
  if (new TextEncoder().encode(value).length > PASSWORD_LIMITS.maxUtf8Bytes) {
    return { ok: false, message: 'The password is too long.' }
  }
  if (hasControlCharacters(value)) return { ok: false, message: 'The password contains characters that cannot be used.' }
  return { ok: true, value: raw }
}

export function checkPasswordConfirmation(password: string, confirmation: string): FieldCheck<true> {
  return password === confirmation ? { ok: true, value: true } : { ok: false, message: 'The passwords do not match.' }
}

/** A sign-in attempt only needs a non-empty password; the backend decides the rest. */
export function checkLoginPassword(raw: string): FieldCheck<string> {
  return raw.length > 0 ? { ok: true, value: raw } : { ok: false, message: 'Enter your password.' }
}
