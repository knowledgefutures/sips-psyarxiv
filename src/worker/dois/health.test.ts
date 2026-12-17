// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { createTestD1 } from '../../test/d1-sqlite'
import { appUrlProblem, errorKind, isLocalAppUrl, isPublicHttps, sendable } from './health'

describe('sendable', () => {
  it('never a held row: an OSF-era DOI Crossref has to move first', () => {
    const { sqlite } = createTestD1()
    sqlite
      .prepare(
        `INSERT INTO version_dois (version_id, preprint_id, version, doi, status, mode, stale, hold)
         VALUES ('a', 'abcde', 1, '10.31234/osf.io/abcde_v1', 'registered', 'live', 1, 'crossref_move'),
                ('b', 'abcde', 2, '10.31234/osf.io/abcde_v2', 'registered', 'live', 1, NULL)`,
      )
      .run()
    const sendableIds = sqlite
      .prepare(`SELECT version_id FROM version_dois WHERE ${sendable()} ORDER BY version_id`)
      .all()
      .map((r) => (r as { version_id: string }).version_id)
    expect(sendableIds).toEqual(['b'])
  })
})

describe('errorKind', () => {
  it("sorts Doily's codes", () => {
    expect(errorKind('invalid_input')).toBe('refused')
    expect(errorKind('invalid_body')).toBe('refused')
    // An imported DOI Doily would not overwrite: one record, not the setup, so no banner.
    expect(errorKind('lossy_import')).toBe('refused')
    expect(errorKind('unavailable')).toBe('connection')
    expect(errorKind('mode_not_approved')).toBe('setup')
    expect(errorKind('daily_cap')).toBe('setup')
    expect(errorKind('unauthorized')).toBe('setup')
    expect(errorKind('error')).toBe('record')
    expect(errorKind(null)).toBe('record')
  })
})

describe('APP_URL', () => {
  it('local development is this machine', () => {
    expect(isLocalAppUrl('http://localhost:4770')).toBe(true)
    expect(isLocalAppUrl('http://127.0.0.1:4772')).toBe(true)
    expect(isLocalAppUrl('http://[::1]:4770')).toBe(true)
    expect(isLocalAppUrl('https://next.psyarxiv.org')).toBe(false)
    expect(isLocalAppUrl('not a url')).toBe(false)
  })

  it('public https: a host anyone can reach', () => {
    expect(isPublicHttps('https://next.psyarxiv.org')).toBe(true)
    expect(isPublicHttps('https://www.psyarxiv.org/')).toBe(true)
    expect(isPublicHttps('http://next.psyarxiv.org')).toBe(false)
    expect(isPublicHttps('https://localhost:4770')).toBe(false)
    expect(isPublicHttps('https://psyarxiv.local')).toBe(false)
    expect(isPublicHttps('https://192.168.1.4')).toBe(false)
    expect(isPublicHttps('https://10.0.0.1')).toBe(false)
    expect(isPublicHttps('https://[::1]')).toBe(false)
    expect(isPublicHttps('https://intranet')).toBe(false)
  })

  it('live mode, or an unknown one, needs public https; test and simulated take local hosts', () => {
    expect(appUrlProblem('http://localhost:4770', 'test')).toBeNull()
    expect(appUrlProblem('http://localhost:4770', 'simulated')).toBeNull()
    expect(appUrlProblem('https://next.psyarxiv.org', 'live')).toBeNull()
    expect(appUrlProblem('http://localhost:4770', 'live')).toMatch(/live mode.*https/)
    expect(appUrlProblem('http://next.psyarxiv.org', 'live')).toMatch(/APP_URL/)
    expect(appUrlProblem('http://localhost:4770', null)).toMatch(/could not be confirmed/)
    expect(appUrlProblem('', 'test')).toMatch(/not a web address/)
  })
})
