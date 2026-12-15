/**
 * Unicode handling for profile text, in one place so that every field and
 * the canonical skill key follow the same deterministic rules.
 *
 * Validation is strict: a string that is not well-formed UTF-16 (a lone
 * surrogate, which `JSON.parse` happily produces from `"\ud800"`), a Unicode
 * noncharacter, or a control character that survives whitespace
 * normalisation is rejected, never repaired. Normalisation is deterministic
 * and locale-independent: `String.prototype.normalize` and the non-locale
 * `toLowerCase` are pure functions of their input on every platform.
 *
 * Lengths are counted in code points, because PostgreSQL's `char_length`
 * counts characters, not UTF-16 units; the storage CHECK constraints bound
 * `char_length`, so the application bound must be the same measure.
 *
 * The canonical skill key is derived here and only here. The database does
 * not relate the key to the label with `lower()`: PostgreSQL's `lower()` and
 * JavaScript's case mapping are not identical across locales and
 * collations, so the key is computed once, in this module, and stored as an
 * opaque value that the primary key makes unique per account.
 */

/** A high surrogate not followed by a low one, or a low surrogate not preceded by a high one. */
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/

/** C0 controls, DEL and C1 controls. */
const CONTROL_SINGLE_LINE = /[\u0000-\u001f\u007f-\u009f]/u
/** The same set except the line feed, which multi-line text may contain. */
const CONTROL_MULTI_LINE = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/u

export type TextProblem = 'malformed' | 'control' | 'noncharacter'

function isNoncharacter(codePoint: number): boolean {
  return (codePoint >= 0xfdd0 && codePoint <= 0xfdef) || (codePoint & 0xfffe) === 0xfffe
}

/**
 * The first reason a (normalised) value is unacceptable, or `undefined`.
 * Checked after normalisation, which never introduces any of these.
 */
export function findTextProblem(value: string, multiLine = false): TextProblem | undefined {
  if (LONE_SURROGATE.test(value)) return 'malformed'
  if ((multiLine ? CONTROL_MULTI_LINE : CONTROL_SINGLE_LINE).test(value)) return 'control'
  for (const character of value) {
    if (isNoncharacter(character.codePointAt(0) as number)) return 'noncharacter'
  }
  return undefined
}

/** Number of Unicode code points, the measure `char_length` uses. */
export function codePointLength(value: string): number {
  let count = 0
  for (const _character of value) count += 1
  return count
}

/**
 * Single-line text: NFC, every run of whitespace (including tabs, line
 * breaks and non-breaking spaces) becomes one space, outer whitespace is
 * removed. The result satisfies the storage rules `x = btrim(x)` and
 * `x !~ '  '` whenever it is accepted.
 */
export function normalizeSingleLine(raw: string): string {
  return raw.normalize('NFC').replace(/\s+/gu, ' ').trim()
}

/**
 * Multi-line text (`about`, descriptions): NFC, line endings become `\n`,
 * runs of horizontal whitespace become one space, spaces around line breaks
 * are dropped, more than one blank line collapses to one, outer whitespace
 * is removed. Only the line feed survives as a control character, which is
 * exactly what the storage CHECK permits.
 */
export function normalizeMultiLine(raw: string): string {
  return raw
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(/[^\S\n]+/gu, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/**
 * Canonical skill key of an already single-line-normalised label: NFKC
 * (compatibility forms such as ligatures and full-width letters fold
 * together), the locale-independent lower-case mapping, NFKC again (a case
 * mapping may produce a decomposed sequence), then the whitespace rule once
 * more because compatibility normalisation can turn exotic spaces into
 * ordinary ones. Pure: the same label gives the same key on every run and
 * every machine. The key can be longer than the label (a ligature expands),
 * so its length is validated separately.
 */
export function deriveSkillKey(label: string): string {
  return label.normalize('NFKC').toLowerCase().normalize('NFKC').replace(/\s+/gu, ' ').trim()
}
