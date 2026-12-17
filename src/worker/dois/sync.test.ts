// @vitest-environment node
import type { DatabaseSync } from 'node:sqlite'

import { DoilyError } from '@knowledgefutures/sdk/doily'
import { memoryStorage } from '@knowledgefutures/sdk/storage/testing'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { createTestD1 } from '../../test/d1-sqlite'
import type { WorkerEnv } from '../env'
import { publishSubmission } from '../moderation/publish'
import { purgeRemoved } from '../moderation/removal'
import { restorePreprint, withdrawPreprint } from '../moderation/withdrawal'
import { setStorageForTests } from '../storage'
import { FakeDoily } from './fake'
import { doiHealth } from './health'
import { DEFAULT_DOI_SETTINGS, type DoiSettings } from './scheme'
import { doiStatus } from './status'
import {
  applyDeposit,
  checkDeposit,
  doiDeps,
  doiTrouble,
  markDoisStale,
  pollDois,
  registerAgain,
  requestBaseDoi,
  retryDoi,
  sendDoisSoon,
  sweepDois,
  syncDois,
  versionsWithoutRecord,
  type DoiDeps,
} from './sync'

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

/** Accept a submission, under the prefix the test's sender has. */
async function accept(id: string, o: { preprintId?: string; version?: number } = {}) {
  submission(id, o)
  const env = { DB: db, DOI_PREFIX: deps.settings?.prefix }
  return publishSubmission(env as unknown as WorkerEnv, id)
}

/** The row a preprint's base DOI is kept on. */
const base = (preprintId: string) => `base:${preprintId}`

const doiRow = (versionId: string) =>
  sqlite.prepare('SELECT * FROM version_dois WHERE version_id = ?').get(versionId) as {
    doi: string | null
    deposit_id: string | null
    status: string
    stale: number
    error: string | null
    mode: string | null
    deposit_status: string | null
    checked_at: string | null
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

/** What a sync did with the versions' DOIs, the base's left aside (its tests are below). */
const syncVersions = async (o: { preprintId?: string } = {}) =>
  Object.fromEntries(
    Object.entries(await syncDois(deps, o)).filter(([id]) => !id.startsWith('base:')),
  )

/** The deposits of version DOIs (`…_v<n>`), and the first creates' keys for versions. */
const versionDeposits = () => [...doily.deposits.values()].filter((d) => /_v\d+$/.test(d.doi))
const versionCalls = () => doily.createCalls.filter((k) => !k.startsWith('base:'))

/** Every deposit Doily holds for the preprint registered, and what that sends again sent. */
async function registerAll(preprintId: string) {
  for (let i = 0; i < 4; i++) {
    const rows = sqlite
      .prepare(
        "SELECT version_id FROM version_dois WHERE preprint_id = ? AND deposit_status = 'queued'",
      )
      .all(preprintId) as { version_id: string }[]
    if (!rows.length) return
    for (const r of rows) await applyDeposit(deps, settle(r.version_id, 'registered'))
    await syncDois(deps, { preprintId })
  }
}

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
    settings: DEFAULT_DOI_SETTINGS,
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

  it('names it under the prefix, submits, and waits for Crossref', async () => {
    const p = await accept('s1')
    expect(await syncVersions()).toEqual({ [p.versionId]: 'sent' })
    const row = doiRow(p.versionId)
    expect(row.doi).toBe(`10.21428/${p.preprintId}_v1`)
    expect(row).toMatchObject({ status: 'pending', stale: 0 })
    expect(publicDoi(p.versionId)).toBeNull()
    // The version's and the base's.
    expect(events('doi_requested')).toHaveLength(2)

    const input = doily.inputs.get(row.deposit_id!)!
    expect(input.url).toBe(`https://next.psyarxiv.org/preprint/${p.preprintId}/v1`)
    expect(input.contributors!.map((c) => c.orcidAuthenticated)).toEqual([true, undefined])
    expect(input.license?.url).toBe('https://creativecommons.org/licenses/by/4.0/')
  })
})

describe('outcomes', () => {
  it('registered live: the DOI goes public, once', async () => {
    doily.o.mode = 'live'
    const p = await accept('s1')
    await syncDois(deps)
    const queued = structuredClone(doily.deposits.get(doiRow(p.versionId).deposit_id!)!)
    const done = settle(p.versionId, 'registered')

    // The base went without it: it goes again naming it.
    expect(await applyDeposit(deps, done)).toEqual({ changed: true, resend: p.preprintId })
    expect(publicDoi(p.versionId)).toBe(done.doi)
    expect(doiRow(p.versionId)).toMatchObject({ status: 'registered', mode: 'live' })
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
    expect(await syncVersions()).toEqual({ [p.versionId]: 'sent' })
    // The same deposit and DOI, not a second one.
    expect(doiRow(p.versionId)).toMatchObject({ status: 'pending', doi, stale: 0 })
    expect(versionDeposits().length).toBe(1)
  })

  it('registered in test mode: on the row, never public', async () => {
    const p = await accept('s1')
    await syncDois(deps)
    expect(doiRow(p.versionId)).toMatchObject({ mode: 'test', deposit_status: 'queued' })
    await applyDeposit(deps, settle(p.versionId, 'registered'))
    expect(doiRow(p.versionId)).toMatchObject({ status: 'registered', mode: 'test' })
    expect(publicDoi(p.versionId)).toBeNull()
    // The record's "being registered" is settled, so it is cleared from the cache.
    expect(published).toEqual([p.preprintId])
    expect(events('doi_registered')).toHaveLength(1)
  })

  it('simulated: registered as soon as it is submitted, and not public', async () => {
    deps.registrar = new FakeDoily({ prefixes: ['10.21428'], mode: 'simulated' })
    const p = await accept('s1')
    await syncDois(deps)
    expect(doiRow(p.versionId)).toMatchObject({ status: 'registered', mode: 'simulated' })
    expect(publicDoi(p.versionId)).toBeNull()
  })

  it('a pending DOI that fails clears the cached record', async () => {
    const p = await accept('s1')
    await syncDois(deps)
    await applyDeposit(deps, settle(p.versionId, 'failed', 'refused'))
    expect(published).toEqual([p.preprintId])
  })
})

describe('asking Doily when no webhook comes', () => {
  const sentAgo = (versionId: string, seconds: number) =>
    sqlite
      .prepare(
        `UPDATE version_dois SET sent_at = datetime('now', ?), checked_at = NULL WHERE version_id = ?`,
      )
      .run(`-${seconds} seconds`, versionId)

  it('the poll settles a queued deposit sent a while ago', async () => {
    doily.o.mode = 'live'
    const p = await accept('s1')
    await syncDois(deps)
    doily.settle(doiRow(p.versionId).deposit_id!, 'registered')

    // Just sent: left alone.
    expect(await pollDois(deps)).toBe(0)
    sentAgo(p.versionId, 60)
    expect(await pollDois(deps)).toBe(1)
    expect(doiRow(p.versionId)).toMatchObject({
      status: 'registered',
      deposit_status: 'registered',
    })
    expect(publicDoi(p.versionId)).toBe(doiRow(p.versionId).doi)
    // Settled: out of the poll.
    expect(await pollDois(deps)).toBe(0)
    expect(doily.getCalls).toHaveLength(1)
  })

  it('asks about one deposit at most once per 15 seconds', async () => {
    const p = await accept('s1')
    await syncDois(deps)
    const row = { version_id: p.versionId, deposit_id: doiRow(p.versionId).deposit_id }
    // The send counts as asking.
    expect(await checkDeposit(deps, row)).toBeNull()
    sentAgo(p.versionId, 20)
    expect(await checkDeposit(deps, row)).toEqual({ changed: false, resend: null })
    expect(await checkDeposit(deps, row)).toBeNull()
    expect(doily.getCalls).toHaveLength(1)
    expect(doiRow(p.versionId).status).toBe('pending')
  })

  it('a deposit Doily has lost is refused, and "Send again" makes it afresh', async () => {
    const p = await accept('s1')
    await syncDois(deps)
    const lost = doiRow(p.versionId).doi!
    doily.deposits.clear()
    sentAgo(p.versionId, 60)
    await pollDois(deps)
    expect(doiRow(p.versionId)).toMatchObject({
      status: 'failed',
      doi: null,
      deposit_id: null,
      deposit_status: null,
      stale: 0,
    })
    expect(doiRow(p.versionId).error).toBe(
      `Doily has no record of the deposit of ${lost}. Send again to register it afresh.`,
    )
    expect(events('doi_failed')).toHaveLength(1)
    expect(published).toEqual([p.preprintId])
    expect(await pollDois(deps)).toBe(0)

    await retryDoi(db, p.versionId)
    expect(await syncVersions()).toEqual({ [p.versionId]: 'sent' })
    expect(doiRow(p.versionId)).toMatchObject({ status: 'pending', deposit_status: 'queued' })
    // The same name, deposited afresh.
    expect(doiRow(p.versionId).doi).toBe(lost)
    expect(versionCalls()).toHaveLength(2)
    expect(versionCalls()[1]).toMatch(new RegExp(`^${p.versionId}:`))
  })

  it('a registered DOI whose update Doily has lost keeps its DOI, and goes again', async () => {
    const p = await accept('s1')
    await syncDois(deps)
    await applyDeposit(deps, settle(p.versionId, 'registered'))
    const doi = doiRow(p.versionId).doi
    await markDoisStale(db, p.preprintId)
    await syncDois(deps)
    doily.deposits.clear()
    sentAgo(p.versionId, 60)
    await pollDois(deps)
    expect(doiRow(p.versionId)).toMatchObject({ status: 'registered', doi, stale: 0 })
    expect(events('doi_update_failed')).toHaveLength(1)

    await retryDoi(db, p.versionId)
    expect(await syncVersions()).toEqual({ [p.versionId]: 'sent' })
    expect(doily.find(doi!)).toBeDefined()
  })
})

describe('modes', () => {
  it('in test mode, a new version names the earlier test DOIs once they register', async () => {
    const v1 = await accept('s1')
    await syncDois(deps)
    const doi1 = doiRow(v1.versionId).doi!
    const v2 = await accept('s2', { preprintId: v1.preprintId, version: 2 })
    await syncDois(deps)
    const input = () => doily.inputs.get(doiRow(v2.versionId).deposit_id!)!
    // Still on their way: Crossref would refuse a relation to them.
    expect(input().relations ?? []).toEqual([])
    await registerAll(v1.preprintId)
    expect(input().relations).toEqual([
      {
        relationshipType: 'isVersionOf',
        identifierType: 'doi',
        identifier: doiRow(base(v1.preprintId)).doi,
      },
      { relationshipType: 'isVersionOf', identifierType: 'doi', identifier: doi1 },
    ])
  })

  it('a new version names earlier DOIs minted in the mode Doily runs in now', async () => {
    const v1 = await accept('s1')
    await syncDois(deps)
    await applyDeposit(deps, settle(v1.versionId, 'registered'))
    const doi1 = doiRow(v1.versionId).doi!

    // Live now: v1's test DOI is not a real one to name.
    doily.o.mode = 'live'
    const v2 = await accept('s2', { preprintId: v1.preprintId, version: 2 })
    await syncDois(deps)
    const input = doily.inputs.get(doiRow(v2.versionId).deposit_id!)!
    expect(input.relations ?? []).not.toContainEqual(expect.objectContaining({ identifier: doi1 }))
  })

  it('a test deposit is not updated once Doily runs live', async () => {
    const p = await accept('s1')
    await syncDois(deps)
    await applyDeposit(deps, settle(p.versionId, 'registered'))
    const before = structuredClone(doily.inputs.get(doiRow(p.versionId).deposit_id!))

    doily.o.mode = 'live'
    await markDoisStale(db, p.preprintId)
    expect(await syncVersions()).toEqual({ [p.versionId]: 'failed' })
    expect(doiRow(p.versionId)).toMatchObject({ status: 'registered', mode: 'test', stale: 0 })
    expect(doiRow(p.versionId).error).toMatch(/Register again/)
    expect(doily.inputs.get(doiRow(p.versionId).deposit_id!)).toEqual(before)
    expect(versionDeposits().length).toBe(1)
  })

  it('register again: a test DOI gives way to a live one', async () => {
    const p = await accept('s1')
    await syncDois(deps)
    await applyDeposit(deps, settle(p.versionId, 'registered'))
    const testDoi = doiRow(p.versionId).doi

    doily.o.mode = 'live'
    expect(await registerAgain(db, p.versionId)).toBe('reset')
    expect(doiRow(p.versionId)).toMatchObject({
      doi: null,
      status: 'pending',
      stale: 1,
      mode: null,
    })
    expect(await syncVersions()).toEqual({ [p.versionId]: 'sent' })
    expect(versionCalls()[1]).toMatch(new RegExp(`^${p.versionId}:`))
    await applyDeposit(deps, settle(p.versionId, 'registered'))
    expect(doiRow(p.versionId)).toMatchObject({ status: 'registered', mode: 'live' })
    // The same name, now a live deposit.
    expect(doiRow(p.versionId).doi).toBe(testDoi)
    expect(publicDoi(p.versionId)).toBe(doiRow(p.versionId).doi)

    // A live DOI stays.
    expect(await registerAgain(db, p.versionId)).toBe('live')
  })

  it('register again refuses a live DOI on its way, and a row being sent', async () => {
    doily.o.mode = 'live'
    const p = await accept('s1')
    await syncDois(deps)
    expect(await registerAgain(db, p.versionId)).toBe('live')

    const q = await accept('s2')
    sqlite
      .prepare("UPDATE version_dois SET claimed_at = datetime('now') WHERE version_id = ?")
      .run(q.versionId)
    expect(await registerAgain(db, q.versionId)).toBe('busy')
    expect(await registerAgain(db, 'nope')).toBe('missing')
  })
})

describe('sending', () => {
  it('Doily unreachable: waits for the next sweep and still makes one deposit', async () => {
    const p = await accept('s1')
    doily.failNext = new DoilyError('unavailable', 'Doily did not answer')
    expect(await syncVersions()).toEqual({ [p.versionId]: 'waiting' })
    expect(doiRow(p.versionId)).toMatchObject({ doi: null, stale: 1, status: 'pending' })

    expect(await syncVersions()).toEqual({ [p.versionId]: 'sent' })
    expect(versionDeposits().length).toBe(1)
  })

  it('submit lost after the create: the retry updates that deposit', async () => {
    const p = await accept('s1')
    // Mint answers, submit does not.
    const create = doily.create.bind(doily)
    doily.create = async (...a) => {
      const d = await create(...a)
      doily.failNext = new DoilyError('unavailable', 'gone')
      return d
    }
    expect(await syncVersions()).toEqual({ [p.versionId]: 'waiting' })
    const doi = doiRow(p.versionId).doi
    expect(doi).not.toBeNull()
    await syncDois(deps)
    expect(doiRow(p.versionId)).toMatchObject({ doi, stale: 0 })
    expect(versionDeposits().length).toBe(1)
  })

  it('create answer lost: the retry sends the same request and key, and gets the same DOI', async () => {
    const p = await accept('s1')
    doily.loseNextAnswer = true
    expect(await syncVersions()).toEqual({ [p.versionId]: 'waiting' })
    expect(doiRow(p.versionId).doi).toBeNull()
    const minted = versionDeposits()[0]!

    // The metadata changes before the retry: the kept request still goes as it was.
    sqlite.prepare("UPDATE preprints SET publication_doi = '10.1037/abc0000123'").run()
    await markDoisStale(db, p.preprintId)
    expect(await syncVersions()).toEqual({ [p.versionId]: 'sent' })
    expect(versionCalls()).toEqual([p.versionId, p.versionId])
    expect(versionDeposits().length).toBe(1)
    expect(doiRow(p.versionId)).toMatchObject({ doi: minted.doi, stale: 1 })

    // …and the change follows as an update of that deposit, once it settles.
    await applyDeposit(deps, settle(p.versionId, 'registered'))
    expect(await syncVersions()).toEqual({ [p.versionId]: 'sent' })
    expect(doily.inputs.get(minted.id)!.relations).toContainEqual(
      expect.objectContaining({ relationshipType: 'isPreprintOf' }),
    )
  })

  it.each(['doi_check_unavailable', 'unavailable', 'prefix_not_declared', 'prefix_not_approved'])(
    '%s: not a failure, sent again later',
    async (code) => {
      const p = await accept('s1')
      doily.failNext = new DoilyError(code, code, 503)
      expect(await syncVersions()).toEqual({ [p.versionId]: 'waiting' })
      expect(doiRow(p.versionId)).toMatchObject({ status: 'pending', stale: 1 })
      expect(await syncVersions()).toEqual({ [p.versionId]: 'sent' })
    },
  )

  it('a refused first create is retried under a new key', async () => {
    const p = await accept('s1')
    doily.failNext = new DoilyError('invalid_input', 'title: required', 422)
    await syncDois(deps)
    await retryDoi(db, p.versionId)
    expect(await syncVersions()).toEqual({ [p.versionId]: 'sent' })
    expect(versionCalls()[0]).toBe(p.versionId)
    expect(versionCalls()[1]).toMatch(new RegExp(`^${p.versionId}:`))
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
    expect(await syncVersions()).toEqual({ [p.versionId]: 'failed' })
    expect(doiRow(p.versionId)).toMatchObject({ doi: null, status: 'failed', stale: 0 })
    expect(events('doi_failed')).toHaveLength(1)
  })

  it('leaves a row another sweep is sending', async () => {
    const p = await accept('s1')
    sqlite.prepare("UPDATE version_dois SET claimed_at = datetime('now')").run()
    expect(await syncVersions()).toEqual({ [p.versionId]: 'busy' })
    expect(versionDeposits().length).toBe(0)
  })

  it('without Doily, nothing is sent and the DOI waits', async () => {
    const p = await accept('s1')
    expect(await syncDois({ ...deps, registrar: null })).toEqual({})
    expect(doiRow(p.versionId)).toMatchObject({ stale: 1, status: 'pending' })
  })
})

describe('versions and updates', () => {
  it('a new version names the earlier DOIs; a change while queued is sent once it settles', async () => {
    doily.o.mode = 'live'
    const v1 = await accept('s1')
    await syncDois(deps)
    await registerAll(v1.preprintId)
    const doi1 = doiRow(v1.versionId).doi!

    const v2 = await accept('s2', { preprintId: v1.preprintId, version: 2 })
    await syncDois(deps)
    const dep2 = doiRow(v2.versionId).deposit_id!
    expect(doily.inputs.get(dep2)!.relations).toEqual([
      {
        relationshipType: 'isVersionOf',
        identifierType: 'doi',
        identifier: `10.21428/${v1.preprintId}`,
      },
      { relationshipType: 'isVersionOf', identifierType: 'doi', identifier: doi1 },
    ])

    // The authors add the journal article: both versions, and the base, owe an update.
    sqlite.prepare("UPDATE preprints SET publication_doi = '10.1037/abc0000123'").run()
    const updates = events('doi_update_sent').length
    expect(await markDoisStale(db, v1.preprintId)).toBe(3)
    expect(await syncVersions()).toEqual({ [v1.versionId]: 'sent', [v2.versionId]: 'waiting' })
    // v1 was registered and stays so while its update is with Crossref.
    expect(doiRow(v1.versionId)).toMatchObject({ status: 'registered', stale: 0 })
    expect(publicDoi(v1.versionId)).toBe(doi1)
    expect(events('doi_update_sent')).toHaveLength(updates + 1)

    // v2 was queued at Doily; once it settles, the change goes.
    const r = await applyDeposit(deps, settle(v2.versionId, 'registered'))
    expect(r).toEqual({ changed: true, resend: v1.preprintId })
    expect(await syncVersions({ preprintId: r.resend! })).toEqual({ [v2.versionId]: 'sent' })
    expect(doily.inputs.get(dep2)!.relations).toContainEqual({
      relationshipType: 'isPreprintOf',
      identifierType: 'doi',
      identifier: '10.1037/abc0000123',
    })
    expect(doiRow(v2.versionId).status).toBe('registered')
  })

  it('a refused update leaves the DOI registered', async () => {
    doily.o.mode = 'live'
    const p = await accept('s1')
    await syncDois(deps)
    await applyDeposit(deps, settle(p.versionId, 'registered'))
    await markDoisStale(db, p.preprintId)
    await syncDois(deps)
    await applyDeposit(deps, settle(p.versionId, 'failed', 'bad relation'))
    expect(doiRow(p.versionId)).toMatchObject({ status: 'registered', error: 'bad relation' })
    expect(publicDoi(p.versionId)).not.toBeNull()
    expect(events('doi_update_failed')).toHaveLength(1)
    // Crossref keeps the old record: staff see it.
    expect(
      sqlite.prepare(`SELECT version_id FROM version_dois WHERE ${doiTrouble()}`).all(),
    ).toEqual([{ version_id: p.versionId }])
  })

  it('a version that registers late is added to the later versions sent without it', async () => {
    const v1 = await accept('s1')
    doily.failNext = new DoilyError('invalid_input', 'abstract: too long', 422)
    await syncDois(deps)
    expect(doiRow(v1.versionId).status).toBe('failed')
    await applyDeposit(deps, settle(base(v1.preprintId), 'registered'))
    const v2 = await accept('s2', { preprintId: v1.preprintId, version: 2 })
    await syncDois(deps)
    const dep2 = doiRow(v2.versionId).deposit_id!
    const baseOf = {
      relationshipType: 'isVersionOf',
      identifierType: 'doi',
      identifier: `10.21428/${v1.preprintId}`,
    }
    expect(doily.inputs.get(dep2)!.relations).toEqual([baseOf])
    await applyDeposit(deps, settle(v2.versionId, 'registered'))

    // v1 is fixed, sent again, and registers: v2 owes an update naming it.
    await retryDoi(db, v1.versionId)
    await syncDois(deps)
    const r = await applyDeposit(deps, settle(v1.versionId, 'registered'))
    expect(r).toEqual({ changed: true, resend: v1.preprintId })
    expect(doiRow(v2.versionId).stale).toBe(1)
    expect(await syncVersions({ preprintId: r.resend! })).toEqual({ [v2.versionId]: 'sent' })
    expect(doily.inputs.get(dep2)!.relations).toEqual([
      baseOf,
      {
        relationshipType: 'isVersionOf',
        identifierType: 'doi',
        identifier: doiRow(v1.versionId).doi,
      },
    ])
  })

  it('an update Doily refuses is listed, stays public, and goes again on "Send again"', async () => {
    doily.o.mode = 'live'
    const p = await accept('s1')
    await syncDois(deps)
    await applyDeposit(deps, settle(p.versionId, 'registered'))
    const doi = publicDoi(p.versionId)
    await markDoisStale(db, p.preprintId)
    doily.failNext = new DoilyError('invalid_input', 'relations[0]: not a DOI', 422)
    expect(await syncVersions()).toEqual({ [p.versionId]: 'failed' })
    expect(doiRow(p.versionId)).toMatchObject({ status: 'registered', stale: 0 })
    expect(publicDoi(p.versionId)).toBe(doi)
    const listed = () =>
      sqlite.prepare(`SELECT version_id FROM version_dois WHERE ${doiTrouble()}`).all()
    expect(listed()).toEqual([{ version_id: p.versionId }])

    await retryDoi(db, p.versionId)
    expect(await syncVersions()).toEqual({ [p.versionId]: 'sent' })
    expect(listed()).toEqual([])
  })
})

describe('the settings', () => {
  it('DOIs are named under DOI_PREFIX', async () => {
    deps.settings = { prefix: '10.31234' }
    deps.registrar = doily = new FakeDoily({ prefixes: ['10.31234'], mode: 'test' })
    const p = await accept('s1')
    await syncDois(deps)
    expect(doiRow(p.versionId).doi).toBe(`10.31234/${p.preprintId}_v1`)
    expect(doiRow(base(p.preprintId)).doi).toBe(`10.31234/${p.preprintId}`)
  })

  it('a wrong prefix stops DOIs, names the setting, and never fails a request', async () => {
    const env = { DB: db, APP_URL: 'http://localhost:4770', KF_DOILY_URL: 'memory://' }
    const wrong = { ...env, DOI_PREFIX: '10.31234/' } as unknown as WorkerEnv
    const d = doiDeps(wrong)
    expect(d).toMatchObject({ registrar: null, settings: null })
    expect(d.setup).toMatchObject({ kind: 'setup', code: 'bad_setting' })
    expect(d.setup!.detail).toMatch(/DOI_PREFIX/)

    const p = await accept('s1')
    const waiting: Promise<unknown>[] = []
    sendDoisSoon(wrong, { waitUntil: (w) => waiting.push(w) }, p.preprintId)
    await Promise.all(waiting)
    expect(doiRow(p.versionId)).toMatchObject({ doi: null, stale: 1, status: 'pending' })
    expect(await doiHealth(doiDeps(wrong))).toMatchObject({
      waiting: 2,
      problem: { title: 'A DOI setting is wrong' },
    })
  })
})

describe('a base DOI per preprint, and <base>_v<n> per version', () => {
  const SERIES: DoiSettings = { prefix: '10.31234' }
  beforeEach(() => {
    deps.settings = SERIES
    deps.registrar = doily = new FakeDoily({ prefixes: ['10.31234'], mode: 'test' })
  })

  const inputOf = (versionId: string) => doily.inputs.get(doiRow(versionId).deposit_id!)!
  const rowsOf = (preprintId: string) =>
    sqlite
      .prepare(
        'SELECT version_id, version, kind FROM version_dois WHERE preprint_id = ? ORDER BY version',
      )
      .all(preprintId)
  const baseDoiOf = (preprintId: string) =>
    (
      sqlite.prepare('SELECT base_doi FROM preprints WHERE id = ?').get(preprintId) as {
        base_doi: string | null
      }
    ).base_doi

  /** An imported OSF preprint: v1 from before OSF had version DOIs (its plain DOI), then v2. */
  function osfPreprint(v1Doi = '10.31234/osf.io/abcde') {
    sqlite
      .prepare(
        `INSERT INTO preprints (id, seq, title, state, current_version, source, license_id)
         VALUES ('abcde', 900, 'From OSF', 'published', 2, 'osf', 'cc-by')`,
      )
      .run()
    sqlite
      .prepare(
        `INSERT INTO preprint_versions (id, preprint_id, version, title, doi, osf_id, posted_at) VALUES
           ('osf-1', 'abcde', 1, 'From OSF', ?, 'abcde_v1', '2024-05-01 10:00:00'),
           ('osf-2', 'abcde', 2, 'From OSF, v2', '10.31234/osf.io/abcde_v2', 'abcde_v2', '2025-03-01 10:00:00')`,
      )
      .run(v1Doi)
  }

  const versionOf = (identifier: string) => ({
    relationshipType: 'isVersionOf',
    identifierType: 'doi',
    identifier,
  })
  const hasVersion = (identifier: string) => ({
    relationshipType: 'hasVersion',
    identifierType: 'doi',
    identifier,
  })

  it('a new preprint: <prefix>/<id> and <base>_v1, deposited together at accept', async () => {
    const v1 = await accept('s1')
    const id = v1.preprintId
    expect(rowsOf(id)).toEqual([
      { version_id: base(id), version: 0, kind: 'base' },
      { version_id: v1.versionId, version: 1, kind: 'version' },
    ])
    expect(await syncDois(deps)).toEqual({ [v1.versionId]: 'sent', [base(id)]: 'sent' })
    expect(doiRow(v1.versionId).doi).toBe(`10.31234/${id}_v1`)
    expect(doiRow(base(id)).doi).toBe(`10.31234/${id}`)

    // The base: the preprint's page, the version's metadata, no version number, v1 as hasVersion.
    const b = inputOf(base(id))
    expect(b).toMatchObject({
      url: `https://next.psyarxiv.org/preprint/${id}`,
      title: 'Title s1',
      itemNumber: id,
    })
    expect(b).not.toHaveProperty('version')
    // Neither names the other while both are on their way.
    expect(b.relations ?? []).toEqual([])
    expect(inputOf(v1.versionId).relations ?? []).toEqual([])
    expect(inputOf(v1.versionId).url).toBe(`https://next.psyarxiv.org/preprint/${id}/v1`)
    expect(events('doi_requested')).toHaveLength(2)

    // Once both register, each goes again naming the other.
    await applyDeposit(deps, settle(v1.versionId, 'registered'))
    expect(await applyDeposit(deps, settle(base(id), 'registered'))).toEqual({
      changed: true,
      resend: id,
    })
    expect(await syncDois(deps, { preprintId: id })).toEqual({
      [v1.versionId]: 'sent',
      [base(id)]: 'sent',
    })
    expect(inputOf(v1.versionId).relations).toEqual([versionOf(`10.31234/${id}`)])
    expect(inputOf(base(id)).relations).toEqual([hasVersion(`10.31234/${id}_v1`)])
  })

  it('the base waits for a version to register before naming it', async () => {
    const v1 = await accept('s1')
    const id = v1.preprintId
    await syncDois(deps)
    expect(inputOf(base(id)).relations ?? []).toEqual([])

    // Crossref takes the base without v1; v1 goes again once it registers, and so does the base.
    await applyDeposit(deps, settle(base(id), 'registered'))
    expect(doiRow(base(id)).stale).toBe(0)
    await applyDeposit(deps, settle(v1.versionId, 'registered'))
    expect(doiRow(base(id)).stale).toBe(1)
    expect(await syncDois(deps, { preprintId: id })).toEqual({
      [v1.versionId]: 'sent',
      [base(id)]: 'sent',
    })
    expect(inputOf(base(id)).relations).toEqual([hasVersion(`10.31234/${id}_v1`)])
  })

  it('a new version names the base and the one before; the base goes again with it as latest', async () => {
    const v1 = await accept('s1')
    const id = v1.preprintId
    await syncDois(deps)
    await registerAll(id)
    const v2 = await accept('s2', { preprintId: id, version: 2 })
    // The base is owed again; v1 is not.
    expect(doiRow(base(id)).stale).toBe(1)
    expect(doiRow(v1.versionId).stale).toBe(0)
    expect(await syncDois(deps)).toEqual({ [v2.versionId]: 'sent', [base(id)]: 'sent' })
    expect(inputOf(v2.versionId).relations).toEqual([
      versionOf(`10.31234/${id}`),
      versionOf(`10.31234/${id}_v1`),
    ])
    expect(inputOf(base(id))).toMatchObject({ title: 'Title s2' })
    // v2 is added once it registers.
    expect(inputOf(base(id)).relations).toEqual([hasVersion(`10.31234/${id}_v1`)])
    await registerAll(id)
    expect(inputOf(base(id)).relations).toEqual([
      hasVersion(`10.31234/${id}_v1`),
      hasVersion(`10.31234/${id}_v2`),
    ])

    // v3 names v2, not v1.
    const v3 = await accept('s3', { preprintId: id, version: 3 })
    await syncDois(deps)
    expect(doiRow(v3.versionId).doi).toBe(`10.31234/${id}_v3`)
    expect(inputOf(v3.versionId).relations).toEqual([
      versionOf(`10.31234/${id}`),
      versionOf(`10.31234/${id}_v2`),
    ])
  })

  it('a version that registers late is added to the base and the next version', async () => {
    const v1 = await accept('s1')
    const id = v1.preprintId
    await syncDois(deps)
    const v2 = await accept('s2', { preprintId: id, version: 2 })
    await syncDois(deps)
    await applyDeposit(deps, settle(base(id), 'registered'))
    await applyDeposit(deps, settle(v2.versionId, 'registered'))
    await syncDois(deps, { preprintId: id })
    await registerAll(id)
    // All link up in the end.
    expect(inputOf(v2.versionId).relations).toEqual([
      versionOf(`10.31234/${id}`),
      versionOf(`10.31234/${id}_v1`),
    ])
    expect(inputOf(base(id)).relations).toEqual([
      hasVersion(`10.31234/${id}_v1`),
      hasVersion(`10.31234/${id}_v2`),
    ])
    expect(doiRow(base(id))).toMatchObject({ status: 'registered', stale: 0 })
  })

  /** The import's record of an OSF version (tools/osf/build.mjs): its own authors and license. */
  function osfRecord(versionId: string) {
    sqlite
      .prepare(`UPDATE preprint_versions SET license_id = 'cc-by', language = 'en' WHERE id = ?`)
      .run(versionId)
    sqlite
      .prepare(
        `INSERT INTO version_authors (version_id, position, person_id, name)
         VALUES (?, 0, 'osf:p1', 'Grace Hopper')`,
      )
      .run(versionId)
  }

  it('an OSF preprint from before version DOIs: its plain DOI becomes the base, and v1 is left as it is', async () => {
    doily.o.mode = 'live'
    osfPreprint()
    const v3 = await accept('s3', { preprintId: 'abcde', version: 3 })
    // v2 has its own _v2 from OSF. v1's DOI is the plain one, but v1 has no record of its own
    // (imported before each version had one): a `_v1` would carry v3's authors, so none is made.
    expect(rowsOf('abcde')).toEqual([
      { version_id: 'base:abcde', version: 0, kind: 'base' },
      { version_id: v3.versionId, version: 3, kind: 'version' },
    ])
    expect(await syncDois(deps)).toEqual({ [v3.versionId]: 'sent', 'base:abcde': 'sent' })
    // Staff are told why v1 has none.
    expect(await versionsWithoutRecord(db, { DOI_PREFIX: deps.settings!.prefix }, 'abcde')).toEqual(
      [1],
    )
    expect(doiRow(v3.versionId).doi).toBe('10.31234/osf.io/abcde_v3')
    expect(doiRow('base:abcde').doi).toBe('10.31234/osf.io/abcde')
    await registerAll('abcde')
    // The base lists the versions with DOIs of their own; v1's plain DOI is the base's now.
    expect(inputOf('base:abcde').relations).toEqual([
      hasVersion('10.31234/osf.io/abcde_v2'),
      hasVersion('10.31234/osf.io/abcde_v3'),
    ])
    expect(publicDoi('osf-1')).toBe('10.31234/osf.io/abcde')
    expect(baseDoiOf('abcde')).toBe('10.31234/osf.io/abcde')
    expect(inputOf(v3.versionId).relations).toEqual([
      versionOf('10.31234/osf.io/abcde'),
      versionOf('10.31234/osf.io/abcde_v2'),
    ])
  })

  it('a version that already names the DOI is left alone when it registers', async () => {
    doily.o.mode = 'live'
    osfPreprint()
    sqlite.exec(`DELETE FROM preprint_versions WHERE id = 'osf-2';
      UPDATE preprints SET current_version = 1 WHERE id = 'abcde'`)
    const v2 = await accept('s2', { preprintId: 'abcde', version: 2 })
    await syncDois(deps)
    // v2 names v1's plain DOI, which the base takes.
    expect(inputOf(v2.versionId).relations).toEqual([versionOf('10.31234/osf.io/abcde')])
    expect(await applyDeposit(deps, settle('base:abcde', 'registered'))).toEqual({
      changed: true,
      resend: null,
    })
    expect(doiRow(v2.versionId).stale).toBe(0)
  })

  it('once the import gives v1 a record of its own, v1 gets _v1 from it', async () => {
    doily.o.mode = 'live'
    osfPreprint()
    osfRecord('osf-1')
    const v3 = await accept('s3', { preprintId: 'abcde', version: 3 })
    expect(rowsOf('abcde')).toEqual([
      { version_id: 'base:abcde', version: 0, kind: 'base' },
      { version_id: 'osf-1', version: 1, kind: 'version' },
      { version_id: v3.versionId, version: 3, kind: 'version' },
    ])
    expect(await syncDois(deps)).toEqual({
      'osf-1': 'sent',
      [v3.versionId]: 'sent',
      'base:abcde': 'sent',
    })
    expect(doiRow('osf-1').doi).toBe('10.31234/osf.io/abcde_v1')
    expect(await versionsWithoutRecord(db, { DOI_PREFIX: deps.settings!.prefix }, 'abcde')).toEqual(
      [],
    )
    // v1's record is its own: its title and its authors, not v3's.
    expect(inputOf('osf-1')).toMatchObject({
      url: 'https://next.psyarxiv.org/preprint/abcde/v1',
      title: 'From OSF',
      itemNumber: 'osf.io/abcde_v1',
      version: '1',
      postedDate: '2024-05-01',
      contributors: [{ kind: 'person', givenName: 'Grace', familyName: 'Hopper', role: 'author' }],
    })
    // The new _v1 and v3 are named once they register.
    expect(inputOf('base:abcde').relations).toEqual([hasVersion('10.31234/osf.io/abcde_v2')])
    // Until it registers, v1's page keeps the plain DOI; then its own.
    expect(publicDoi('osf-1')).toBe('10.31234/osf.io/abcde')
    await registerAll('abcde')
    expect(inputOf('base:abcde').relations).toEqual([
      hasVersion('10.31234/osf.io/abcde_v1'),
      hasVersion('10.31234/osf.io/abcde_v2'),
      hasVersion('10.31234/osf.io/abcde_v3'),
    ])
    expect(publicDoi('osf-1')).toBe('10.31234/osf.io/abcde_v1')
    expect(inputOf('osf-1').relations).toEqual([versionOf('10.31234/osf.io/abcde')])
    expect(published).toContain('abcde')
  })

  it('a row asked for before that rule, for a version with no record, is dropped unsent', async () => {
    osfPreprint()
    sqlite
      .prepare(
        `INSERT INTO version_dois (version_id, preprint_id, version) VALUES ('osf-1', 'abcde', 1)`,
      )
      .run()
    expect(await syncDois(deps)).toEqual({ 'osf-1': 'skipped' })
    expect(rowsOf('abcde')).toEqual([])
    expect(doily.createCalls).toEqual([])
  })

  it('an OSF preprint whose versions have _v<n> DOIs gets a base and no new version DOIs', async () => {
    osfPreprint('10.31234/osf.io/abcde_v1')
    const v3 = await accept('s3', { preprintId: 'abcde', version: 3 })
    expect(rowsOf('abcde')).toEqual([
      { version_id: 'base:abcde', version: 0, kind: 'base' },
      { version_id: v3.versionId, version: 3, kind: 'version' },
    ])
    await syncDois(deps)
    await registerAll('abcde')
    expect(inputOf('base:abcde').relations).toEqual([
      hasVersion('10.31234/osf.io/abcde_v1'),
      hasVersion('10.31234/osf.io/abcde_v2'),
      hasVersion('10.31234/osf.io/abcde_v3'),
    ])
  })

  it('an edit asks for the base once, and sends it again each time after', async () => {
    osfPreprint()
    osfRecord('osf-1')
    const env = { DOI_PREFIX: '10.31234' }
    const edit = async () => {
      await db.batch(requestBaseDoi(db, env, { preprintId: 'abcde', fromOsf: true }))
      return markDoisStale(db, 'abcde')
    }
    expect(await edit()).toBe(2)
    expect(rowsOf('abcde')).toEqual([
      { version_id: 'base:abcde', version: 0, kind: 'base' },
      { version_id: 'osf-1', version: 1, kind: 'version' },
    ])
    await syncDois(deps)
    await registerAll('abcde')
    expect(doiRow('base:abcde')).toMatchObject({ status: 'registered', stale: 0 })
    // A second edit makes no new rows and sends both again.
    expect(await edit()).toBe(2)
    expect(rowsOf('abcde')).toHaveLength(2)
    expect(doiRow('base:abcde').stale).toBe(1)
    // Nothing is asked for under a wrong prefix, which sends nothing anyway.
    expect(
      requestBaseDoi(db, { DOI_PREFIX: '10.31234/' }, { preprintId: 'x', fromOsf: false }),
    ).toEqual([])
  })

  it('no base is asked for, or bulk-made, for preprints nobody touches', async () => {
    osfPreprint()
    await sweepDois(
      {
        DB: db,
        APP_URL: 'http://localhost:4770',
        KF_DOILY_URL: 'memory://doily/?prefixes=10.31234',
        DOI_PREFIX: '10.31234',
      } as unknown as WorkerEnv,
      new Date('2026-11-25T10:05:00Z'),
    )
    expect(rowsOf('abcde')).toEqual([])
  })

  it('withdrawn: the base goes again marked withdrawn, with the latest title as it reads', async () => {
    const v1 = await accept('s1')
    const id = v1.preprintId
    await syncDois(deps)
    await registerAll(id)
    await withdrawPreprint(db, id, 'An error in the analysis.')
    await syncDois(deps)
    expect(inputOf(base(id))).toMatchObject({
      url: `https://next.psyarxiv.org/preprint/${id}`,
      title: 'Withdrawn: Title s1',
      status: { type: 'withdrawn', description: 'An error in the analysis.' },
    })
  })

  it("the base's state reaches the status endpoint, Staff → DOIs, Send again and the webhook", async () => {
    doily.o.mode = 'live'
    const v1 = await accept('s1')
    const id = v1.preprintId
    doily.crossref.add(`10.31234/${id}`)
    expect(await syncDois(deps)).toEqual({ [v1.versionId]: 'sent', [base(id)]: 'failed' })
    expect(doiRow(base(id))).toMatchObject({ status: 'failed', doi: null })
    expect(doiRow(base(id)).error).toMatch(/already registered with Crossref/)
    expect(
      sqlite.prepare(`SELECT version_id FROM version_dois WHERE ${doiTrouble()}`).all(),
    ).toEqual([{ version_id: base(id) }])
    const status = await doiStatus({ APP_URL: deps.appUrl }, deps, { waitUntil: () => {} }, id)
    expect(status.base).toEqual({ version: 0, state: 'failed', doi: null, test: false })
    expect(status.versions.map((v) => v.version)).toEqual([1])

    doily.crossref.clear()
    expect(await retryDoi(db, base(id))).toBe(true)
    expect(await syncDois(deps)).toEqual({ [base(id)]: 'sent' })
    // Doily's event for it, as the webhook carries it: registered, and live, so on the preprint.
    const done = settle(base(id), 'registered')
    await applyDeposit(deps, done)
    expect(doiRow(base(id)).status).toBe('registered')
    expect(baseDoiOf(id)).toBe(`10.31234/${id}`)
    expect(events('doi_registered')).toHaveLength(1)
  })

  it('answer lost: the retry sends the same request and key, and gets the same deposit', async () => {
    const p = await accept('s1')
    doily.loseNextAnswer = true
    expect(await syncDois(deps)).toEqual({ [p.versionId]: 'waiting', [base(p.preprintId)]: 'sent' })
    expect(doiRow(p.versionId).doi).toBeNull()
    const made = doily.find(`10.31234/${p.preprintId}_v1`)!

    // A change before the retry goes after it, as an update: the kept request is resent as it was.
    sqlite.prepare("UPDATE preprints SET publication_doi = '10.1037/abc0000123'").run()
    await markDoisStale(db, p.preprintId)
    expect((await syncDois(deps))[p.versionId]).toBe('sent')
    expect(doily.createCalls.filter((k) => k === p.versionId)).toHaveLength(2)
    expect(doiRow(p.versionId)).toMatchObject({ doi: made.doi, deposit_id: made.id, stale: 1 })
  })

  it('a create under a new key finds the deposit Doily holds, and makes no second', async () => {
    const p = await accept('s1')
    await syncDois(deps)
    await applyDeposit(deps, settle(p.versionId, 'registered'))
    const first = doiRow(p.versionId)
    const deposits = doily.deposits.size

    expect(await registerAgain(db, p.versionId)).toBe('reset')
    expect((await syncDois(deps))[p.versionId]).toBe('sent')
    expect(doily.createCalls.at(-1)).toMatch(new RegExp(`^${p.versionId}:`))
    expect(doiRow(p.versionId)).toMatchObject({ doi: first.doi, deposit_id: first.deposit_id })
    expect(doily.deposits.size).toBe(deposits)
  })

  it('refused when Crossref has the DOI from someone else: listed, not retried', async () => {
    doily.o.mode = 'live'
    osfPreprint('10.31234/osf.io/abcde_v1')
    doily.crossref.add('10.31234/osf.io/abcde_v3')
    const p = await accept('s3', { preprintId: 'abcde', version: 3 })
    expect((await syncDois(deps))[p.versionId]).toBe('failed')
    expect(doiRow(p.versionId)).toMatchObject({ doi: null, status: 'failed', stale: 0 })
    expect(doiRow(p.versionId).error).toMatch(/already registered with Crossref/)
    expect(JSON.parse((events('doi_failed')[0] as { data: string }).data)).toMatchObject({
      doi: '10.31234/osf.io/abcde_v3',
    })
    // Under Staff → DOIs, and left alone by the sweep.
    const trouble = sqlite.prepare(`SELECT version_id FROM version_dois WHERE ${doiTrouble()}`)
    expect(trouble.all()).toEqual([{ version_id: p.versionId }])
    expect(await syncDois(deps)).toEqual({})

    // Sent again once Doily may take it (KF imported the DOI into Doily, say).
    doily.crossref.clear()
    await retryDoi(db, p.versionId)
    expect(await syncDois(deps)).toEqual({ [p.versionId]: 'sent' })
    expect(doiRow(p.versionId)).toMatchObject({
      doi: '10.31234/osf.io/abcde_v3',
      status: 'pending',
    })
  })

  it('refused at submit: failed with its draft, and sent again as an update of it', async () => {
    doily.o.mode = 'live'
    const p = await accept('s1')
    const named = `10.31234/${p.preprintId}_v1`
    // Crossref gains the DOI between the draft and the submit.
    const create = doily.create.bind(doily)
    doily.create = async (...a) => {
      const d = await create(...a)
      if (d.doi === named) doily.crossref.add(named)
      return d
    }
    expect((await syncDois(deps))[p.versionId]).toBe('failed')
    expect(doiRow(p.versionId)).toMatchObject({ doi: named, status: 'failed', stale: 0 })
    expect(doiRow(p.versionId).error).toMatch(/already registered with Crossref/)

    await retryDoi(db, p.versionId)
    expect(await syncDois(deps)).toEqual({ [p.versionId]: 'failed' })
    doily.crossref.clear()
    await retryDoi(db, p.versionId)
    expect(await syncDois(deps)).toEqual({ [p.versionId]: 'sent' })
    expect(doiRow(p.versionId)).toMatchObject({ doi: named, status: 'pending', stale: 0 })
  })

  it('a named DOI under a prefix Doily is not set up for waits, as minting there does', async () => {
    deps.registrar = doily = new FakeDoily({ prefixes: ['10.21428'], mode: 'test' })
    const p = await accept('s1')
    expect(await syncDois(deps)).toEqual({
      [p.versionId]: 'waiting',
      [base(p.preprintId)]: 'waiting',
    })
    expect(doiRow(p.versionId)).toMatchObject({ doi: null, status: 'pending', stale: 1 })
    expect(doiRow(p.versionId).error).toMatch(/under no declared prefix/)
  })
})

describe('withdrawn preprints', () => {
  /** Two versions, both registered. */
  async function twoVersions() {
    const v1 = await accept('s1')
    await syncDois(deps)
    await applyDeposit(deps, settle(v1.versionId, 'registered'))
    const v2 = await accept('s2', { preprintId: v1.preprintId, version: 2 })
    await syncDois(deps)
    await applyDeposit(deps, settle(v2.versionId, 'registered'))
    return [v1, v2] as const
  }
  const inputOf = (versionId: string) => doily.inputs.get(doiRow(versionId).deposit_id!)!

  it('every version is sent again, marked withdrawn, with the reason and the date', async () => {
    const [v1, v2] = await twoVersions()
    await withdrawPreprint(db, v1.preprintId, 'The authors found an error in the analysis.')
    expect(doiRow(v1.versionId).stale).toBe(1)
    expect(await syncVersions()).toEqual({ [v1.versionId]: 'sent', [v2.versionId]: 'sent' })
    for (const [v, n] of [
      [v1, 1],
      [v2, 2],
    ] as const) {
      const input = inputOf(v.versionId)
      expect(input.title).toBe(`Withdrawn: Title s${n}`)
      expect(input.version).toBe(String(n))
      expect(input.status).toEqual({
        type: 'withdrawn',
        date: new Date().toISOString().slice(0, 10),
        description: 'The authors found an error in the analysis.',
      })
      // The rest of the record stays as it was.
      expect(input.contributors).toHaveLength(2)
      expect(input.abstract).toBe('An abstract.')
    }
    expect(events('doi_update_sent').map((e) => JSON.parse((e as { data: string }).data))).toEqual([
      expect.objectContaining({ version: 1, status: 'withdrawn' }),
      expect.objectContaining({ version: 2, status: 'withdrawn' }),
    ])
    // Still registered, and public, while Crossref takes the update.
    expect(doiRow(v1.versionId).status).toBe('registered')
  })

  it('a withdrawal made while Doily is down goes once it is back', async () => {
    const [v1, v2] = await twoVersions()
    await withdrawPreprint(db, v1.preprintId, 'Withdrawn by the authors.')
    doily.failNext = new DoilyError('unavailable', 'Doily did not answer: fetch failed')
    expect(await syncDois(deps)).toMatchObject({ [v1.versionId]: 'waiting' })
    expect(doiRow(v1.versionId)).toMatchObject({ stale: 1, status: 'registered' })
    expect(inputOf(v1.versionId).status).toBeUndefined()

    // The next sweep, Doily back.
    expect(await syncVersions()).toEqual({ [v1.versionId]: 'sent' })
    expect(inputOf(v1.versionId).status).toMatchObject({ type: 'withdrawn' })
    expect(inputOf(v2.versionId).status).toMatchObject({ type: 'withdrawn' })
    expect(doiRow(v1.versionId).stale).toBe(0)
  })
})

describe('withdrawn with the files removed, purged, and restored', () => {
  const env = () => ({ DB: db }) as unknown as WorkerEnv
  setStorageForTests(memoryStorage())
  afterAll(() => setStorageForTests(undefined))
  const trouble = () =>
    sqlite.prepare(`SELECT version_id FROM version_dois WHERE ${doiTrouble()}`).all()

  const inputOf = (versionId: string) => doily.inputs.get(doiRow(versionId).deposit_id!)!
  const withdrawRemoving = (id: string, reason: string) => withdrawPreprint(db, id, reason, 'legal')

  it('files removed or not, Crossref gets the same withdrawn record', async () => {
    const v1 = await accept('s1')
    await syncDois(deps)
    await applyDeposit(deps, settle(v1.versionId, 'registered'))
    await withdrawRemoving(v1.preprintId, 'Withdrawn for legal reasons')
    expect(await syncVersions()).toEqual({ [v1.versionId]: 'sent' })
    expect(inputOf(v1.versionId)).toMatchObject({
      title: 'Withdrawn: Title s1',
      status: { type: 'withdrawn', description: 'Withdrawn for legal reasons' },
    })
    expect(inputOf(v1.versionId).contributors).toHaveLength(2)
    expect(events('doi_update_sent').at(-1)).toMatchObject({
      data: expect.stringContaining('"status":"withdrawn"'),
    })
  })

  it('a purged DOI never registered gets nothing, and "Send again" says so', async () => {
    const p = await accept('s1')
    sqlite
      .prepare(
        "UPDATE version_dois SET created_at = datetime('now', '-2 hours') WHERE version_id = ?",
      )
      .run(p.versionId)
    expect(trouble()).toEqual([{ version_id: p.versionId }])
    await withdrawRemoving(p.preprintId, 'A legal takedown')
    await purgeRemoved(env(), { id: p.preprintId })
    expect(await syncVersions()).toEqual({})
    expect(doily.createCalls).toEqual([])
    expect(trouble()).toEqual([])
    expect(await retryDoi(db, p.versionId)).toBe(false)
    expect(await registerAgain(db, p.versionId)).toBe('purged')
    expect(await syncVersions()).toEqual({})
  })

  it('a deposit queued at the purge gets the reduced record once it settles', async () => {
    const p = await accept('s1')
    await syncDois(deps)
    expect(doiRow(p.versionId)).toMatchObject({ status: 'pending', deposit_status: 'queued' })
    await withdrawRemoving(p.preprintId, 'A legal takedown')
    await purgeRemoved(env(), { id: p.preprintId })
    expect(await syncVersions()).toEqual({ [p.versionId]: 'waiting' })
    const r = await applyDeposit(deps, settle(p.versionId, 'registered'))
    expect(r.resend).toBe(p.preprintId)
    expect(await syncVersions({ preprintId: p.preprintId })).toEqual({ [p.versionId]: 'sent' })
    expect(inputOf(p.versionId)).toMatchObject({
      title: 'Withdrawn preprint',
      status: { type: 'withdrawn' },
    })
    expect(inputOf(p.versionId)).not.toHaveProperty('contributors')
  })

  it('a purge sends nothing; "Send again" after it sends the reduced record', async () => {
    const p = await accept('s1')
    await syncDois(deps)
    await applyDeposit(deps, settle(p.versionId, 'registered'))
    await withdrawRemoving(p.preprintId, 'A legal takedown')
    await syncDois(deps)
    await applyDeposit(deps, settle(p.versionId, 'registered'))
    const sends = doily.inputs.size

    expect((await purgeRemoved(env(), { id: p.preprintId })).preprints).toEqual([p.preprintId])
    expect(doiRow(p.versionId)).toMatchObject({ status: 'registered', stale: 0 })
    expect(await syncVersions()).toEqual({})

    expect(await retryDoi(db, p.versionId)).toBe(true)
    expect(await syncVersions()).toEqual({ [p.versionId]: 'sent' })
    expect(doily.inputs.size).toBe(sends)
    expect(inputOf(p.versionId)).toMatchObject({
      title: 'Withdrawn preprint',
      status: { type: 'withdrawn', description: 'A legal takedown' },
    })
    expect(inputOf(p.versionId)).not.toHaveProperty('abstract')
    expect(inputOf(p.versionId)).not.toHaveProperty('contributors')
  })

  it('a purge clears the copy of the first deposit and the error text', async () => {
    const p = await accept('s1')
    doily.failNext = new DoilyError('invalid_input', 'title: "Title s1" is too short', 422)
    await syncDois(deps)
    const kept = () =>
      sqlite
        .prepare('SELECT mint_request, error, error_code FROM version_dois WHERE version_id = ?')
        .get(p.versionId) as {
        mint_request: string | null
        error: string | null
        error_code: string | null
      }
    expect(kept().mint_request).toContain('Title s1')
    expect(kept().error).toContain('Title s1')

    await withdrawRemoving(p.preprintId, 'A legal takedown')
    await purgeRemoved(env(), { id: p.preprintId })
    expect(kept()).toEqual({ mint_request: null, error: null, error_code: 'invalid_input' })
  })

  it('a restore sends the records again without the withdrawn status', async () => {
    const p = await accept('s1')
    await syncDois(deps)
    await applyDeposit(deps, settle(p.versionId, 'registered'))
    await withdrawRemoving(p.preprintId, 'Withdrawn in error')
    sqlite
      .prepare(
        `INSERT INTO events (id, entity_type, entity_id, kind, from_state, to_state)
         VALUES ('ev-w', 'preprint', ?, 'withdrawn', 'published', 'withdrawn')`,
      )
      .run(p.preprintId)
    await syncDois(deps)
    await applyDeposit(deps, settle(p.versionId, 'registered'))
    expect(inputOf(p.versionId).status).toMatchObject({ type: 'withdrawn' })

    expect(await restorePreprint(db, p.preprintId)).toBe(true)
    expect(await syncVersions()).toEqual({ [p.versionId]: 'sent' })
    expect(inputOf(p.versionId).title).toBe('Title s1')
    expect(inputOf(p.versionId)).not.toHaveProperty('status')
    expect(inputOf(p.versionId).contributors).toHaveLength(2)
  })
})

describe('trouble staff can see', () => {
  const trouble = () =>
    sqlite.prepare(`SELECT version_id FROM version_dois WHERE ${doiTrouble()}`).all()
  const errorOf = (versionId: string) =>
    sqlite
      .prepare('SELECT error, error_code, error_at FROM version_dois WHERE version_id = ?')
      .get(versionId) as {
      error: string | null
      error_code: string | null
      error_at: string | null
    }

  it('a setup error keeps the DOI waiting, listed at once with its code and time', async () => {
    const p = await accept('s1')
    doily.failNext = new DoilyError('mode_not_approved', 'Mode test waits for approval', 403)
    expect(await syncVersions()).toEqual({ [p.versionId]: 'waiting' })
    expect(doiRow(p.versionId)).toMatchObject({ status: 'pending', stale: 1 })
    expect(errorOf(p.versionId)).toMatchObject({
      error: 'Mode test waits for approval',
      error_code: 'mode_not_approved',
      error_at: expect.any(String),
    })
    expect(trouble()).toEqual([{ version_id: p.versionId }])

    const health = await doiHealth(deps)
    expect(health).toMatchObject({
      waiting: 1,
      problem: { kind: 'setup', code: 'mode_not_approved', title: expect.any(String) },
    })
    expect(health.problem?.detail).toBe('Mode test waits for approval')

    // Sent once it is approved: the error goes, and so does the banner.
    expect(await syncVersions()).toEqual({ [p.versionId]: 'sent' })
    expect(errorOf(p.versionId)).toEqual({ error: null, error_code: null, error_at: null })
    expect(trouble()).toEqual([])
    expect(await doiHealth(deps)).toEqual({ problem: null, waiting: 0, testMode: 'test' })
  })

  it("an update that waits for Doily's mode says so", async () => {
    const p = await accept('s1')
    await syncDois(deps)
    await applyDeposit(deps, settle(p.versionId, 'registered'))
    await markDoisStale(db, p.preprintId)
    vi.spyOn(doily, 'mode').mockResolvedValue(null)
    expect(await syncVersions()).toEqual({ [p.versionId]: 'waiting' })
    expect(errorOf(p.versionId).error_code).toBe('mode_unknown')
    // The base waits for the same reason.
    expect(trouble()).toEqual(
      expect.arrayContaining([{ version_id: p.versionId }, { version_id: base(p.preprintId) }]),
    )
  })

  it('Doily unreachable: a connection problem, tried again', async () => {
    const p = await accept('s1')
    doily.failNext = new DoilyError('unavailable', 'Doily did not answer: fetch failed')
    await syncDois(deps)
    expect((await doiHealth(deps)).problem).toMatchObject({
      kind: 'connection',
      title: 'Doily cannot be reached',
    })
    expect(doiRow(p.versionId).stale).toBe(1)
  })

  it('invalid_body will not fix itself: refused', async () => {
    const p = await accept('s1')
    doily.failNext = new DoilyError('invalid_body', 'idempotencyKey: too long', 422)
    expect(await syncVersions()).toEqual({ [p.versionId]: 'failed' })
    expect(doiRow(p.versionId)).toMatchObject({ status: 'failed', stale: 0 })
    expect(errorOf(p.versionId).error_code).toBe('invalid_body')
    expect((await doiHealth(deps)).problem).toBeNull()
  })

  it('a record problem shows on its row, without a banner', async () => {
    const p = await accept('s1')
    sqlite.prepare('DELETE FROM preprint_versions WHERE id = ?').run(p.versionId)
    await syncDois(deps)
    expect(errorOf(p.versionId).error).toMatch(/The version is gone/)
    // The base carries that version, so it waits too.
    expect(trouble()).toEqual(
      expect.arrayContaining([{ version_id: p.versionId }, { version_id: base(p.preprintId) }]),
    )
    expect(await doiHealth(deps)).toMatchObject({ problem: null, waiting: 2 })
  })

  it('a public site whose Doily project is not live makes test DOIs, and says so plainly', async () => {
    expect((await doiHealth(deps)).testMode).toBe('test')
    doily.o.mode = 'simulated'
    expect((await doiHealth(deps)).testMode).toBe('simulated')
    doily.o.mode = 'live'
    expect(await doiHealth(deps)).toEqual({ problem: null, waiting: 0, testMode: null })
    // A local copy is expected to make test DOIs.
    doily.o.mode = 'test'
    expect((await doiHealth({ ...deps, appUrl: 'http://localhost:4772' })).testMode).toBeNull()
  })

  it('live mode with a local APP_URL: nothing is sent, and the banner says why', async () => {
    doily.o.mode = 'live'
    deps.appUrl = 'http://localhost:4770'
    const p = await accept('s1')
    expect((await doiHealth(deps)).problem).toMatchObject({ kind: 'setup', code: 'app_url' })
    expect(await syncVersions()).toEqual({ [p.versionId]: 'waiting' })
    expect(doily.createCalls).toEqual([])
    expect(errorOf(p.versionId)).toMatchObject({ error_code: 'app_url' })
    expect(errorOf(p.versionId).error).toMatch(/http:\/\/localhost:4770/)

    // In test mode a local address is fine.
    doily.o.mode = 'test'
    expect(await syncVersions()).toEqual({ [p.versionId]: 'sent' })
    expect(doily.inputs.get(doiRow(p.versionId).deposit_id!)!.url).toMatch(/^http:\/\/localhost/)
  })

  it('the memory:// stand-in counts only in local development', () => {
    const at = (APP_URL: string) =>
      doiDeps({ DB: db, APP_URL, KF_DOILY_URL: 'memory://doily/?prefixes=10.21428' } as WorkerEnv)
    for (const local of ['http://localhost:4772', 'http://127.0.0.1:4770', 'http://[::1]:4770']) {
      expect(at(local)).toMatchObject({ setup: null, registrar: expect.anything() })
    }
    const deployed = at('https://next.psyarxiv.org')
    expect(deployed.registrar).toBeNull()
    expect(deployed.setup).toMatchObject({ title: 'DOI registration is not set up' })
    expect(deployed.setup!.detail).toMatch(/memory:\/\/.*local development/)
  })

  it('without KF_DOILY_URL: the banner says so, and the sweep logs it once', async () => {
    const env = { DB: db, APP_URL: 'https://next.psyarxiv.org' } as unknown as WorkerEnv
    await accept('s1')
    const unset = doiDeps(env)
    expect(unset.registrar).toBeNull()
    expect(await doiHealth(unset)).toMatchObject({
      waiting: 2,
      problem: { kind: 'setup', title: 'DOI registration is not set up' },
    })

    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    await sweepDois(env, new Date('2026-11-24T10:04:00Z'))
    expect(logged).not.toHaveBeenCalled()
    await sweepDois(env, new Date('2026-11-24T10:05:00Z'))
    expect(logged).toHaveBeenCalledTimes(1)
    expect(logged.mock.calls[0]![0]).toMatch(/DOI registration is not set up/)
    logged.mockRestore()
  })
})
