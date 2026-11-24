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

import type { WorkerEnv } from './env'

let client: { url: string; store: Storage } | undefined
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
    if (client?.url !== url) client = { url, store: createStorage({ KF_STORAGE_URL: url }) }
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
