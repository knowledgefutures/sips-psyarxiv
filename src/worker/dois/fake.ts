/**
 * A Doily that mints, in memory: for tests, and for local dev (`KF_DOILY_URL=memory://…`). It
 * reaches nothing. It answers as Doily's project API does for what PsyArXiv calls (kf-doily#28,
 * the SDK's double in kf-console#127): a create without a DOI mints `<prefix>/<ten Crockford
 * base32 characters>` or `<mintUnder>/<…>`, an idempotency key answers a repeated request with
 * the deposit it made, a create with a DOI updates that DOI's deposit in the current mode (or
 * makes one), and a queued deposit refuses changes until it settles.
 *
 * Stands in for the SDK's double until a release of it mints (doily.ts).
 */
import { DoilyError, type DoilyMode } from '@knowledgefutures/sdk/doily'

import type { Deposit, Registrar } from './doily'
import type { PreprintDepositInput } from './input'

const SUFFIX_ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz'
const DOI_PREFIX = /^10\.\d{4,9}$/

/** As a create may send them, valid or not: the fake checks them as Doily does. */
interface CreateOptions {
  prefix?: string
  mintUnder?: string
  idempotencyKey?: string
}

export class FakeDoily implements Registrar {
  readonly deposits = new Map<string, Deposit>()
  /** The input each deposit was last given, by deposit id. */
  readonly inputs = new Map<string, PreprintDepositInput>()
  /** Thrown by the next call instead of answering, once. */
  failNext: DoilyError | null = null
  /** Every create that minted, answered or not: a retry shows up here as a repeat. */
  readonly mintCalls: string[] = []
  private readonly keys = new Map<string, { request: string; id: string }>()
  private clock = 0

  /** `mode` can change, as an instance's does when it goes live. */
  constructor(readonly o: { prefixes: string[]; mode: DoilyMode }) {}

  async mint(input: PreprintDepositInput, options: CreateOptions): Promise<Deposit> {
    const { idempotencyKey: key, ...target } = options
    this.mintCalls.push(key ?? '')
    this.trip()
    if (key !== undefined && (!key || key.length > 200)) {
      throw new DoilyError('invalid_body', 'idempotencyKey: 1 to 200 characters', 422)
    }
    const request = canonical({ input, ...target })
    const earlier = key === undefined ? undefined : this.keys.get(key)
    if (earlier) {
      if (earlier.request !== request) {
        throw new DoilyError(
          'idempotency_key_reused',
          `this idempotency key made deposit ${earlier.id} with another request`,
          409,
        )
      }
      return structuredClone(this.deposits.get(earlier.id)!)
    }
    if ('doi' in input) throw new DoilyError('invalid_input', 'input.doi: minted, not given', 422)
    const at = this.tick()
    const deposit: Deposit = {
      id: `dep_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`,
      doi: this.draw(target),
      doiMinted: true,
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
    if (key !== undefined) this.keys.set(key, { request, id: deposit.id })
    if (this.loseNextAnswer) {
      this.loseNextAnswer = false
      throw new DoilyError('unavailable', 'Doily did not answer')
    }
    return structuredClone(deposit)
  }

  /** The next mint is made at Doily but its answer never arrives. */
  loseNextAnswer = false

  /** As Doily draws a DOI: under `mintUnder`, under `prefix`, or under the one prefix declared. */
  private draw(o: Omit<CreateOptions, 'idempotencyKey'>): string {
    if (o.prefix !== undefined && o.mintUnder !== undefined) {
      throw new DoilyError('invalid_body', 'prefix: mintUnder names the prefix; leave one out', 422)
    }
    let stem: string
    if (o.mintUnder !== undefined) {
      const under = this.find(o.mintUnder)
      if (!under) {
        throw new DoilyError('cannot_mint_under', `no deposit of ${o.mintUnder} is ours`, 403)
      }
      stem = under.doi
    } else if (o.prefix !== undefined) {
      if (!DOI_PREFIX.test(o.prefix)) {
        throw new DoilyError('invalid_body', 'prefix: a DOI prefix, as in 10.21428', 422)
      }
      if (!this.o.prefixes.includes(o.prefix)) {
        throw new DoilyError('prefix_not_declared', `prefix ${o.prefix} is not declared`, 403)
      }
      stem = o.prefix
    } else if (this.o.prefixes.length === 1) {
      stem = this.o.prefixes[0]!
    } else if (this.o.prefixes.length === 0) {
      throw new DoilyError('no_prefix', 'no prefix is declared to mint under', 403)
    } else {
      throw new DoilyError('ambiguous_prefix', 'several prefixes: name one in prefix', 422)
    }
    for (let i = 0; i < 5; i++) {
      const doi = `${stem}/${suffix()}`
      if (!this.find(doi)) return doi
    }
    throw new DoilyError('mint_failed', `every DOI drawn under ${stem} was taken`, 503)
  }

  /** A create naming a DOI: an upsert by DOI in the mode the instance runs in now, as Doily's. */
  async update(doi: string, input: PreprintDepositInput): Promise<Deposit> {
    this.trip()
    const lower = doi.toLowerCase()
    let d = [...this.deposits.values()].find((x) => x.doi === lower && x.mode === this.o.mode)
    if (!d) {
      if (!this.o.prefixes.includes(lower.split('/')[0]!)) {
        throw new DoilyError('prefix_not_declared', `${doi} is under no declared prefix`, 403)
      }
      const at = this.tick()
      d = {
        id: `dep_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`,
        doi: lower,
        doiMinted: false,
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
      this.deposits.set(d.id, d)
    }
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
    if (d.mode !== this.o.mode) {
      throw new DoilyError('mode_not_approved', `${id} was made in ${d.mode} mode`, 403)
    }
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

  async get(id: string): Promise<Deposit | null> {
    this.trip()
    this.getCalls.push(id)
    const d = this.deposits.get(id)
    return d ? structuredClone(d) : null
  }

  /** Every `get`, by deposit id. */
  readonly getCalls: string[] = []

  async mode(): Promise<DoilyMode | null> {
    return this.o.mode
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
  return Array.from(
    crypto.getRandomValues(new Uint8Array(10)),
    (b) => SUFFIX_ALPHABET[b & 31],
  ).join('')
}

/** JSON with every object's keys sorted: what an idempotency key's request is compared by. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map((x) => canonical(x ?? null)).join(',')}]`
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>
    const keys = Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(',')}}`
  }
  return JSON.stringify(v)
}
