/**
 * Reads of ORCID's public API.
 *
 * ORCID counts anonymous reads per IP address (25,000 a day), and a Worker's requests leave from
 * addresses Cloudflare shares with other sites, so without a token our lookups answered 429 on
 * other people's traffic (from 2026-12-15). With `ORCID_READ_TOKEN`, a `/read-public` token of
 * KF's ORCID client, they count against that client instead (100,000 a day). How to make one:
 * docs/deploying.md, "Secrets".
 */
import type { WorkerEnv } from './env'

const API = 'https://pub.orcid.org/v3.0'

export type OrcidEnv = Pick<WorkerEnv, 'ORCID_READ_TOKEN'>

/**
 * GET a path of the public API (`/<orcid>/person`). A token ORCID refuses (revoked, mistyped) is
 * logged and the read tried once without it, so lookups are then no worse than anonymous.
 */
export async function orcidGet(env: OrcidEnv, path: string, timeoutMs = 6000): Promise<Response> {
  const get = (token?: string) =>
    fetch(API + path, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'PsyArXiv (psyarxiv.org)',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      signal: AbortSignal.timeout(timeoutMs),
    })
  const token = env.ORCID_READ_TOKEN?.trim()
  const res = await get(token)
  if (!token || res.status !== 401) return res
  console.error('[orcid] ORCID_READ_TOKEN was refused; reading without it')
  await res.body?.cancel()
  return get()
}
