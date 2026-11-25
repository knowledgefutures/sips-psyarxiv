import { describe, expect, it } from 'vitest'

import { familyFirst, joinName, nameParts, splitFullName } from './names'

const split = (s: string) => {
  const r = splitFullName(s)
  return r && [r.givenName, r.familyName, r.guessed]
}

describe('splitFullName', () => {
  it('keeps particles with the family name', () => {
    expect(split('Anna van der Berg')).toEqual(['Anna', 'van der Berg', true])
    expect(split('Ludwig van Beethoven')).toEqual(['Ludwig', 'van Beethoven', true])
    expect(split('José de la Cruz')).toEqual(['José', 'de la Cruz', true])
    expect(split('Ana María del Río')).toEqual(['Ana María', 'del Río', true])
    expect(split('Luca della Robbia')).toEqual(['Luca', 'della Robbia', true])
    expect(split('Maria dos Santos')).toEqual(['Maria', 'dos Santos', true])
    expect(split('Ursula von der Leyen')).toEqual(['Ursula', 'von der Leyen', true])
    expect(split('Karl zu Guttenberg')).toEqual(['Karl', 'zu Guttenberg', true])
    expect(split('Gerard ter Horst')).toEqual(['Gerard', 'ter Horst', true])
    expect(split('Pierre du Pont')).toEqual(['Pierre', 'du Pont', true])
    expect(split('Mohammed bin Salman')).toEqual(['Mohammed', 'bin Salman', true])
    expect(split('Ahmed Al Hassan')).toEqual(['Ahmed', 'Al Hassan', true])
    expect(split('Vincent Van Gogh')).toEqual(['Vincent', 'Van Gogh', true])
    expect(split('Anna v.d. Berg')).toEqual(['Anna', 'v.d. Berg', true])
  })

  it('never takes the first word as a particle', () => {
    expect(split('Van Morrison')).toEqual(['Van', 'Morrison', true])
    expect(split('De Wit')).toEqual(['De', 'Wit', true])
  })

  it('leaves particles inside given names alone', () => {
    expect(split('María del Carmen López')).toEqual(['María del Carmen', 'López', true])
  })

  it('keeps a suffix with the family name', () => {
    expect(split('Martin Luther King Jr.')).toEqual(['Martin Luther', 'King Jr.', true])
    expect(split('Anna van der Berg III')).toEqual(['Anna', 'van der Berg III', true])
    expect(split('Martin Luther King, Jr.')).toEqual(['Martin Luther', 'King Jr.', true])
  })

  it('reads "Family, Given" as given, not guessed', () => {
    expect(split('van der Berg, Anna')).toEqual(['Anna', 'van der Berg', false])
    expect(split('King, Martin Luther, Jr.')).toEqual(['Martin Luther', 'King Jr.', false])
    expect(split('Smith Jr., John')).toEqual(['John', 'Smith Jr.', false])
  })

  it('makes a single name a family name', () => {
    expect(split(' Plato ')).toEqual([null, 'Plato', false])
    expect(split('Plato,')).toEqual([null, 'Plato', false])
  })

  it('takes the last word as the family name otherwise', () => {
    expect(split('Jane  Q.   Smith')).toEqual(['Jane Q.', 'Smith', true])
    expect(split('J. R. R. Tolkien')).toEqual(['J. R. R.', 'Tolkien', true])
  })

  it('has nothing to split in an empty name', () => {
    expect(splitFullName('  ')).toBeNull()
  })
})

describe('nameParts', () => {
  it('prefers stored parts, and splits only when there is no family name', () => {
    expect(nameParts({ name: 'Anna van der Berg', givenName: 'Anna', familyName: 'Berg' })).toEqual(
      { givenName: 'Anna', familyName: 'Berg' },
    )
    expect(nameParts({ name: 'Anna van der Berg', givenName: null, familyName: null })).toEqual({
      givenName: 'Anna',
      familyName: 'van der Berg',
    })
    expect(nameParts({ name: 'Plato', familyName: ' ' })).toEqual({
      givenName: null,
      familyName: 'Plato',
    })
  })
})

describe('joinName and familyFirst', () => {
  it('writes the name both ways', () => {
    expect(joinName(' Anna ', 'van der Berg')).toBe('Anna van der Berg')
    expect(joinName(null, 'Plato')).toBe('Plato')
    expect(familyFirst({ name: 'Anna van der Berg' })).toBe('van der Berg, Anna')
    expect(familyFirst({ name: 'x', familyName: 'Plato' })).toBe('Plato')
  })
})
