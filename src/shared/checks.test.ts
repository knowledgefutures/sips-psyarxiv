import { describe, expect, it } from 'vitest'

import { checkNotes, insertNotes, replaceNotes, type ModerationCheck } from './checks'

const check = (key: string, message: string, position = 0): ModerationCheck => ({
  key,
  label: key,
  message,
  position,
  active: true,
})

const CHECKS = [check('title', 'Fix the title.'), check('contact', 'Add a contact email.', 1)]
const LETTER = 'Dear Ada,\n\nThank you for your submission.\n\nBest wishes,\nThe team'

describe('checkNotes', () => {
  it('lists failed checks in order, skipping empty messages', () => {
    const checks = [...CHECKS, check('scope', '', 2)]
    expect(checkNotes(checks, { contact: 'fail', title: 'fail', scope: 'fail' })).toBe(
      'Fix the title.\n\nAdd a contact email.',
    )
    expect(checkNotes(checks, { title: 'pass' })).toBe('')
  })
})

describe('insertNotes', () => {
  it('goes after the greeting', () => {
    expect(insertNotes(LETTER, 'Fix the title.')).toBe(
      'Dear Ada,\n\nFix the title.\n\nThank you for your submission.\n\nBest wishes,\nThe team',
    )
  })
  it('uses {{checks}} when the template has it', () => {
    expect(insertNotes('Hi,\n\n{{checks}}\n\nBye', 'Fix it.')).toBe('Hi,\n\nFix it.\n\nBye')
    expect(insertNotes('Hi,\n\n{{checks}}\n\nBye', '')).toBe('Hi,\n\nBye')
  })
  it('stands alone in an empty message', () => {
    expect(insertNotes('', 'Fix it.')).toBe('Fix it.')
  })
})

describe('replaceNotes', () => {
  const withNotes = insertNotes(LETTER, 'Fix the title.')
  it('swaps notes still in the message', () => {
    expect(replaceNotes(withNotes, 'Fix the title.', 'Add a contact email.')).toBe(
      insertNotes(LETTER, 'Add a contact email.'),
    )
    expect(replaceNotes(withNotes, 'Fix the title.', '')).toBe(LETTER)
  })
  it('leaves edited notes alone', () => {
    expect(replaceNotes(LETTER, 'Fix the title.', 'Add a contact email.')).toBeNull()
  })
})
