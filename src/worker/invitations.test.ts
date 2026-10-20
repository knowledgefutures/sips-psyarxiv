import { describe, expect, it } from 'vitest'

import { INVITATIONS, invitationHtml } from './invitations'

describe('invitationHtml', () => {
  it('turns the placeholder into a link for KF Auth to fill', () => {
    const html = invitationHtml('Dear Ada,\n\nYou are invited.\n\n{{invitation_url}}\n\nThanks.')
    expect(html).toContain('<a href="{{invitation_url}}">Accept the invitation and sign in</a>')
    expect(html.match(/<p>/g)).toHaveLength(4)
  })

  it('escapes the template text, so an admin cannot add links KF would refuse', () => {
    const html = invitationHtml('See <a href="https://elsewhere.example">this</a> & that')
    expect(html).not.toContain('<a href="https://elsewhere.example"')
    expect(html).toContain('&lt;a href=')
    expect(html).toContain('&amp; that')
  })

  it('leaves a body without the placeholder alone (KF adds its own button)', () => {
    expect(invitationHtml('Dear Ada,\nwelcome.')).toBe('<p>Dear Ada,<br>welcome.</p>')
  })
})

describe('INVITATIONS', () => {
  it('sends only the two invitation templates through KF Auth', () => {
    expect(Object.keys(INVITATIONS).sort()).toEqual([
      'sys-beta-tester-added',
      'sys-moderator-added',
    ])
  })
})
