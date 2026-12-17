/**
 * What stands between this site and Doily, for the banner on Staff → DOIs and the sidebar's
 * count: a setting that keeps anything from being sent, or the last error of the DOIs waiting
 * to be sent again, when it is the connection or Doily's setup rather than one record.
 *
 * A version's error goes on its row (`error`, `error_code`, `error_at`) and stays until something
 * is sent. Doily's codes fall in three kinds: refused (the record itself is wrong: the row is
 * failed, or its update refused, until it is sent again), connection (Doily or Crossref did not
 * answer), and setup (anything else: not approved yet, a wrong key, the daily cap). The last two
 * are retried by the sweep for good.
 */
import type { DoiMode } from '~/db/schema'

import type { DoiDeps } from './sync'

/** Doily's codes for a record that is wrong in itself: sending it again unchanged would not help. */
export const REFUSED = new Set([
  'invalid_input',
  'invalid_body',
  'unknown_deposit',
  'doi_taken',
  'doi_exists_elsewhere',
  'idempotency_key_reused',
  // A DOI imported into Doily whose Crossref record holds what Doily does not carry (an author's
  // suffix, say): sending ours would drop it, so it waits for KF staff to force it.
  'lossy_import',
])

/** Doily or the registrar did not answer, or could not this time: try again. */
const CONNECTION = new Set(['unavailable', 'doi_check_unavailable'])

/** Ours, for an error that is not Doily's (a version that is gone). */
export const OWN_ERROR = 'error'

export type ErrorKind = 'refused' | 'connection' | 'setup' | 'record'

export function errorKind(code: string | null): ErrorKind {
  if (!code || code === OWN_ERROR) return 'record'
  if (REFUSED.has(code)) return 'refused'
  if (CONNECTION.has(code)) return 'connection'
  return 'setup'
}

export interface DoiProblem {
  kind: 'setup' | 'connection'
  code: string
  /** What it is, in a few words. */
  title: string
  /** The message behind it: Doily's, or the setting and what is wrong with it. */
  detail: string | null
  /** When it last happened; null for a setting, which is wrong until it is changed. */
  at: string | null
}

/** One problem with this environment's setup, found before anything is sent. */
export function setupProblem(code: string, title: string, detail: string): DoiProblem {
  return { kind: 'setup', code, title, detail, at: null }
}

/** Local development: `APP_URL` on this machine, as `devLogin` has it. */
export function isLocalAppUrl(appUrl: string): boolean {
  let host: string
  try {
    host = new URL(appUrl).hostname
  } catch {
    return false
  }
  return ['localhost', '127.0.0.1', '[::1]'].includes(host) || host.endsWith('.localhost')
}

/** Names that never reach the public internet. */
const PRIVATE_TLDS = new Set([
  'localhost',
  'local',
  'internal',
  'test',
  'example',
  'invalid',
  'lan',
])

const PRIVATE_IPV4 = [
  /^10\./,
  /^127\./,
  /^169\.254\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^0\./,
]

/** An https address a reader anywhere can open: what a live DOI must resolve to. */
export function isPublicHttps(appUrl: string): boolean {
  let u: URL
  try {
    u = new URL(appUrl)
  } catch {
    return false
  }
  const host = u.hostname
  if (u.protocol !== 'https:' || !host.includes('.') || host.startsWith('[')) return false
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return !PRIVATE_IPV4.some((r) => r.test(host))
  return !PRIVATE_TLDS.has(host.split('.').pop()!)
}

/**
 * What is wrong with `APP_URL` as the address each DOI resolves to, in Doily's mode now: in live
 * mode, or when the mode is not known, an https address with a public host; in test and
 * simulated mode, any web address, this machine's included. Null when it will do.
 */
export function appUrlProblem(appUrl: string, mode: DoiMode | null): string | null {
  if (mode === 'test' || mode === 'simulated') {
    return /^https?:\/\/[^/]/.test(appUrl) ? null : `APP_URL is not a web address: "${appUrl}".`
  }
  if (isPublicHttps(appUrl)) return null
  return mode === 'live'
    ? `APP_URL is ${appUrl}. In live mode each DOI must resolve to an https address with a public host, so nothing is sent until APP_URL is one.`
    : `APP_URL is ${appUrl}, not an https address with a public host, and Doily's mode could not be confirmed, so nothing is sent.`
}

const TITLES: Record<string, string> = {
  app_url: "The site's address cannot be sent to Crossref",
  mode_unknown: "Doily's mode could not be confirmed",
  not_configured: 'DOI registration is not set up',
  unauthorized: "Doily does not accept this site's credentials",
  mode_not_approved: "Doily's mode for this site waits for approval",
  prefix_not_approved: 'The DOI prefix waits for approval in Doily',
  prefix_not_declared: 'The DOI prefix is not set up in Doily',
  prefix_mismatch: 'The DOI prefix is not set up in Doily',
  prefix_existing_only: 'The DOI prefix takes no new DOIs',
  daily_cap: "Doily's daily limit is reached",
  live_off: 'This Doily makes no live DOIs',
  no_credential: 'No Crossref account reaches the DOI prefix',
  ambiguous_credential: 'Several Crossref accounts reach the DOI prefix',
}

function problemFor(code: string, message: string | null, at: string | null): DoiProblem | null {
  const kind = errorKind(code)
  if (kind !== 'setup' && kind !== 'connection') return null
  const title =
    kind === 'connection'
      ? 'Doily cannot be reached'
      : (TITLES[code] ?? 'Doily refuses DOIs from this site')
  return { kind, code, title, detail: message, at }
}

/**
 * Who may be sent: every version of a preprint that is up or withdrawn. Of a purged preprint,
 * only a DOI Crossref has, or is about to have, and then only the reduced record a purge leaves
 * (input.ts): its old metadata never goes again, and a DOI it never registered is not made now.
 * Never a held row (`hold`: an OSF-era DOI Crossref has to move first, one whose record Doily
 * could not import whole, or one whose journal DOI doi.org doesn't know). `t`: an alias for
 * `version_dois`.
 */
export function sendable(t = 'version_dois'): string {
  return `(${t}.hold IS NULL
    AND (NOT EXISTS (SELECT 1 FROM preprints rp WHERE rp.id = ${t}.preprint_id AND rp.purged_at IS NOT NULL)
    OR (${t}.doi IS NOT NULL AND (${t}.status = 'registered' OR ${t}.deposit_status = 'queued'))))`
}

export interface DoiHealth {
  problem: DoiProblem | null
  /** DOIs owed to Doily: new, changed, or tried and waiting. */
  waiting: number
  /**
   * A public site whose Doily project is not live: the DOIs it makes are test DOIs. On purpose
   * before a cutover (next.psyarxiv.org), so a note, not a problem.
   */
  testMode: 'test' | 'simulated' | null
}

/**
 * The banner's problem, if any, and how many DOIs wait for it. Asks Doily for its mode (kept a
 * few minutes by the registrar) to check `APP_URL` before anything is sent.
 */
export async function doiHealth(
  deps: Pick<DoiDeps, 'db' | 'setup' | 'registrar' | 'appUrl'>,
): Promise<DoiHealth> {
  const mode = deps.registrar ? await deps.registrar.mode() : null
  const testMode = mode && mode !== 'live' && isPublicHttps(deps.appUrl) ? mode : null
  const health = (problem: DoiProblem | null, waiting: number) => ({ problem, waiting, testMode })
  const [waiting, errors] = await deps.db.batch([
    deps.db.prepare(`SELECT count(*) AS n FROM version_dois WHERE stale = 1 AND ${sendable()}`),
    deps.db.prepare(
      `SELECT error_code AS code, error AS message, error_at AS at FROM version_dois
       WHERE stale = 1 AND error_at IS NOT NULL AND ${sendable()}
       ORDER BY error_at DESC LIMIT 50`,
    ),
  ])
  const n = (waiting!.results[0] as { n: number } | undefined)?.n ?? 0
  if (deps.setup) return health(deps.setup, n)
  // Known live with a local address: wrong before any DOI is tried. (An unknown mode shows once
  // a send holds back for it.)
  const url = mode === 'live' ? appUrlProblem(deps.appUrl, mode) : null
  if (url) return health(problemFor('app_url', url, null), n)
  for (const e of errors!.results as {
    code: string | null
    message: string | null
    at: string
  }[]) {
    const problem = e.code ? problemFor(e.code, e.message, e.at) : null
    if (problem) return health(problem, n)
  }
  return health(null, n)
}
