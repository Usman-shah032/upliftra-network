import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { compareCodePoints, compareDirectoryPosition, decodeMentorCursor, encodeMentorCursor } from '../src/members/cursor.js'
import { isMemberVisible, MEMBERS_PAGE } from '../src/members/policy.js'
import { parseCursor, parseLimit } from '../src/members/service.js'

/**
 * The pure parts of member discovery: the visibility rule, the directory
 * order and the cursor codec, with the query-parameter parsing built on it.
 */

const ID_A = '0f5b7a1e-2c3d-4e5f-8a9b-0c1d2e3f4a5b'
const ID_B = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d'

describe('member visibility policy', () => {
  it('admits only an active account that chose members visibility', () => {
    assert.equal(isMemberVisible({ status: 'active', visibility: 'members' }), true)
    assert.equal(isMemberVisible({ status: 'active', visibility: 'private' }), false)
    assert.equal(isMemberVisible({ status: 'active', visibility: undefined }), false, 'no profile row means the default, private')
    assert.equal(isMemberVisible({ status: 'suspended', visibility: 'members' }), false)
    assert.equal(isMemberVisible({ status: 'deactivated', visibility: 'members' }), false)
  })
})

describe('directory order', () => {
  it('compares display names by code point, like the "C" collation, then by account id', () => {
    assert.equal(compareCodePoints('Ali', 'Ali'), 0)
    assert.equal(compareCodePoints('Ali', 'Alia'), -1, 'a prefix sorts first')
    assert.equal(compareCodePoints('ali', 'Zed'), 1, 'byte order: upper case before lower case')
    assert.equal(compareCodePoints('Zed', 'ali'), -1)
    assert.equal(compareCodePoints('\u{1F600}', '\uFF5E'), 1, 'code point order, not UTF-16 code unit order')
    assert.equal('\u{1F600}' < '\uFF5E', true, 'the default JavaScript comparison would disagree')
    assert.equal(compareDirectoryPosition({ displayName: 'Ali', accountId: ID_B }, { displayName: 'Ali', accountId: ID_A }), 1)
    assert.equal(compareDirectoryPosition({ displayName: 'Ali', accountId: ID_A }, { displayName: 'Ali', accountId: ID_A }), 0)
    assert.equal(compareDirectoryPosition({ displayName: 'Ali', accountId: ID_B }, { displayName: 'Bob', accountId: ID_A }), -1)
  })
})

describe('mentor cursor', () => {
  it('round-trips a position through an opaque base64url value', () => {
    const cursor = { displayName: 'Ayesha Khan', accountId: ID_A }
    const encoded = encodeMentorCursor(cursor)
    assert.match(encoded, /^[A-Za-z0-9_-]+$/)
    assert.ok(!encoded.includes(ID_A), 'not the raw id')
    assert.deepEqual(decodeMentorCursor(encoded), cursor)
    const unicode = { displayName: 'عائشہ خان', accountId: ID_B }
    assert.deepEqual(decodeMentorCursor(encodeMentorCursor(unicode)), unicode)
  })

  it('refuses anything that is not exactly a cursor it produced', () => {
    const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
    const refused: Array<[string, string]> = [
      ['empty', ''],
      ['not base64url', 'abc+/='],
      ['not JSON', Buffer.from('nope').toString('base64url')],
      ['array', encode([ID_A])],
      ['null', encode(null)],
      ['missing id', encode({ n: 'Ali' })],
      ['extra key', encode({ n: 'Ali', id: ID_A, x: 1 })],
      ['empty name', encode({ n: '', id: ID_A })],
      ['name too long', encode({ n: 'x'.repeat(121), id: ID_A })],
      ['name not a string', encode({ n: 1, id: ID_A })],
      ['id not a uuid', encode({ n: 'Ali', id: 'not-a-uuid' })],
      ['id upper case', encode({ n: 'Ali', id: ID_A.toUpperCase() })],
      ['non-canonical spelling', encode({ id: ID_A, n: 'Ali' })],
      ['too long', 'A'.repeat(513)],
    ]
    for (const [label, value] of refused) assert.equal(decodeMentorCursor(value), undefined, label)
  })

  it('parses the query parameters: absent means the first page and the default size; anything else must be valid', () => {
    assert.deepEqual(parseCursor(undefined), { cursor: undefined })
    assert.equal(parseCursor(['a', 'b']), undefined, 'a repeated parameter is not a cursor')
    assert.equal(parseCursor('nope'), undefined)
    const cursor = { displayName: 'Ali', accountId: ID_A }
    assert.deepEqual(parseCursor(encodeMentorCursor(cursor)), { cursor })
    assert.equal(parseLimit(undefined), MEMBERS_PAGE.defaultLimit)
    assert.equal(parseLimit('1'), 1)
    assert.equal(parseLimit(String(MEMBERS_PAGE.maxLimit)), MEMBERS_PAGE.maxLimit)
    for (const bad of ['0', '-1', '51', '1000', '1.5', ' 5', '5 ', 'five', '', '٥']) assert.equal(parseLimit(bad), undefined, JSON.stringify(bad))
    assert.equal(parseLimit(['5']), undefined)
  })
})
