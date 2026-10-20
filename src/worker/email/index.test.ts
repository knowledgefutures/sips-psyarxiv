import { describe, expect, it } from 'vitest'

import { sendsForReal } from './index'

const prod = {
  EMAIL_TRANSPORT: 'log',
  EMAIL_SEND_TEMPLATES: 'sys-moderator-added,sys-beta-tester-added',
  APP_URL: 'https://next.psyarxiv.org',
}

describe('sendsForReal', () => {
  it('sends the listed invitations while everything else is logged', () => {
    expect(sendsForReal(prod, 'sys-beta-tester-added')).toBe(true)
    expect(sendsForReal(prod, 'sys-moderator-added')).toBe(true)
    expect(sendsForReal(prod, 'sys-submission-received')).toBe(false)
    expect(sendsForReal(prod, 'decision:accept')).toBe(false)
    expect(sendsForReal(prod, undefined)).toBe(false)
  })

  it('never sends from localhost, whatever the list says', () => {
    expect(
      sendsForReal({ ...prod, APP_URL: 'http://localhost:4770' }, 'sys-beta-tester-added'),
    ).toBe(false)
  })

  it('sends everything once the transport is cloudflare', () => {
    expect(sendsForReal({ ...prod, EMAIL_TRANSPORT: 'cloudflare' }, 'decision:accept')).toBe(true)
  })
})
