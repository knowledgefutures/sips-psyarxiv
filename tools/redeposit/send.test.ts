// @vitest-environment node
import { DoilyError } from '@knowledgefutures/sdk/doily'
import { describe, expect, it } from 'vitest'

import type { PlanItem } from './plan'
import {
  checkSent,
  latest,
  sendItems,
  toSend,
  type DepositView,
  type DoilyApi,
  type SentEntry,
} from './send'

const item = (doi: string, o: Partial<PlanItem> = {}): PlanItem => ({
  doi,
  depositId: `dep_${doi}`,
  outcome: 'send',
  changes: ['url'],
  flags: [],
  input: { doi },
  ...o,
})

const view = (
  doi: string,
  status: DepositView['status'],
  error: string | null = null,
): DepositView => ({
  id: `dep_${doi}`,
  doi,
  status,
  error,
  updatedAt: '2026-12-11T00:00:00Z',
})

/** A DOI the plan registers for the first time: no deposit yet. */
const newDoi = (doi: string): PlanItem => {
  const { depositId: _, ...rest } = item(doi)
  return rest
}

/** The plan's PsyArXiv export: Doily's deposits in `view` were last changed before it. */
const EXPORTED = Date.parse('2026-12-12T00:00:00Z')
const fresh = { exportedAt: EXPORTED, sent: new Map<string, SentEntry>() }

function fakeApi(
  refuse: (doi: string) => DoilyError | null = () => null,
  found: (doi: string) => DepositView | null = (doi) => view(doi, 'registered'),
) {
  const sent: string[] = []
  const api: DoilyApi = {
    createDeposit: async (_kind, input) => {
      const doi = String(input.doi)
      const err = refuse(doi)
      if (err) throw err
      sent.push(doi)
      return view(doi, 'draft')
    },
    submitDeposit: async (id) => view(id.replace(/^dep_/, ''), 'queued'),
    getDeposit: async (id) => view(id.replace(/^dep_/, ''), 'registered'),
    findDeposit: async (doi) => found(doi),
  }
  return { api, sent }
}

describe('toSend', () => {
  it('leaves out what was sent, failures unless retried, and held ones', () => {
    const items = [
      item('a'),
      item('b'),
      item('c'),
      item('d', { outcome: 'hold' }),
      item('e', { flags: ['orcid_conflict'] }),
    ]
    const sent = latest([
      { doi: 'a', at: '', status: 'queued' },
      { doi: 'b', at: '', status: 'failed' },
    ])
    expect(toSend(items, sent).map((i) => i.doi)).toEqual(['c', 'e'])
    expect(toSend(items, sent, { ordinary: true }).map((i) => i.doi)).toEqual(['c'])
    expect(toSend(items, sent, { retry: new Set(['b']) }).map((i) => i.doi)).toEqual([
      'b',
      'c',
      'e',
    ])
  })
})

describe('sendItems', () => {
  it('submits each record and writes what happened, a refusal as a failure', async () => {
    const { api, sent } = fakeApi((doi) =>
      doi === 'b' ? new DoilyError('invalid_input', 'no title', 422) : null,
    )
    const lines: SentEntry[] = []
    const r = await sendItems(api, [item('a'), item('b'), item('c')], {
      ...fresh,
      limit: 10,
      concurrency: 1,
      record: (e) => lines.push(e),
    })
    expect(r).toEqual({ sent: 2, failed: 1, stopped: null, changed: [] })
    expect(sent).toEqual(['a', 'c'])
    expect(lines.map((l) => [l.doi, l.status, l.code])).toEqual([
      ['a', 'queued', undefined],
      ['b', 'failed', 'invalid_input'],
      ['c', 'queued', undefined],
    ])
  })

  it('counts a deposit already waiting for the registrar as sent', async () => {
    const { api } = fakeApi(() => new DoilyError('deposit_queued', 'waiting', 409))
    const lines: SentEntry[] = []
    const r = await sendItems(api, [item('a')], {
      limit: 10,
      concurrency: 1,
      record: (e) => lines.push(e),
      ...fresh,
    })
    expect(r).toMatchObject({ sent: 1, failed: 0, stopped: null })
    expect(lines).toMatchObject([{ doi: 'a', status: 'queued', depositId: 'dep_a' }])
  })

  it('stops after five failures in a row', async () => {
    const { api } = fakeApi(() => new DoilyError('invalid_input', 'bad', 422))
    const lines: SentEntry[] = []
    const r = await sendItems(
      api,
      ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((d) => item(d)),
      {
        ...fresh,
        limit: 10,
        concurrency: 1,
        record: (e) => lines.push(e),
      },
    )
    expect(r.stopped).toMatch(/^5 failures in a row/)
    expect(lines).toHaveLength(5)
  })

  it("stops at Doily's daily cap without marking anything", async () => {
    const { api } = fakeApi((doi) =>
      doi === 'b' ? new DoilyError('daily_cap', 'cap reached', 429) : null,
    )
    const lines: SentEntry[] = []
    const r = await sendItems(api, [item('a'), item('b'), item('c')], {
      ...fresh,
      limit: 10,
      concurrency: 1,
      record: (e) => lines.push(e),
    })
    expect(r.stopped).toMatch(/^daily_cap/)
    expect(lines.map((l) => l.doi)).toEqual(['a'])
  })

  it('sends no more than the limit', async () => {
    const { api, sent } = fakeApi()
    await sendItems(api, [item('a'), item('b'), item('c')], {
      ...fresh,
      limit: 2,
      record: () => {},
    })
    expect(sent.sort()).toEqual(['a', 'b'])
  })
})

describe('checkSent', () => {
  it('asks about queued ones only, and records where they ended', async () => {
    const { api } = fakeApi()
    const lines: SentEntry[] = []
    const r = await checkSent(
      api,
      latest([
        { doi: 'a', at: '', status: 'queued', depositId: 'dep_a' },
        { doi: 'b', at: '', status: 'registered', depositId: 'dep_b' },
      ]),
      { record: (e) => lines.push(e) },
    )
    expect(r).toEqual({ asked: 1, registered: 1, failed: 0, queued: 0 })
    expect(lines.map((l) => [l.doi, l.status])).toEqual([['a', 'registered']])
  })
})

describe('sendItems against a plan made before PsyArXiv sent something', () => {
  it('holds a DOI whose deposit changed since the export, and one the plan thought new', async () => {
    const { api, sent } = fakeApi(undefined, (doi) =>
      doi === 'moved'
        ? { ...view(doi, 'queued'), updatedAt: '2026-12-13T00:00:00Z' }
        : doi === 'minted'
          ? view(doi, 'queued')
          : view(doi, 'registered'),
    )
    const r = await sendItems(api, [item('a'), item('moved'), newDoi('minted'), item('b')], {
      ...fresh,
      limit: 10,
      record: () => {},
    })
    expect(sent).toEqual(['a', 'b'])
    expect(r.changed).toEqual(['moved', 'minted'])
    expect(r.sent).toBe(2)
  })

  it('holds a DOI whose deposit went missing, and sends a new one still unknown', async () => {
    const { api, sent } = fakeApi(undefined, () => null)
    const r = await sendItems(api, [item('gone'), newDoi('new')], {
      ...fresh,
      limit: 10,
      record: () => {},
    })
    expect(sent).toEqual(['new'])
    expect(r.changed).toEqual(['gone'])
  })

  it("sends a retry: the deposit changed by this tool's own send", async () => {
    const { api, sent } = fakeApi(undefined, (doi) => ({
      ...view(doi, 'failed'),
      updatedAt: '2026-12-13T00:00:00Z',
    }))
    const before = latest([{ doi: 'a', at: '2026-12-12T10:00:00Z', status: 'failed' }])
    const r = await sendItems(api, [item('a')], {
      exportedAt: EXPORTED,
      sent: before,
      limit: 10,
      record: () => {},
    })
    expect(sent).toEqual(['a'])
    expect(r.changed).toEqual([])
  })
})

describe('sendItems: retries, lookups and the limit', () => {
  it("holds a retry once the deposit moved on from this tool's failed send", async () => {
    const { api, sent } = fakeApi(undefined, (doi) => ({
      ...view(doi, 'queued'),
      updatedAt: '2026-12-13T00:00:00Z',
    }))
    const before = latest([{ doi: 'a', at: '2026-12-12T10:00:00Z', status: 'failed' }])
    const r = await sendItems(api, [item('a')], {
      exportedAt: EXPORTED,
      sent: before,
      limit: 10,
      record: () => {},
    })
    expect(sent).toEqual([])
    expect(r.changed).toEqual(['a'])
  })

  it('stops, marking nothing, when a lookup fails', async () => {
    const { api, sent } = fakeApi()
    api.findDeposit = async () => {
      throw new DoilyError('invalid', 'Too Many Requests', 429)
    }
    const lines: SentEntry[] = []
    const r = await sendItems(api, [item('a'), item('b')], {
      ...fresh,
      limit: 10,
      record: (e) => lines.push(e),
    })
    expect(r.stopped).toMatch(/^looking up a failed/)
    expect(sent).toEqual([])
    expect(lines).toEqual([])
  })

  it('fills the limit with records it can send', async () => {
    const { api, sent } = fakeApi(undefined, (doi) =>
      doi.startsWith('moved')
        ? { ...view(doi, 'queued'), updatedAt: '2026-12-13T00:00:00Z' }
        : view(doi, 'registered'),
    )
    const r = await sendItems(
      api,
      [item('moved1'), item('moved2'), item('a'), item('b'), item('c')],
      {
        ...fresh,
        limit: 2,
        concurrency: 3,
        record: () => {},
      },
    )
    expect(sent.sort()).toEqual(['a', 'b'])
    expect(r.changed.sort()).toEqual(['moved1', 'moved2'])
  })
})
