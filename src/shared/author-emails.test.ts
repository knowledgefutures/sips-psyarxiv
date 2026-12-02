import { describe, expect, it } from 'vitest'

import { TEMPLATE_KINDS } from '~/db/schema'

import { AUTHOR_EMAILS } from './author-emails'

describe('AUTHOR_EMAILS', () => {
  it('covers every kind of decision message', () => {
    const kinds = new Set(AUTHOR_EMAILS.map((e) => e.kind).filter(Boolean))
    for (const k of TEMPLATE_KINDS) if (k !== 'system') expect(kinds).toContain(k)
  })

  it('has unique keys, and a subject wherever the text is not a system template', () => {
    expect(new Set(AUTHOR_EMAILS.map((e) => e.key)).size).toBe(AUTHOR_EMAILS.length)
    for (const e of AUTHOR_EMAILS) if (!e.system) expect(e.subject).toBeTruthy()
  })
})
