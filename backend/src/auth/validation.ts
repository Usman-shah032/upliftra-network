import { z } from 'zod'
import { ACCOUNT_CATEGORIES, DISPLAY_NAME_LIMITS, EMAIL_LIMITS } from '../db/constants.js'
import { LEGAL_FIELD_RULES, legalDeclarationsSchema } from '../legal/validation.js'
import { AppError, type ErrorDetail } from '../lib/errors.js'
import { PASSWORD_POLICY } from './policy.js'
import { TOKEN_ENCODED_LENGTH, parseToken } from './tokens.js'

/**
 * Request-body validation for the authentication endpoints. Every rule has
 * a fixed, value-free message keyed by field, so a 400 never echoes what
 * the client sent. Canonicalisation (trim, lower-case e-mail) happens here
 * so that services and the store only ever see canonical values.
 *
 * E-mail rules match the storage CHECK constraints exactly: lower-case,
 * printable ASCII, 6-254 characters, one `@` with a dot in the domain part.
 * Password *policy* (length in code points, blocklist) is applied by
 * `password.ts` after this schema has established that the field is a
 * string of a sane raw length; the schema itself never normalises it.
 */

const EMAIL_SHAPE = /^[^@]+@[^@]+\.[^@]+$/
const EMAIL_ASCII = /^[\x21-\x7e]+$/
/** Display names may contain any printable script but no control characters. */
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f]/u

export const emailSchema = z
  .string()
  .max(EMAIL_LIMITS.maxLength + 64)
  .transform((value) => value.trim().toLowerCase())
  .refine((value) => value.length >= EMAIL_LIMITS.minLength && value.length <= EMAIL_LIMITS.maxLength)
  .refine((value) => EMAIL_ASCII.test(value) && EMAIL_SHAPE.test(value))

export const displayNameSchema = z
  .string()
  .max(DISPLAY_NAME_LIMITS.maxLength + 64)
  .transform((value) => value.normalize('NFC').replace(/\s+/g, ' ').trim())
  .refine((value) => value.length >= DISPLAY_NAME_LIMITS.minLength && value.length <= DISPLAY_NAME_LIMITS.maxLength)
  .refine((value) => !CONTROL_CHARACTERS.test(value))

export const categorySchema = z.enum(ACCOUNT_CATEGORIES)

/** Raw string only; policy is applied afterwards with the caller's context. */
export const passwordInputSchema = z.string().min(1).max(PASSWORD_POLICY.maxRawLength)

export const tokenSchema = z
  .string()
  .max(TOKEN_ENCODED_LENGTH + 64)
  .refine((value) => parseToken(value) !== undefined)

export const registerStartBodySchema = z.strictObject({ email: emailSchema })

export const registerCompleteBodySchema = z.strictObject({
  token: tokenSchema,
  displayName: displayNameSchema,
  category: categorySchema,
  password: passwordInputSchema,
  /** Explicit, versioned acceptance of every legal document (Phase 8A.2 step B); replaces the former `acceptLegal: true`. */
  legal: legalDeclarationsSchema,
})

export const loginBodySchema = z.strictObject({
  email: emailSchema,
  password: passwordInputSchema,
  rememberMe: z.boolean().optional().default(false),
})

export const forgotPasswordBodySchema = z.strictObject({ email: emailSchema })

export const resetPasswordBodySchema = z.strictObject({
  token: tokenSchema,
  password: passwordInputSchema,
})

export type RegisterStartBody = z.infer<typeof registerStartBodySchema>
export type RegisterCompleteBody = z.infer<typeof registerCompleteBodySchema>
export type LoginBody = z.infer<typeof loginBodySchema>
export type ForgotPasswordBody = z.infer<typeof forgotPasswordBodySchema>
export type ResetPasswordBody = z.infer<typeof resetPasswordBodySchema>

/** Fixed wording per field; no rule text ever includes the submitted value. */
const FIELD_RULES: Readonly<Record<string, string>> = {
  email: 'must be a valid e-mail address',
  password: `must be a string of ${PASSWORD_POLICY.minCodePoints} to ${PASSWORD_POLICY.maxCodePoints} characters`,
  displayName: `must be ${DISPLAY_NAME_LIMITS.minLength} to ${DISPLAY_NAME_LIMITS.maxLength} characters without control characters`,
  category: `must be one of ${ACCOUNT_CATEGORIES.join(', ')}`,
  token: 'must be the token from the link you received',
  rememberMe: 'must be true or false',
  ...LEGAL_FIELD_RULES,
}

export const VALIDATION_FAILED_CODE = 'VALIDATION_FAILED'

export function validationError(details: readonly ErrorDetail[]): AppError {
  return new AppError(VALIDATION_FAILED_CODE, 400, 'The request is invalid.', { details })
}

/**
 * Parses `req.body` with a schema. Non-object bodies and unknown keys are
 * rejected; each failing field appears once in `details` with its fixed rule.
 * `rules` maps a field (its full dotted path, or its last segment for
 * array items such as `skills.3.skill`) to that rule; other modules pass
 * their own table and get the same error shape.
 */
export function parseBody<S extends z.ZodType>(schema: S, body: unknown, rules: Readonly<Record<string, string>> = FIELD_RULES): z.infer<S> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw validationError([{ path: 'body', message: 'must be a JSON object' }])
  }
  const result = schema.safeParse(body)
  if (result.success) return result.data as z.infer<S>
  const details: ErrorDetail[] = []
  const seen = new Set<string>()
  for (const issue of result.error.issues) {
    const path = issue.path.length === 0 ? 'body' : issue.path.map(String).join('.')
    if (seen.has(path)) continue
    seen.add(path)
    const field = path.slice(path.lastIndexOf('.') + 1)
    const message = issue.code === 'unrecognized_keys' ? 'contains unknown fields' : (rules[path] ?? rules[field] ?? 'is invalid')
    details.push({ path, message })
  }
  throw validationError(details)
}
