/**
 * The one place PsyArXiv calls Doily, KF's DOI service (`kf/doily@1` in kf.project.jsonc).
 * Everything else goes through `Registrar`, so moving to the SDK's minting API is a change here.
 *
 * Doily mints: a deposit created without a DOI gets `<prefix>/<random>`, or `<parent>/<random>`
 * under a DOI the organization owns. The SDK published today (0.2.2) types `doi` as required
 * and knows no `prefix` or `mintUnder`; its HTTP client sends the options it is given as they
 * are, so the casts below reach a Doily that mints. Drop them when the SDK types minting.
 */
import {
  doily,
  type CreateDepositOptions,
  type Deposit,
  type DepositInput,
} from '@knowledgefutures/sdk/doily'

import { FakeDoily } from './fake'
import type { PreprintDepositInput } from './input'

/** KF's Crossref prefix: every DOI minted here is under it. */
export const KF_PREFIX = '10.21428'

/** Where a new DOI is minted: under a prefix, or under a DOI we own (a child of it). */
export type MintTarget = { prefix: string } | { mintUnder: string }

export interface Registrar {
  /** A new draft deposit; Doily mints its DOI. */
  mint(input: PreprintDepositInput, target: MintTarget): Promise<Deposit>
  /** New metadata for the deposit of `doi`: a draft again until submitted. */
  update(doi: string, input: PreprintDepositInput): Promise<Deposit>
  /** To the registrar: queued (test, live) or registered at once (simulated). */
  submit(depositId: string): Promise<Deposit>
}

type DoilyEnv = { KF_DOILY_URL?: string | undefined }

/**
 * Doily for this environment; null when `KF_DOILY_URL` is not set, and DOIs then wait. A
 * `memory://` URL (local dev) is an in-process stand-in that registers on submit.
 */
export function registrarFor(env: DoilyEnv): Registrar | null {
  const url = env.KF_DOILY_URL?.trim()
  if (!url) return null
  if (url.startsWith('memory:')) return localDoily()
  const client = doily({ env: url, prefixes: [KF_PREFIX] })
  return {
    mint: (input, target) =>
      client.createDeposit(
        'preprints',
        input as unknown as DepositInput<`${typeof KF_PREFIX}/${string}`>,
        target as CreateDepositOptions,
      ),
    update: (doi, input) =>
      client.createDeposit('preprints', {
        ...input,
        doi: doi as `${typeof KF_PREFIX}/${string}`,
      }),
    submit: (id) => client.submitDeposit(id),
  }
}

/** One per isolate, so a deposit made in one request is there in the next. */
function localDoily(): Registrar {
  const g = globalThis as { __psyarxivDoily?: FakeDoily }
  g.__psyarxivDoily ??= new FakeDoily({ prefixes: [KF_PREFIX], mode: 'simulated' })
  return g.__psyarxivDoily
}
