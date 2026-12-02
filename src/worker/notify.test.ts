// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { ACCEPT_DOI_NOTE } from '~/shared/author-emails'

import { render } from './notify'

describe('a decision email', () => {
  it('puts the message, the link, then the site’s note', () => {
    const html = render(
      { APP_URL: 'https://psyarxiv.org' },
      {
        subject: 'Accepted',
        body: 'Dear Ada,\n\nAccepted.',
        link: '/preprint/abc12',
        note: ACCEPT_DOI_NOTE,
        templateName: 'decision:accept',
      },
    )
    const order = ['Dear Ada', 'https://psyarxiv.org/preprint/abc12', 'registered with Crossref']
    const at = order.map((s) => html.indexOf(s))
    expect(at.every((i) => i >= 0)).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
  })
})
