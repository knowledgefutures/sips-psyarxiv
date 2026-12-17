/**
 * A verified ORCID iD reaches the account's published versions.
 *
 * A published version's author list stays as accepted: names, order and who is listed never
 * change. The one exception (Travis, 2026-12-16) is a verified ORCID iD linked after publication:
 * it is added to the account's entries that have none, on every version, so the preprint page,
 * exports and Crossref (each DOI is sent again) carry it. It only makes verified author metadata
 * richer. A typed iD never spreads, and one an entry already has is never replaced.
 *
 * Which entries are the account's is what `people.user_id` says: set by the OSF claim, by
 * adoption by verified email at sign-in (submissions/coauthors.ts), or by an admin. Nothing here
 * matches by name. Safe to run any number of times; only the first run after a change writes.
 */
import { purge, recordPathsFor } from './cache'
import { markDoisStale } from './dois/sync'
import type { WorkerEnv } from './env'

export interface SpreadResult {
  orcid: string
  /** Author entries that took the iD, as `<versionId>:<position>`. */
  entries: string[]
  /** Preprints whose versions changed, with their DOI rows marked to be sent again. */
  preprints: string[]
  /** The account's catalog people (author pages) that took the iD. */
  people: string[]
}

/**
 * Give the account's verified ORCID iD to its author entries on published versions, and to its
 * author pages, where they have none. Null when the account has no verified iD or nothing to fill.
 *
 * Left alone: an entry on a version where someone else already carries the iD, or where the
 * account is listed twice (which entry would be ambiguous); an author page when another account's
 * page holds the iD.
 */
export async function spreadOrcid(
  env: Pick<WorkerEnv, 'DB' | 'APP_URL'>,
  userId: string,
): Promise<SpreadResult | null> {
  const db = env.DB
  const u = await db
    .prepare(`SELECT orcid FROM users WHERE id = ? AND orcid_verified = 1 AND orcid IS NOT NULL`)
    .bind(userId)
    .first<{ orcid: string }>()
  if (!u) return null
  const orcid = u.orcid

  const fillable = `va.orcid IS NULL
    AND va.person_id IN (SELECT id FROM people WHERE user_id = ?1)
    AND NOT EXISTS (SELECT 1 FROM version_authors o
                    WHERE o.version_id = va.version_id AND o.orcid = ?2)
    AND (SELECT count(*) FROM version_authors d
         WHERE d.version_id = va.version_id AND d.person_id = va.person_id) = 1`

  // A cheap read first: most sign-ins have nothing to fill.
  const waitingEntry = await db
    .prepare(`SELECT 1 FROM version_authors va WHERE ${fillable} LIMIT 1`)
    .bind(userId, orcid)
    .first()
  const pageless = `user_id = ?1 AND orcid IS NULL
    AND NOT EXISTS (SELECT 1 FROM people o WHERE o.orcid = ?2 AND o.user_id IS NOT ?1)`
  const waitingPage = await db
    .prepare(`SELECT 1 FROM people WHERE ${pageless} LIMIT 1`)
    .bind(userId, orcid)
    .first()
  if (!waitingEntry && !waitingPage) return null

  const [filled, pages] = await db.batch([
    db
      .prepare(
        `UPDATE version_authors AS va SET orcid = ?2 WHERE ${fillable}
         RETURNING version_id, position`,
      )
      .bind(userId, orcid),
    db
      .prepare(`UPDATE people SET orcid = ?2, orcid_verified = 1 WHERE ${pageless} RETURNING id`)
      .bind(userId, orcid),
  ])
  const entries = (filled!.results as { version_id: string; position: number }[]) ?? []
  const people = ((pages!.results as { id: string }[]) ?? []).map((p) => p.id)

  // Version id → preprint and version number, and each preprint's latest version (for its cache).
  const touched = new Map<string, { latest: number; versions: number[] }>()
  if (entries.length) {
    const { results } = await db
      .prepare(
        `SELECT pv.preprint_id, pv.version,
           (SELECT max(v.version) FROM preprint_versions v WHERE v.preprint_id = pv.preprint_id)
             AS latest
         FROM preprint_versions pv WHERE pv.id IN (SELECT value FROM json_each(?))
         ORDER BY pv.preprint_id, pv.version`,
      )
      .bind(JSON.stringify([...new Set(entries.map((e) => e.version_id))]))
      .all<{ preprint_id: string; version: number; latest: number }>()
    for (const r of results) {
      const p = touched.get(r.preprint_id) ?? { latest: r.latest, versions: [] }
      p.versions.push(r.version)
      touched.set(r.preprint_id, p)
    }
  }

  // Each preprint's history and DOIs: the sweep sends the marked DOIs (dois/sync.ts).
  for (const [preprintId, { versions }] of touched) {
    await db
      .prepare(
        `INSERT INTO events (id, entity_type, entity_id, actor_id, kind, data)
         VALUES (?, 'preprint', ?, NULL, 'author_orcid_added', ?)`,
      )
      .bind(crypto.randomUUID(), preprintId, JSON.stringify({ userId, orcid, versions }))
      .run()
    await markDoisStale(db, preprintId)
  }
  const preprints = [...touched.keys()]
  await db
    .prepare(
      `INSERT INTO events (id, entity_type, entity_id, actor_id, kind, data)
       VALUES (?, 'user', ?, NULL, 'orcid.spread', ?)`,
    )
    .bind(
      crypto.randomUUID(),
      userId,
      JSON.stringify({
        orcid,
        entries: entries.length,
        preprints,
        people,
      }),
    )
    .run()

  // This data center's copies; the others catch up within the record policy's window.
  if (typeof caches !== 'undefined') {
    await purge(env, [
      ...[...touched].flatMap(([id, p]) => recordPathsFor(id, p.latest)),
      ...people.map((id) => `/api/v1/authors/${id}`),
    ]).catch((err) => console.error('[orcid] purge failed', err))
  }

  return {
    orcid,
    entries: entries.map((e) => `${e.version_id}:${e.position}`),
    preprints,
    people,
  }
}
