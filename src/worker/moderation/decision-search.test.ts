import { describe, expect, it } from 'vitest'

import { decisionSearchId } from './decisions'

describe('decisionSearchId', () => {
  it('reads a submission UUID, a version id and a bare preprint id', () => {
    expect(decisionSearchId('148d901c-fe2e-47ed-914c-7baa2714914e')).toBe('uuid')
    expect(decisionSearchId('nbdwj_v1')).toBe('version')
    expect(decisionSearchId('NBDWJ_V12')).toBe('version')
    expect(decisionSearchId('nbdwj')).toBe('bare')
  })

  it('takes other words as a title or a name', () => {
    expect(decisionSearchId('Goal')).toBeNull()
    expect(decisionSearchId('curiosity')).toBeNull()
    expect(decisionSearchId('self-correction')).toBeNull()
    expect(decisionSearchId('two words')).toBeNull()
  })
})
