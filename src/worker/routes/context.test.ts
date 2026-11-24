import { describe, expect, it } from 'vitest'

import { gaugeScript } from './context'

const SCRIPT = 'https://gauge.knowledgefutures.org/v1/b.js'

describe('gaugeScript', () => {
  it('is the script on the deployed site', () => {
    expect(gaugeScript({ APP_URL: 'https://next.psyarxiv.org', GAUGE_SCRIPT_URL: SCRIPT })).toBe(
      SCRIPT,
    )
  })

  it('is off when the setting is empty', () => {
    expect(gaugeScript({ APP_URL: 'https://next.psyarxiv.org', GAUGE_SCRIPT_URL: '' })).toBeNull()
  })

  it('is off locally whatever the setting', () => {
    expect(gaugeScript({ APP_URL: 'http://localhost:4770', GAUGE_SCRIPT_URL: SCRIPT })).toBeNull()
    expect(gaugeScript({ APP_URL: 'http://127.0.0.1:4770', GAUGE_SCRIPT_URL: SCRIPT })).toBeNull()
  })
})
