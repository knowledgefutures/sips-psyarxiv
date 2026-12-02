import { describe, expect, it } from 'vitest'

import { csvCell } from './export'

describe('csvCell', () => {
  it('keeps text a spreadsheet would run as a formula from being one', () => {
    for (const lead of ['=', '+', '-', '@'])
      expect(csvCell(`${lead}SUM(A1)`)).toBe(`'${lead}SUM(A1)`)
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`)
  })

  it('leaves ordinary text, numbers and empty cells alone', () => {
    expect(csvCell('Working memory, revisited')).toBe('"Working memory, revisited"')
    expect(csvCell(-3)).toBe('-3')
    expect(csvCell(true)).toBe('true')
    expect(csvCell(null)).toBe('')
  })
})
