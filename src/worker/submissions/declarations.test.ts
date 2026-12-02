// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest'

import { createTestD1 } from '../../test/d1-sqlite'
import {
  allDeclarations,
  checkDeclarations,
  currentDeclarations,
  declarationRecord,
  saveDeclarations,
} from './declarations'

let db: D1Database

beforeEach(() => {
  ;({ d1: db } = createTestD1())
})

describe('declarations (#195)', () => {
  it('starts with the five statements SIPS gave', async () => {
    const set = await currentDeclarations(db)
    expect(set?.version).toBe(1)
    expect(set?.statements).toHaveLength(5)
    expect(set?.statements[4]).toMatch(/^I have the right to distribute/)
  })

  it('takes a submit only with every statement confirmed, on the current wording', async () => {
    const set = (await currentDeclarations(db))!
    const yes = set.statements.map(() => true)
    await expect(checkDeclarations(db, undefined)).rejects.toThrow(/Confirm the declarations/)
    await expect(
      checkDeclarations(db, { setId: set.id, answers: [...yes.slice(1), false] }),
    ).rejects.toThrow(/Every declaration/)
    await expect(checkDeclarations(db, { setId: set.id, answers: yes.slice(1) })).rejects.toThrow(
      /Every declaration/,
    )
    expect((await checkDeclarations(db, { setId: set.id, answers: yes })).id).toBe(set.id)
  })

  it('keeps each wording as a version, and refuses answers to an old one', async () => {
    const v1 = (await currentDeclarations(db))!
    const v2 = await saveDeclarations(db, ['  First   one ', '', 'Second'], 'admin')
    expect(v2.version).toBe(2)
    expect(v2.statements).toEqual(['First one', 'Second'])
    // Saving the same wording again is not a new version.
    expect((await saveDeclarations(db, ['First one', 'Second'], 'admin')).version).toBe(2)
    expect((await allDeclarations(db)).map((v) => v.version)).toEqual([2, 1])
    await expect(
      checkDeclarations(db, { setId: v1.id, answers: v1.statements.map(() => true) }),
    ).rejects.toThrow(/updated/)
    expect(
      await declarationRecord(db, {
        declaration_set_id: v1.id,
        declared_at: '2026-12-02 10:00:00',
      }),
    ).toMatchObject({ version: 1, current: false, statements: v1.statements })
    expect(await declarationRecord(db, { declaration_set_id: null, declared_at: null })).toBeNull()
  })
})
