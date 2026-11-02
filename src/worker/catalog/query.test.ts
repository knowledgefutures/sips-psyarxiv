import { describe, expect, it } from 'vitest'

import { QuerySyntaxError, toFts } from './query'

describe('toFts', () => {
  it('ANDs bare words and quotes them', () => {
    expect(toFts('working memory')).toBe('"working" AND "memory"')
  })

  it('keeps phrases, truncation and fields', () => {
    expect(toFts('"working memory" memor*')).toBe('"working memory" AND "memor"*')
    expect(toFts('ti:priming au:"Smith J"')).toBe('title : "priming" AND author : "Smith J"')
  })

  it('reads operators in any case, and minus as NOT', () => {
    expect(toFts('anxiety or depression')).toBe('"anxiety" OR "depression"')
    expect(toFts('anxiety -depression')).toBe('"anxiety" NOT "depression"')
  })

  it('reads spelled-out field names like the abbreviations', () => {
    expect(toFts('title:priming author:"Smith J"')).toBe(toFts('ti:priming au:"Smith J"'))
    expect(toFts('title:(child* OR adolescen*)')).toBe('title : ( "child"* OR "adolescen"* )')
  })

  it('handles groups', () => {
    expect(toFts('(anxiety OR worry) sleep')).toBe('( "anxiety" OR "worry" ) AND "sleep"')
  })

  it('applies a field to a group', () => {
    expect(toFts('ti:(anxiety OR worry) sleep')).toBe(
      'title : ( "anxiety" OR "worry" ) AND "sleep"',
    )
  })

  it('searches punctuation as text', () => {
    expect(toFts('self-report COVID-19')).toBe('"self-report" AND "COVID-19"')
  })

  it('returns null with nothing to search', () => {
    expect(toFts('  ')).toBeNull()
    expect(toFts('AND')).toBeNull()
  })

  it('explains malformed queries', () => {
    expect(() => toFts('-depression')).toThrow(QuerySyntaxError)
    expect(() => toFts('anxiety AND')).toThrow(QuerySyntaxError)
    expect(() => toFts('anxiety)')).toThrow(QuerySyntaxError)
  })

  it('rejects a group with nothing in it', () => {
    expect(() => toFts('title:(')).toThrow('Nothing to search for after "title:("')
    expect(() => toFts('(')).toThrow(QuerySyntaxError)
    expect(() => toFts('()')).toThrow(QuerySyntaxError)
    expect(() => toFts('anxiety su:(')).toThrow('Nothing to search for after "subject:("')
  })

  it('closes unbalanced groups', () => {
    expect(toFts('(anxiety OR worry')).toBe('( "anxiety" OR "worry" )')
  })
})
