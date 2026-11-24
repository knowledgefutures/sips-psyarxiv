/**
 * The one place PsyArXiv calls Doily, KF's DOI service (`kf/doily@1` in kf.project.jsonc).
 * Everything else goes through `Registrar`, so a change of client is a change here.
 *
 * Doily mints: a create without a DOI gets `<prefix>/<ten random characters>`, or
 * `<mintUnder>/<…>` under a DOI the project may change. An `idempotencyKey` makes a retry of
 * the same create answer the deposit, and DOI, the first one made.
 *
 * The types below are those of the SDK with minting (kf-console#127). The published SDK
 * (0.2.2) doesn't have them yet; its HTTP client sends the options it is given as they are, so
 * the casts reach a Doily that mints. Drop them, and these types, when the SDK is released.
 */
import {
  doily,
  type CreateDepositOptions,
  type Deposit as SdkDeposit,
  type DepositInput,
  type DoilyMode,
} from '@knowledgefutures/sdk/doily'

import { FakeDoily } from './fake'
import type { PreprintDepositInput } from './input'

/** KF's Crossref prefix: every DOI minted here is under it. */
export const KF_PREFIX = '10.21428'

/** A deposit, with whether Doily minted its DOI (kf-console#127). */
export type Deposit = SdkDeposit & { doiMinted?: boolean }

/** Where a new DOI is minted: under a prefix, or under a DOI we own (a child of it). */
export type MintTarget = { prefix: string } | { mintUnder: string }

/** What a minting create sends besides its input. */
export type MintOptions = MintTarget & { idempotencyKey: string }

export interface Registrar {
  /** A new draft deposit; Doily mints its DOI. The same key and request answer the same one. */
  mint(input: PreprintDepositInput, options: MintOptions): Promise<Deposit>
  /** New metadata for the deposit of `doi`: a draft again until submitted. */
  update(doi: string, input: PreprintDepositInput): Promise<Deposit>
  /** To the registrar: queued (test, live) or registered at once (simulated). */
  submit(depositId: string): Promise<Deposit>
  /** The deposit as Doily has it now; null when Doily has no such deposit. */
  get(depositId: string): Promise<Deposit | null>
  /**
   * The mode Doily makes deposits in now (`instance()`), kept a few minutes; `fresh` asks again.
   * Null while the mode waits for approval, or when Doily can't be asked.
   */
  mode(o?: { fresh?: boolean }): Promise<DoilyMode | null>
}

type DoilyEnv = { KF_DOILY_URL?: string | undefined }
type KfDoi = `${typeof KF_PREFIX}/${string}`

/** How long the effective mode is trusted before Doily is asked again. */
const MODE_TTL_MS = 5 * 60_000

/** One per isolate and URL: the SDK checks the prefixes once per client, not per request. */
const registrars = new Map<string, Registrar>()

/**
 * Doily for this environment; null when `KF_DOILY_URL` is not set, and DOIs then wait. A
 * `memory://` URL (local dev) is an in-process stand-in that registers on submit.
 */
export function registrarFor(env: DoilyEnv): Registrar | null {
  const url = env.KF_DOILY_URL?.trim()
  if (!url) return null
  let r = registrars.get(url)
  if (!r) {
    r = url.startsWith('memory:') ? localDoily() : remoteDoily(url)
    registrars.set(url, r)
  }
  return r
}

function remoteDoily(url: string): Registrar {
  const client = doily({ env: url, prefixes: [KF_PREFIX] })
  let known: { mode: DoilyMode | null; at: number } | null = null
  return {
    mint: (input, options) =>
      client.createDeposit(
        'preprints',
        input as unknown as DepositInput<KfDoi>,
        options as CreateDepositOptions,
      ),
    update: (doi, input) => client.createDeposit('preprints', { ...input, doi: doi as KfDoi }),
    submit: (id) => client.submitDeposit(id),
    get: (id) => client.getDeposit(id),
    async mode(o = {}) {
      if (!o.fresh && known && Date.now() - known.at < MODE_TTL_MS) return known.mode
      try {
        const view = await client.instance()
        known = { mode: view.mode.effective, at: Date.now() }
        return known.mode
      } catch (err) {
        console.error('[dois] instance() failed', err)
        return o.fresh ? null : (known?.mode ?? null)
      }
    },
  }
}

/** One per isolate, so a deposit made in one request is there in the next. */
function localDoily(): Registrar {
  const g = globalThis as { __psyarxivDoily?: FakeDoily }
  g.__psyarxivDoily ??= new FakeDoily({ prefixes: [KF_PREFIX], mode: 'simulated' })
  return g.__psyarxivDoily
}
