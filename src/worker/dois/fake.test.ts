// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { FakeDoily } from './fake'
import type { PreprintDepositInput } from './input'

const input: PreprintDepositInput = {
  url: 'https://next.psyarxiv.org/preprint/abcde/v1',
  title: 'T',
  contributors: [],
  postedDate: '2026-11-24',
  groupTitle: 'PsyArXiv',
  itemNumber: 'abcde_v1',
  version: '1',
}

const withStatus = (status: unknown) => ({ ...input, status }) as PreprintDepositInput

describe('the stand-in Doily and status', () => {
  it('takes a withdrawn or removed record with its reason, and keeps it', async () => {
    const doily = new FakeDoily({ prefixes: ['10.21428'], mode: 'simulated' })
    const d = await doily.create(
      withStatus({ type: 'withdrawn', date: '2026-11-24', description: 'An error.' }),
      { doi: '10.21428/abcde_v1', idempotencyKey: 'a' },
    )
    expect(doily.inputs.get(d.id)!).toMatchObject({ status: { type: 'withdrawn' } })
    const removed = await doily.update(
      d.doi,
      withStatus({ type: 'removed', description: ['Legal.', 'Second reason.'] }),
    )
    expect(doily.inputs.get(removed.id)!).toMatchObject({ status: { type: 'removed' } })
  })

  it.each([
    [{ type: 'retracted', description: 'x' }, /status\.type/],
    [{ type: 'withdrawn' }, /needs a description/],
    [{ type: 'withdrawn', description: '' }, /status\.description/],
    [{ type: 'removed', description: 'x'.repeat(2001) }, /status\.description/],
    [{ type: 'removed', description: 'x', date: '24 Nov 2026' }, /status\.date/],
  ])('refuses %j as Doily would', async (status, issue) => {
    const doily = new FakeDoily({ prefixes: ['10.21428'], mode: 'simulated' })
    await expect(
      doily.create(withStatus(status), { doi: '10.21428/abcde_v1', idempotencyKey: 'a' }),
    ).rejects.toMatchObject({ code: 'invalid_input', message: expect.stringMatching(issue) })
  })

  it('refuses a record without a title', async () => {
    const doily = new FakeDoily({ prefixes: ['10.21428'], mode: 'simulated' })
    await expect(
      doily.create({ ...input, title: '' }, { doi: '10.21428/abcde_v1', idempotencyKey: 'a' }),
    ).rejects.toMatchObject({ code: 'invalid_input' })
  })
})
