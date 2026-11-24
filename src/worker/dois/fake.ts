/**
 * A Doily that mints, in memory: for tests, and for local dev (`KF_DOILY_URL=memory://…`). It
 * reaches nothing. It answers as Doily's project API does for what PsyArXiv calls (kf-doily#28,
 * the SDK's double in kf-console#127): a create without a DOI mints `<prefix>/<ten Crockford
 * base32 characters>` or `<mintUnder>/<…>`, a create naming a DOI under a declared prefix
 * updates that DOI's deposit in the current mode (or makes one), an idempotency key answers a
 * repeated request with the deposit it made, and a queued deposit refuses changes until it
 * settles. In live mode, a named DOI in `crossref` that it holds no deposit of is refused at
 * create and at submit (`doi_exists_elsewhere`), as Doily refuses a DOI Crossref has from
 * someone else. It checks a record's title, `version` and `status` (withdrawn or removed) as
 * Doily's preprint schema does, and refuses a wrong one (`invalid_input`).
 *
 * Stands in for the SDK's double until a release of it mints (doily.ts).
 */
import { DoilyError, type DoilyMode } from '@knowledgefutures/sdk/doily'

import type { Deposit, Registrar } from './doily'
import type { PreprintDepositInput } from './input'

const SUFFIX_ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz'
const DOI_PREFIX = /^10\.\d{4,9}$/
const DOI = /^10\.\d{4,9}\/\S+$/

/** As a create may send them, valid or not: the fake checks them as Doily does. */
interface CreateOptions {
  prefix?: string
  mintUnder?: string
  doi?: string
  idempotencyKey?: string
}

export class FakeDoily implements Registrar {
  readonly deposits = new Map<string, Deposit>()
  /** The input each deposit was last given, by deposit id. */
  readonly inputs = new Map<string, PreprintDepositInput>()
  /** DOIs Crossref has from someone else: refused when named in live mode. */
  readonly crossref = new Set<string>()
  /** Thrown by the next call instead of answering, once. */
  failNext: DoilyError | null = null
  /** Every first create's key, answered or not: a retry shows up here as a repeat. */
  readonly createCalls: string[] = []
  private readonly keys = new Map<string, { request: string; id: string }>()
  private clock = 0

  /** `mode` can change, as an instance's does when it goes live. */
  constructor(readonly o: { prefixes: string[]; mode: DoilyMode }) {}

  async create(input: PreprintDepositInput, options: CreateOptions): Promise<Deposit> {
    const { idempotencyKey: key, doi: named, ...target } = options
    this.createCalls.push(key ?? '')
    this.trip()
    if (key !== undefined && (!key || key.length > 200)) {
      throw new DoilyError('invalid_body', 'idempotencyKey: 1 to 200 characters', 422)
    }
    if ('doi' in input) throw new DoilyError('invalid_input', 'input.doi: name it in doi', 422)
    checkInput(input)
    // The request as Doily sees it: a named DOI is the input's.
    const request = canonical({
      input: named === undefined ? input : { ...input, doi: named },
      ...target,
    })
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
    let deposit: Deposit
    let made = true
    if (named !== undefined) {
      if (target.prefix !== undefined || target.mintUnder !== undefined) {
        throw new DoilyError('invalid_body', 'prefix, mintUnder: only for a DOI Doily mints', 422)
      }
      ;({ deposit, made } = this.upsert(named, input))
    } else {
      deposit = this.add(this.draw(target), input, true)
    }
    // As Doily: only a create that made a deposit keeps its key.
    if (made && key !== undefined) this.keys.set(key, { request, id: deposit.id })
    if (this.loseNextAnswer) {
      this.loseNextAnswer = false
      throw new DoilyError('unavailable', 'Doily did not answer')
    }
    return structuredClone(deposit)
  }

  /** The next create is made at Doily but its answer never arrives. */
  loseNextAnswer = false

  /** As Doily draws a DOI: under `mintUnder`, under `prefix`, or under the one prefix declared. */
  private draw(o: Pick<CreateOptions, 'prefix' | 'mintUnder'>): string {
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
    checkInput(input)
    return structuredClone(this.upsert(doi, input).deposit)
  }

  private upsert(doi: string, input: PreprintDepositInput): { deposit: Deposit; made: boolean } {
    const lower = doi.toLowerCase()
    if (!DOI.test(lower)) throw new DoilyError('invalid_input', `doi: not a DOI: ${doi}`, 422)
    if (!this.o.prefixes.includes(lower.split('/')[0]!)) {
      throw new DoilyError('prefix_not_declared', `${doi} is under no declared prefix`, 403)
    }
    const held = [...this.deposits.values()].find((x) => x.doi === lower && x.mode === this.o.mode)
    if (!held) {
      if (this.o.mode === 'live' && this.crossref.has(lower)) throw existsElsewhere(lower)
      return { deposit: this.add(lower, input, false), made: true }
    }
    if (held.status === 'queued')
      throw new DoilyError('deposit_queued', `${held.id} is queued`, 409)
    Object.assign(held, { url: input.url, title: input.title, status: 'draft', error: null })
    held.updatedAt = this.tick()
    this.inputs.set(held.id, input)
    return { deposit: held, made: false }
  }

  private add(doi: string, input: PreprintDepositInput, minted: boolean): Deposit {
    const at = this.tick()
    const d: Deposit = {
      id: `dep_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`,
      doi,
      doiMinted: minted,
      parentDepositId: null,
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
    this.inputs.set(d.id, input)
    return d
  }

  async submit(id: string): Promise<Deposit> {
    this.trip()
    const d = this.deposits.get(id)
    if (!d) throw new DoilyError('unknown_deposit', `no deposit ${id}`, 404)
    if (d.status === 'queued') throw new DoilyError('deposit_queued', `${id} is queued`, 409)
    if (d.mode !== this.o.mode) {
      throw new DoilyError('mode_not_approved', `${id} was made in ${d.mode} mode`, 403)
    }
    // Doily asks Crossref again at each live submit of a named DOI until it has registered it.
    if (d.mode === 'live' && !d.doiMinted && !d.registeredAt && this.crossref.has(d.doi)) {
      throw existsElsewhere(d.doi)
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

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

/** What Doily's `preprintInputSchema` refuses of what PsyArXiv sends (src/deposit/inputs.ts there). */
function checkInput(input: PreprintDepositInput): void {
  const refuse = (issue: string) => {
    throw new DoilyError('invalid_input', issue, 422)
  }
  if (typeof input.title !== 'string' || !input.title) refuse('title: required')
  if (input.version !== undefined && !(input.version.length >= 1 && input.version.length <= 100)) {
    refuse('version: 1 to 100 characters')
  }
  const s = (input as { status?: unknown }).status as Record<string, unknown> | undefined
  if (s === undefined) return
  if (s.type !== 'withdrawn' && s.type !== 'removed') refuse('status.type: withdrawn or removed')
  if (s.date !== undefined && !(typeof s.date === 'string' && ISO_DATE.test(s.date))) {
    refuse('status.date: a date, as in 2026-11-24')
  }
  const texts = Array.isArray(s.description) ? s.description : [s.description]
  if (s.description === undefined) {
    refuse(
      'status.description: A withdrawn or removed preprint needs a description: why it was withdrawn or removed',
    )
  }
  if (
    !texts.length ||
    texts.length > 10 ||
    texts.some((t) => typeof t !== 'string' || !t || t.length > 2000)
  ) {
    refuse('status.description: one to ten texts of 1 to 2,000 characters')
  }
}

const existsElsewhere = (doi: string) =>
  new DoilyError(
    'doi_exists_elsewhere',
    `${doi} is already registered with Crossref, and Doily holds no deposit of it that this caller may change`,
    409,
  )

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
