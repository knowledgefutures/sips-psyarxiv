/**
 * The file store: `kf/storage@1`, the console's R2 bucket for this environment, reached over
 * the S3 API with credentials the storage service issues (`KF_STORAGE_URL`). Keys:
 * `files/<sha256>` (uploads), `osf/<version>/r<n>` (copies of OSF manuscripts), `dumps/` (bulk
 * data) and `feedback/` (beta screenshots).
 *
 * One client per isolate, so its credentials are exchanged once an hour rather than once a
 * request. Under `kf dev` the same variable points at a local server; under plain `pnpm dev`
 * with no variable, files live in memory until the dev server restarts.
 */
import { createStorage, type Storage } from '@knowledgefutures/sdk/storage'
import { memoryStorage } from '@knowledgefutures/sdk/storage/testing'

import { endedRequest } from './ended-request'
import type { WorkerEnv } from './env'

let client: { url: string; store: Storage; raw: Storage } | undefined
let local: Storage | undefined
let override: Storage | undefined

/** Tests: serve every call from this store. */
export function setStorageForTests(store: Storage | undefined): void {
  override = store
}

export function files(env: WorkerEnv): Storage {
  if (override) return override
  const url = env.KF_STORAGE_URL
  if (url) {
    if (client?.url !== url) client = fresh(url)
    return client.store
  }
  if (!isLocal(env.APP_URL)) {
    throw new Error('KF_STORAGE_URL is not set: declare kf/storage@1 for this environment')
  }
  if (!local) {
    console.warn(
      '[storage] KF_STORAGE_URL unset: files kept in memory (run under `kf dev` to keep them)',
    )
    local = memoryStorage()
  }
  return local
}

/**
 * Calls that are safe to make twice. A retried put or upload could find its body already read.
 */
const RETRIED = new Set<string>(['get', 'head', 'list', 'signDownload', 'delete'])

/**
 * Storage's own passing failures ("InternalError: We encountered an internal error. Please try
 * again.", "ServiceUnavailable", or the storage service's "answered 500: internal error"), which
 * cost several downloads on 2026-12-09 that worked a minute later. A read is made
 * once more on the same client after a short wait. A 520 (an object storage cannot read at all,
 * as for the old OSF names with control characters) is not one of these.
 */
const TRANSIENT_RETRY_MS = 200
export function storageTransient(err: unknown): boolean {
  return (
    err instanceof Error &&
    /InternalError|internal error|Please try again|ServiceUnavailable|SlowDown|answered 5(00|02|03|04)\b/i.test(
      err.message,
    ) &&
    !/\b520\b/.test(err.message)
  )
}

/**
 * The isolate's client, made again when it is stuck. The client shares one credential exchange
 * among the requests that need it (about once an hour). If the request that started the
 * exchange ends first, the runtime fails every request waiting on it ("created by a request
 * that has since ended"), and the client can stay stuck on that exchange: on 2026-12-04 one
 * isolate failed every file read for minutes. A call that meets this error replaces the
 * isolate's client and is made once more on the new one, which exchanges for itself.
 */
function fresh(url: string): { url: string; store: Storage; raw: Storage } {
  const store = createStorage({ KF_STORAGE_URL: url })
  const wrapped = new Proxy(store, {
    get(target, prop, receiver) {
      const value: unknown = Reflect.get(target, prop, receiver)
      if (typeof prop !== 'string' || !RETRIED.has(prop) || typeof value !== 'function') {
        return value
      }
      return async (...args: unknown[]) => {
        try {
          return await (value as (...a: unknown[]) => Promise<unknown>).apply(target, args)
        } catch (err) {
          if (storageTransient(err)) {
            console.warn(`[storage] ${prop}: storage asked to try again; retrying once`)
            await new Promise((r) => setTimeout(r, TRANSIENT_RETRY_MS))
            return (value as (...a: unknown[]) => Promise<unknown>).apply(target, args)
          }
          if (!endedRequest(err)) throw err
          console.warn(
            `[storage] ${prop}: credential exchange belonged to an ended request; new client`,
          )
          const next = fresh(url)
          if (client?.store === wrapped) client = next
          // Once, on the new client itself: a second failure goes to the caller.
          const retry = Reflect.get(next.raw, prop) as (...a: unknown[]) => Promise<unknown>
          return retry.apply(next.raw, args)
        }
      }
    },
  })
  return { url, store: wrapped, raw: store }
}

function isLocal(appUrl: string | undefined): boolean {
  try {
    const host = new URL(appUrl ?? '').hostname
    return host === 'localhost' || host === '127.0.0.1'
  } catch {
    return false
  }
}

/** An S3 ETag as an HTTP one: quoted. The SDK hands it over bare. */
export function httpEtag(etag: string): string {
  return etag.startsWith('"') || etag.startsWith('W/') ? etag : `"${etag}"`
}
