/**
 * A Doily that mints, in memory: for tests, and for local dev (`KF_DOILY_URL=memory://…`). It
 * reaches nothing. It answers as Doily's project API does for what PsyArXiv calls: a create
 * without a DOI mints `<prefix>/<10 base32 characters>` (or `<parent>/<…>`), a create with one
 * updates that deposit, and a queued deposit refuses changes until it settles.
 *
 * Stands in for the SDK's own double until that one mints too (doily.ts).
 */
import { DoilyError, type Deposit, type DoilyMode } from '@knowledgefutures/sdk/doily'

import type { MintTarget, Registrar } from './doily'
import type { PreprintDepositInput } from './input'

const BASE32 = 'abcdefghijklmnopqrstuvwxyz234567'

export class FakeDoily implements Registrar {
  readonly deposits = new Map<string, Deposit>()
  /** The input each deposit was last given, by deposit id. */
  readonly inputs = new Map<string, PreprintDepositInput>()
  /** Thrown by the next call instead of answering, once. */
  failNext: DoilyError | null = null
  private clock = 0

  constructor(readonly o: { prefixes: string[]; mode: Extract<DoilyMode, 'simulated' | 'test'> }) {}

  async mint(input: PreprintDepositInput, target: MintTarget): Promise<Deposit> {
    this.trip()
    if ('doi' in input) throw new DoilyError('invalid_input', 'input.doi: minted, not given', 422)
    const base = 'prefix' in target ? target.prefix : target.mintUnder
    if ('prefix' in target && !this.o.prefixes.includes(target.prefix)) {
      throw new DoilyError('prefix_not_declared', `prefix ${target.prefix} is not declared`, 403)
    }
    if ('mintUnder' in target && !this.find(target.mintUnder)) {
      throw new DoilyError('unknown_deposit', `${target.mintUnder} is not ours`, 403)
    }
    const at = this.tick()
    const deposit: Deposit = {
      id: `dep_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`,
      doi: `${base}/${suffix()}`,
      url: input.url,
      title: input.title,
      kind: 'preprint',
      registrar: 'crossref',
      mode: this.o.mode,
      status: 'draft',
      error: null,
      submittedAt: null,
      registeredAt: null,
      createdAt: at,
      updatedAt: at,
    }
    this.deposits.set(deposit.id, deposit)
    this.inputs.set(deposit.id, input)
    return structuredClone(deposit)
  }

  async update(doi: string, input: PreprintDepositInput): Promise<Deposit> {
    this.trip()
    const d = this.find(doi)
    if (!d) throw new DoilyError('unknown_deposit', `no deposit for ${doi}`, 404)
    if (d.status === 'queued') throw new DoilyError('deposit_queued', `${d.id} is queued`, 409)
    Object.assign(d, { url: input.url, title: input.title, status: 'draft', error: null })
    d.updatedAt = this.tick()
    this.inputs.set(d.id, input)
    return structuredClone(d)
  }

  async submit(id: string): Promise<Deposit> {
    this.trip()
    const d = this.deposits.get(id)
    if (!d) throw new DoilyError('unknown_deposit', `no deposit ${id}`, 404)
    if (d.status === 'queued') throw new DoilyError('deposit_queued', `${id} is queued`, 409)
    const at = this.tick()
    Object.assign(d, { status: 'queued', submittedAt: at, updatedAt: at })
    if (this.o.mode === 'simulated') this.settle(id, 'registered')
    return structuredClone(d)
  }

  /** What the registrar's answer leaves: registered, or failed with a reason. */
  settle(id: string, status: 'registered' | 'failed', error?: string): Deposit {
    const d = this.deposits.get(id)
    if (!d) throw new Error(`no deposit ${id}`)
    const at = this.tick()
    Object.assign(d, {
      status,
      error: status === 'failed' ? (error ?? 'refused') : null,
      registeredAt: status === 'registered' ? at : d.registeredAt,
      updatedAt: at,
    })
    return structuredClone(d)
  }

  find(doi: string): Deposit | undefined {
    return [...this.deposits.values()].find((d) => d.doi === doi.toLowerCase())
  }

  private trip() {
    const e = this.failNext
    this.failNext = null
    if (e) throw e
  }

  /** Strictly increasing timestamps, so ordering by `updatedAt` is deterministic. */
  private tick(): string {
    this.clock = Math.max(Date.now(), this.clock + 1)
    return new Date(this.clock).toISOString()
  }
}

function suffix(): string {
  return [...crypto.getRandomValues(new Uint8Array(10))].map((b) => BASE32[b % 32]).join('')
}
