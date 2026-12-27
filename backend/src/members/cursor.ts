/**
 * Opaque keyset cursor of the mentor directory. The directory is ordered by
 * display name (byte order, PostgreSQL collation `"C"`) and then by account
 * id, and a cursor names the last entry of a page; the next page holds the
 * entries after it. The encoding is base64url of a two-field JSON object,
 * validated strictly on the way back in, so a tampered or foreign value is
 * refused rather than interpreted. The cursor carries nothing a member
 * could not already see on the page it came from.
 */

export interface MentorCursor {
  readonly displayName: string
  readonly accountId: string
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const BASE64URL = /^[A-Za-z0-9_-]+$/
/** A cursor this module produces is well under this; anything longer is refused before decoding. */
const MAX_CURSOR_LENGTH = 512
/** Display names are at most 120 characters (`accounts_display_name_length_check`); the bound is only a sanity limit. */
const MAX_NAME_LENGTH = 120

export function encodeMentorCursor(cursor: MentorCursor): string {
  return Buffer.from(JSON.stringify({ n: cursor.displayName, id: cursor.accountId }), 'utf8').toString('base64url')
}

/** `undefined` for anything that is not exactly a cursor this module produced. */
export function decodeMentorCursor(value: string): MentorCursor | undefined {
  if (value.length === 0 || value.length > MAX_CURSOR_LENGTH || !BASE64URL.test(value)) return undefined
  let parsed: unknown
  try {
    parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'))
  } catch {
    return undefined
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return undefined
  const keys = Object.keys(parsed)
  if (keys.length !== 2 || !keys.includes('n') || !keys.includes('id')) return undefined
  const { n, id } = parsed as { readonly n: unknown; readonly id: unknown }
  if (typeof n !== 'string' || n.length === 0 || n.length > MAX_NAME_LENGTH) return undefined
  if (typeof id !== 'string' || !UUID.test(id)) return undefined
  const cursor = { displayName: n, accountId: id }
  // Only the canonical encoding is accepted, so two spellings of one position cannot exist.
  return encodeMentorCursor(cursor) === value ? cursor : undefined
}

/**
 * Byte order of the UTF-8 encodings, which is what PostgreSQL's `"C"`
 * collation compares; equal to code point order. JavaScript's default
 * comparison is UTF-16 code unit order, which differs for characters
 * outside the Basic Multilingual Plane, so the in-memory store and the
 * tests use this to agree with the database.
 */
export function compareCodePoints(a: string, b: string): number {
  const left = Array.from(a, (ch) => ch.codePointAt(0)!)
  const right = Array.from(b, (ch) => ch.codePointAt(0)!)
  const shared = Math.min(left.length, right.length)
  for (let index = 0; index < shared; index += 1) {
    const difference = left[index]! - right[index]!
    if (difference !== 0) return difference < 0 ? -1 : 1
  }
  return left.length === right.length ? 0 : left.length < right.length ? -1 : 1
}

/** Directory order: display name in byte order, then account id (lower-case hexadecimal, so byte order and string order agree). */
export function compareDirectoryPosition(a: MentorCursor, b: MentorCursor): number {
  const byName = compareCodePoints(a.displayName, b.displayName)
  if (byName !== 0) return byName
  return a.accountId < b.accountId ? -1 : a.accountId > b.accountId ? 1 : 0
}
