// @vitest-environment node
import { isDoilyError } from '@knowledgefutures/sdk/doily'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { registrarFor } from './doily'
import type { PreprintDepositInput } from './input'

const input = {
  url: 'https://next.psyarxiv.org/preprint/abcde/v3',
  title: 'T',
  contributors: [],
  postedDate: '2026-11-24',
  groupTitle: 'PsyArXiv',
  itemNumber: 'abcde_v3',
  version: '3',
} satisfies PreprintDepositInput

describe('registrarFor', () => {
  it('is null without KF_DOILY_URL', () => {
    expect(registrarFor({}, '10.21428')).toBeNull()
    expect(registrarFor({ KF_DOILY_URL: ' ' }, '10.21428')).toBeNull()
  })

  it('keeps one registrar per URL and prefix', () => {
    const env = { KF_DOILY_URL: 'memory://doily/' }
    expect(registrarFor(env, '10.21428')).toBe(registrarFor(env, '10.21428'))
    expect(registrarFor(env, '10.31234')).not.toBe(registrarFor(env, '10.21428'))
  })

  it("the stand-in takes named DOIs under the URL's prefixes, or DOI_PREFIX when it names none", async () => {
    const listed = registrarFor({ KF_DOILY_URL: 'memory://doily/?prefixes=10.21428' }, '10.31234')!
    await expect(
      listed.create(input, { doi: '10.31234/osf.io/abcde_v3', idempotencyKey: 'a' }),
    ).rejects.toMatchObject({ code: 'prefix_not_declared' })
    expect(
      (await listed.create(input, { doi: '10.21428/osf.io/abcde_v3', idempotencyKey: 'b' })).doi,
    ).toBe('10.21428/osf.io/abcde_v3')

    const bare = registrarFor({ KF_DOILY_URL: 'memory://' }, '10.31234')!
    const d = await bare.create(input, { doi: '10.31234/osf.io/abcde_v3', idempotencyKey: 'c' })
    expect(d).toMatchObject({ doi: '10.31234/osf.io/abcde_v3', doiMinted: false })
  })
})

describe('the remote registrar', () => {
  const sent: { method: string; path: string; body: unknown }[] = []
  let declared: string[]

  beforeEach(() => {
    sent.length = 0
    declared = ['10.31234']
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      const path = new URL(url).pathname
      const body = init.body ? JSON.parse(init.body as string) : undefined
      sent.push({ method: init.method!, path, body })
      if (path === '/v1/instance') {
        return Response.json({
          mode: { requested: 'test', approved: true, effective: 'test' },
          prefixes: declared.map((prefix) => ({ prefix, approved: true, credentials: [] })),
        })
      }
      const doi = body.input.doi ?? `${body.prefix}/k7f2m9qxa3`
      return Response.json({ id: 'dep_1', doi, mode: 'test', status: 'draft' }, { status: 201 })
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  // A URL per test: the SDK checks the prefixes once per client.
  const remote = (n: number, prefix = '10.31234') =>
    registrarFor({ KF_DOILY_URL: `https://kf_${n}:secret@doily.test/` }, prefix)!

  it('sends a named DOI in the input, with the key and without prefix or mintUnder', async () => {
    await remote(1).create(input, { doi: '10.31234/osf.io/abcde_v3', idempotencyKey: 'ver-3' })
    expect(sent.at(-1)).toEqual({
      method: 'POST',
      path: '/v1/deposits/preprints',
      body: { input: { ...input, doi: '10.31234/osf.io/abcde_v3' }, idempotencyKey: 'ver-3' },
    })
  })

  it('asks Doily to mint under the prefix', async () => {
    await remote(2).create(input, { prefix: '10.31234', idempotencyKey: 'ver-1' })
    expect(sent.at(-1)!.body).toEqual({ input, prefix: '10.31234', idempotencyKey: 'ver-1' })
  })

  it('refuses to send when the environment declares another prefix than DOI_PREFIX', async () => {
    declared = ['10.21428']
    const err = await remote(3)
      .create(input, { doi: '10.31234/osf.io/abcde_v3', idempotencyKey: 'ver-3' })
      .catch((e: unknown) => e)
    expect(isDoilyError(err, 'prefix_mismatch')).toBe(true)
    expect(sent.map((s) => s.path)).toEqual(['/v1/instance'])
  })
})
