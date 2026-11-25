/**
 * The one place PsyArXiv calls Doily, KF's DOI service (`kf/doily@1` in kf.project.jsonc).
 * Everything else goes through `Registrar`, so a change of client is a change here.
 *
 * PsyArXiv names every DOI (scheme.ts). A create naming a DOI makes its deposit, or updates the
 * one the project holds; Doily refuses a name Crossref has from someone else (live mode). An
 * `idempotencyKey` makes a retry of the same create answer the deposit the first one made.
 *
 * The published SDK's options have no `idempotencyKey` yet (kf-console#127); its HTTP client
 * sends the options it is given as they are, so the cast reaches Doily. Drop it when the SDK has
 * the key.
 */
import {
  doily,
  type CreateDepositOptions,
  type Deposit as SdkDeposit,
  type Doi,
  type DoilyMode,
} from '@knowledgefutures/sdk/doily'

import { FakeDoily } from './fake'
import type { PreprintDepositInput } from './input'

export type Deposit = SdkDeposit

/** What a first create sends besides its input: the DOI it names, and its key. */
export interface CreateOptions {
  doi: string
  idempotencyKey: string
}

export interface Registrar {
  /** A draft deposit of the named DOI; the same key and request answer the same one. */
  create(input: PreprintDepositInput, options: CreateOptions): Promise<Deposit>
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

/** How long the effective mode is trusted before Doily is asked again. */
const MODE_TTL_MS = 5 * 60_000

/** After Doily could not be asked, how long until it is asked again (unless `fresh`). */
const MODE_RETRY_MS = 60_000

/** One per isolate, URL and prefix: the SDK checks the prefixes once per client, not per request. */
const registrars = new Map<string, Registrar>()

/** Doily under `prefix`; null without `KF_DOILY_URL` (DOIs wait). `memory://` is a local stand-in. */
export function registrarFor(env: DoilyEnv, prefix: string): Registrar | null {
  const url = env.KF_DOILY_URL?.trim()
  if (!url) return null
  const key = `${prefix} ${url}`
  let r = registrars.get(key)
  if (!r) {
    r = url.startsWith('memory:') ? localDoily(url, prefix) : remoteDoily(url, prefix)
    registrars.set(key, r)
  }
  return r
}

function remoteDoily(url: string, prefix: string): Registrar {
  const client = doily({ env: url, prefixes: [prefix] })
  let known: { mode: DoilyMode | null; at: number } | null = null
  return {
    // The DOI goes in the input, as Doily takes any DOI under the project's prefix.
    create: (input, { doi, idempotencyKey }) =>
      client.createDeposit('preprints', { ...input, doi: doi as Doi }, {
        idempotencyKey,
      } as CreateDepositOptions),
    update: (doi, input) => client.createDeposit('preprints', { ...input, doi: doi as Doi }),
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
        // Keep what was known, and ask again in a minute rather than on every call.
        known = { mode: known?.mode ?? null, at: Date.now() - MODE_TTL_MS + MODE_RETRY_MS }
        return o.fresh ? null : known.mode
      }
    },
  }
}

/** One per isolate and key; its prefixes are the URL's (as `kf dev` writes it), else `prefix`. */
function localDoily(url: string, prefix: string): Registrar {
  const g = globalThis as { __psyarxivDoily?: Map<string, FakeDoily> }
  g.__psyarxivDoily ??= new Map()
  const key = `${prefix} ${url}`
  let fake = g.__psyarxivDoily.get(key)
  if (!fake) {
    const listed = new URL(url).searchParams.get('prefixes')?.split(',').filter(Boolean)
    fake = new FakeDoily({ prefixes: listed?.length ? listed : [prefix], mode: 'simulated' })
    g.__psyarxivDoily.set(key, fake)
  }
  return fake
}
