import { describe, expect, it } from 'vitest'

import { normalizeQuery, QuerySyntaxError, toFts } from './query'

describe('limits', () => {
  it('needs three letters before a truncation, in a word or at the end of a phrase', () => {
    expect(() => toFts('s*')).toThrow('at least 3 letters')
    expect(() => toFts('co*')).toThrow(QuerySyntaxError)
    expect(() => toFts('"working me"*')).toThrow(QuerySyntaxError)
    expect(toFts('con*')).toBe('"con"*')
    expect(toFts('"working mem"*')).toBe('"working mem"*')
  })

  it('caps the length and the number of terms', () => {
    expect(() => toFts('a'.repeat(501))).toThrow('at most 500 characters')
    expect(() => toFts(Array.from({ length: 33 }, (_, i) => `w${i}`).join(' '))).toThrow(
      'at most 32 terms',
    )
    expect(toFts(Array.from({ length: 32 }, (_, i) => `w${i}`).join(' '))).toBeTruthy()
  })

  it('caps the truncated terms, which each cost as much as a common word', () => {
    const truncated = (n: number) => Array.from({ length: n }, (_, i) => `word${i}*`).join(' OR ')
    expect(() => toFts(truncated(9))).toThrow('at most 8 truncated terms')
    expect(toFts(`${truncated(8)} plain`)).toBeTruthy()
  })
})

describe('normalizeQuery', () => {
  it('lowercases and collapses whitespace, and drops an empty query', () => {
    expect(normalizeQuery('  Working   Memory ')).toBe('working memory')
    expect(normalizeQuery('TI:Priming OR Anxiety')).toBe('ti:priming or anxiety')
    expect(normalizeQuery('   ')).toBeUndefined()
    expect(normalizeQuery(undefined)).toBeUndefined()
  })

  it('does not change what a query means', () => {
    for (const q of ['TI:(Anxiety OR Worry) -Sleep', '"Working Memory" Memor*', 'AU:"Smith J"']) {
      expect(toFts(normalizeQuery(q)!)!.toLowerCase()).toBe(toFts(q)!.toLowerCase())
    }
  })
})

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
