// @vitest-environment node
import type { DatabaseSync } from 'node:sqlite'

import { DoilyError } from '@knowledgefutures/sdk/doily'
import { beforeEach, describe, expect, it } from 'vitest'

import { createTestD1 } from '../../test/d1-sqlite'
import type { WorkerEnv } from '../env'
import { publishSubmission } from '../moderation/publish'
import { FakeDoily } from './fake'
import { applyDeposit, markDoisStale, retryDoi, syncDois, type DoiDeps } from './sync'

let db: D1Database
let sqlite: DatabaseSync
let doily: FakeDoily
let deps: DoiDeps
let published: string[]

const ADA_ORCID = '0000-0002-1825-0097'

function submission(id: string, o: { preprintId?: string; version?: number } = {}) {
  sqlite
    .prepare(
      `INSERT INTO submissions (id, preprint_id, version, submitter_id, state, title, abstract,
         license_id, language, file_hash, file_name)
       VALUES (?, ?, ?, 'u-ada', 'accepted', ?, 'An abstract.', 'cc-by', 'en', 'h', 'm.pdf')`,
    )
    .run(id, o.preprintId ?? null, o.version ?? null, `Title ${id}`)
  sqlite
    .prepare(
      `INSERT INTO submission_authors (id, submission_id, position, name, orcid, user_id)
       VALUES (?, ?, 0, 'Ada Lovelace', ?, 'u-ada'), (?, ?, 1, 'Bob Typed', '0000-0001-5109-3700', NULL)`,
    )
    .run(`${id}-a`, id, ADA_ORCID, `${id}-b`, id)
}

async function accept(id: string, o: { preprintId?: string; version?: number } = {}) {
  submission(id, o)
  return publishSubmission({ DB: db } as unknown as WorkerEnv, id)
}

const doiRow = (versionId: string) =>
  sqlite.prepare('SELECT * FROM version_dois WHERE version_id = ?').get(versionId) as {
    doi: string | null
    deposit_id: string | null
    status: string
    stale: number
    error: string | null
  }
const publicDoi = (versionId: string) =>
  (
    sqlite.prepare('SELECT doi FROM preprint_versions WHERE id = ?').get(versionId) as {
      doi: string | null
    }
  ).doi
const events = (kind: string) =>
  sqlite.prepare("SELECT data FROM events WHERE kind = ? AND entity_type = 'preprint'").all(kind)

/** Doily's answer, as its webhook would carry it. */
const settle = (versionId: string, status: 'registered' | 'failed', error?: string) =>
  doily.settle(doiRow(versionId).deposit_id!, status, error)

beforeEach(() => {
  ;({ d1: db, sqlite } = createTestD1())
  sqlite
    .prepare(
      `INSERT INTO users (id, email, name, orcid, orcid_verified) VALUES ('u-ada', 'ada@x.org', 'Ada', ?, 1)`,
    )
    .run(ADA_ORCID)
  sqlite
    .prepare(
      `INSERT OR REPLACE INTO licenses (id, name, url) VALUES ('cc-by', 'CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/')`,
    )
    .run()
  doily = new FakeDoily({ prefixes: ['10.21428'], mode: 'test' })
  published = []
  deps = {
    db,
    appUrl: 'https://next.psyarxiv.org',
    registrar: doily,
    published: async (id) => void published.push(id),
  }
})

describe('accepting a version', () => {
  it('asks for a DOI and shows none until it is registered', async () => {
    const p = await accept('s1')
    expect(doiRow(p.versionId)).toMatchObject({ doi: null, status: 'pending', stale: 1 })
    expect(publicDoi(p.versionId)).toBeNull()
  })

  it('mints under KF prefix, submits, and waits for Crossref', async () => {
    const p = await accept('s1')
    expect(await syncDois(deps)).toEqual({ [p.versionId]: 'sent' })
    const row = doiRow(p.versionId)
    expect(row.doi).toMatch(/^10\.21428\/[0-9a-hjkmnp-tv-z]{10}$/)
    expect(row).toMatchObject({ status: 'pending', stale: 0 })
    expect(publicDoi(p.versionId)).toBeNull()
    expect(events('doi_requested')).toHaveLength(1)

    const input = doily.inputs.get(row.deposit_id!)!
    expect(input.url).toBe(`https://next.psyarxiv.org/preprint/${p.preprintId}/v1`)
    expect(input.contributors.map((c) => c.orcidAuthenticated)).toEqual([true, undefined])
    expect(input.license?.url).toBe('https://creativecommons.org/licenses/by/4.0/')
  })
})

describe('outcomes', () => {
  it('registered: the DOI goes public, once', async () => {
    const p = await accept('s1')
    await syncDois(deps)
    const queued = structuredClone(doily.deposits.get(doiRow(p.versionId).deposit_id!)!)
    const done = settle(p.versionId, 'registered')

    expect(await applyDeposit(deps, done)).toEqual({ changed: true, resend: null })
    expect(publicDoi(p.versionId)).toBe(done.doi)
    expect(doiRow(p.versionId).status).toBe('registered')
    expect(published).toEqual([p.preprintId])

    // The same event again, and an older one arriving late, change nothing.
    expect((await applyDeposit(deps, done)).changed).toBe(false)
    expect((await applyDeposit(deps, queued)).changed).toBe(false)
    expect(doiRow(p.versionId).status).toBe('registered')
    expect(events('doi_registered')).toHaveLength(1)
  })

  it('failed: kept off the page with the reason, and can be sent again', async () => {
    const p = await accept('s1')
    await syncDois(deps)
    const doi = doiRow(p.versionId).doi
    await applyDeposit(deps, settle(p.versionId, 'failed', 'ORCID not valid'))
    expect(doiRow(p.versionId)).toMatchObject({ status: 'failed', error: 'ORCID not valid' })
    expect(publicDoi(p.versionId)).toBeNull()
    expect(events('doi_failed')).toHaveLength(1)

    await retryDoi(db, p.versionId)
    expect(await syncDois(deps)).toEqual({ [p.versionId]: 'sent' })
    // The same deposit and DOI, not a second one.
    expect(doiRow(p.versionId)).toMatchObject({ status: 'pending', doi, stale: 0 })
    expect(doily.deposits.size).toBe(1)
  })

  it('simulated: registered as soon as it is submitted', async () => {
    deps.registrar = new FakeDoily({ prefixes: ['10.21428'], mode: 'simulated' })
    const p = await accept('s1')
    await syncDois(deps)
    expect(doiRow(p.versionId).status).toBe('registered')
    expect(publicDoi(p.versionId)).toBe(doiRow(p.versionId).doi)
  })
})

describe('sending', () => {
  it('Doily unreachable: waits for the next sweep and still mints once', async () => {
    const p = await accept('s1')
    doily.failNext = new DoilyError('unavailable', 'Doily did not answer')
    expect(await syncDois(deps)).toEqual({ [p.versionId]: 'waiting' })
    expect(doiRow(p.versionId)).toMatchObject({ doi: null, stale: 1, status: 'pending' })

    expect(await syncDois(deps)).toEqual({ [p.versionId]: 'sent' })
    expect(doily.deposits.size).toBe(1)
  })

  it('submit lost after minting: the retry updates the minted deposit', async () => {
    const p = await accept('s1')
    // Mint answers, submit does not.
    const mint = doily.mint.bind(doily)
    doily.mint = async (...a) => {
      const d = await mint(...a)
      doily.failNext = new DoilyError('unavailable', 'gone')
      return d
    }
    expect(await syncDois(deps)).toEqual({ [p.versionId]: 'waiting' })
    const doi = doiRow(p.versionId).doi
    expect(doi).not.toBeNull()
    await syncDois(deps)
    expect(doiRow(p.versionId)).toMatchObject({ doi, stale: 0 })
    expect(doily.deposits.size).toBe(1)
  })

  it('mint answer lost: the retry sends the same request and key, and gets the same DOI', async () => {
    const p = await accept('s1')
    doily.loseNextAnswer = true
    expect(await syncDois(deps)).toEqual({ [p.versionId]: 'waiting' })
    expect(doiRow(p.versionId).doi).toBeNull()
    const minted = [...doily.deposits.values()][0]!

    // The metadata changes before the retry: the kept request still goes as it was.
    sqlite.prepare("UPDATE preprints SET publication_doi = '10.1037/abc0000123'").run()
    await markDoisStale(db, p.preprintId)
    expect(await syncDois(deps)).toEqual({ [p.versionId]: 'sent' })
    expect(doily.mintCalls).toEqual([p.versionId, p.versionId])
    expect(doily.deposits.size).toBe(1)
    expect(doiRow(p.versionId)).toMatchObject({ doi: minted.doi, stale: 1 })

    // …and the change follows as an update of that deposit, once it settles.
    await applyDeposit(deps, settle(p.versionId, 'registered'))
    expect(await syncDois(deps)).toEqual({ [p.versionId]: 'sent' })
    expect(doily.inputs.get(minted.id)!.relations).toContainEqual(
      expect.objectContaining({ relationshipType: 'isPreprintOf' }),
    )
  })

  it.each(['doi_check_unavailable', 'mint_failed', 'no_prefix', 'prefix_not_approved'])(
    '%s: not a failure, sent again later',
    async (code) => {
      const p = await accept('s1')
      doily.failNext = new DoilyError(code, code, 503)
      expect(await syncDois(deps)).toEqual({ [p.versionId]: 'waiting' })
      expect(doiRow(p.versionId)).toMatchObject({ status: 'pending', stale: 1 })
      expect(await syncDois(deps)).toEqual({ [p.versionId]: 'sent' })
    },
  )

  it('a refused mint is retried under a new key', async () => {
    const p = await accept('s1')
    doily.failNext = new DoilyError('invalid_input', 'title: required', 422)
    await syncDois(deps)
    await retryDoi(db, p.versionId)
    expect(await syncDois(deps)).toEqual({ [p.versionId]: 'sent' })
    expect(doily.mintCalls[0]).toBe(p.versionId)
    expect(doily.mintCalls[1]).toMatch(new RegExp(`^${p.versionId}:`))
  })

  it('a change made while sending is sent again', async () => {
    const p = await accept('s1')
    const submit = doily.submit.bind(doily)
    doily.submit = async (id) => {
      await markDoisStale(db, p.preprintId)
      return submit(id)
    }
    await syncDois(deps)
    expect(doiRow(p.versionId)).toMatchObject({ stale: 1 })
  })

  it('refused input: failed, no DOI', async () => {
    const p = await accept('s1')
    doily.failNext = new DoilyError('invalid_input', 'title: required', 422)
    expect(await syncDois(deps)).toEqual({ [p.versionId]: 'failed' })
    expect(doiRow(p.versionId)).toMatchObject({ doi: null, status: 'failed', stale: 0 })
    expect(events('doi_failed')).toHaveLength(1)
  })

  it('leaves a row another sweep is sending', async () => {
    const p = await accept('s1')
    sqlite.prepare("UPDATE version_dois SET claimed_at = datetime('now')").run()
    expect(await syncDois(deps)).toEqual({ [p.versionId]: 'busy' })
    expect(doily.deposits.size).toBe(0)
  })

  it('without Doily, nothing is sent and the DOI waits', async () => {
    const p = await accept('s1')
    expect(await syncDois({ ...deps, registrar: null })).toEqual({})
    expect(doiRow(p.versionId)).toMatchObject({ stale: 1, status: 'pending' })
  })
})

describe('versions and updates', () => {
  it('a new version names the earlier DOIs; a change while queued is sent once it settles', async () => {
    const v1 = await accept('s1')
    await syncDois(deps)
    await applyDeposit(deps, settle(v1.versionId, 'registered'))
    const doi1 = doiRow(v1.versionId).doi!

    const v2 = await accept('s2', { preprintId: v1.preprintId, version: 2 })
    await syncDois(deps)
    const dep2 = doiRow(v2.versionId).deposit_id!
    expect(doily.inputs.get(dep2)!.relations).toEqual([
      { relationshipType: 'isVersionOf', identifierType: 'doi', identifier: doi1 },
    ])

    // The authors add the journal article: both versions owe an update.
    sqlite.prepare("UPDATE preprints SET publication_doi = '10.1037/abc0000123'").run()
    expect(await markDoisStale(db, v1.preprintId)).toBe(2)
    expect(await syncDois(deps)).toEqual({ [v1.versionId]: 'sent', [v2.versionId]: 'waiting' })
    // v1 was registered and stays so while its update is with Crossref.
    expect(doiRow(v1.versionId)).toMatchObject({ status: 'registered', stale: 0 })
    expect(publicDoi(v1.versionId)).toBe(doi1)
    expect(events('doi_update_sent')).toHaveLength(1)

    // v2 was queued at Doily; once it settles, the change goes.
    const r = await applyDeposit(deps, settle(v2.versionId, 'registered'))
    expect(r).toEqual({ changed: true, resend: v1.preprintId })
    expect(await syncDois(deps, { preprintId: r.resend! })).toEqual({ [v2.versionId]: 'sent' })
    expect(doily.inputs.get(dep2)!.relations).toContainEqual({
      relationshipType: 'isPreprintOf',
      identifierType: 'doi',
      identifier: '10.1037/abc0000123',
    })
    expect(doiRow(v2.versionId).status).toBe('registered')
  })

  it('a refused update leaves the DOI registered', async () => {
    const p = await accept('s1')
    await syncDois(deps)
    await applyDeposit(deps, settle(p.versionId, 'registered'))
    await markDoisStale(db, p.preprintId)
    await syncDois(deps)
    await applyDeposit(deps, settle(p.versionId, 'failed', 'bad relation'))
    expect(doiRow(p.versionId)).toMatchObject({ status: 'registered', error: 'bad relation' })
    expect(publicDoi(p.versionId)).not.toBeNull()
    expect(events('doi_update_failed')).toHaveLength(1)
  })
})
