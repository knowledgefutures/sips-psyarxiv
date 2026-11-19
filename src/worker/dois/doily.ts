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
}

type DoilyEnv = { KF_DOILY_URL?: string | undefined }
type KfDoi = `${typeof KF_PREFIX}/${string}`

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
    mint: (input, options) =>
      client.createDeposit(
        'preprints',
        input as unknown as DepositInput<KfDoi>,
        options as CreateDepositOptions,
      ),
    update: (doi, input) => client.createDeposit('preprints', { ...input, doi: doi as KfDoi }),
    submit: (id) => client.submitDeposit(id),
  }
}

/** One per isolate, so a deposit made in one request is there in the next. */
function localDoily(): Registrar {
  const g = globalThis as { __psyarxivDoily?: FakeDoily }
  g.__psyarxivDoily ??= new FakeDoily({ prefixes: [KF_PREFIX], mode: 'simulated' })
  return g.__psyarxivDoily
}
