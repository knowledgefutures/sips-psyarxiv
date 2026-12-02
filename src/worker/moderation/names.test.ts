// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { namesDiffer } from './review'

describe("an author's name against their account's", () => {
  it('lets initials, accents, and case pass', () => {
    expect(namesDiffer('Jane A. Smith', 'Jane Smith')).toBe(false)
    expect(namesDiffer('J. Smith', 'Jane Smith')).toBe(false)
    expect(namesDiffer('José Núñez', 'Jose Nunez')).toBe(false)
    expect(namesDiffer('jane smith', 'Jane Smith')).toBe(false)
  })
  it('flags another family name or another person', () => {
    expect(namesDiffer('Jane Doe', 'Jane Smith')).toBe(true)
    expect(namesDiffer('Something Else', 'Kailey Lawson')).toBe(true)
  })
})
