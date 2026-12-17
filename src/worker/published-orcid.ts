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
import { HAS_OWN_RECORD } from './catalog/own-record'
import { markDoisStaleStatement } from './dois/sync'
import type { WorkerEnv } from './env'
import { sameName } from './submissions/coauthors'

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
    .prepare(
      `SELECT orcid, name FROM users WHERE id = ? AND orcid_verified = 1 AND orcid IS NOT NULL`,
    )
    .bind(userId)
    .first<{ orcid: string; name: string | null }>()
  if (!u) return null
  const orcid = u.orcid

  // The account's author pages that are surely this person: an OSF one (claimed through the OSF
  // login, a verified ORCID iD, or by an admin), one with the account's name, or one already
  // carrying this iD. A page adopted by email under another name may be someone else's (a shared
  // lab inbox, a mistyped address), so it gets no iD, as adoption decided (coauthors.ts).
  const { results: pages } = await db
    .prepare(`SELECT id, name, orcid FROM people WHERE user_id = ?`)
    .bind(userId)
    .all<{ id: string; name: string; orcid: string | null }>()
  const sure = JSON.stringify(
    pages
      .filter((p) => p.id.startsWith('osf:') || p.orcid === orcid || sameName(p, { name: u.name }))
      .map((p) => p.id),
  )

  // The account's entries with no iD, on versions where nobody has it yet and where the account
  // is listed once (counted by account: one person may have two author pages on a version).
  const fillable = `va.orcid IS NULL
    AND va.person_id IN (SELECT value FROM json_each(?3))
    AND NOT EXISTS (SELECT 1 FROM version_authors o
                    WHERE o.version_id = va.version_id AND o.orcid = ?2)
    AND (SELECT count(*) FROM version_authors d JOIN people dp ON dp.id = d.person_id
         WHERE d.version_id = va.version_id AND dp.user_id = ?1) = 1`
  const pageless = `user_id = ?1 AND orcid IS NULL AND id IN (SELECT value FROM json_each(?3))
    AND NOT EXISTS (SELECT 1 FROM people o WHERE o.orcid = ?2 AND o.user_id IS NOT ?1)`

  // What would change, read first (most sign-ins: nothing).
  const [entryRows, pageRows] = await db.batch([
    db
      .prepare(
        `SELECT va.version_id, va.position, pv.preprint_id, pv.version,
           (SELECT max(x.version) FROM preprint_versions x WHERE x.preprint_id = pv.preprint_id)
             AS latest
         FROM version_authors va JOIN preprint_versions pv ON pv.id = va.version_id
         WHERE ${fillable} ORDER BY pv.preprint_id, pv.version`,
      )
      .bind(userId, orcid, sure),
    db.prepare(`SELECT id FROM people WHERE ${pageless}`).bind(userId, orcid, sure),
  ])
  const entries = (entryRows!.results ?? []) as {
    version_id: string
    position: number
    preprint_id: string
    version: number
    latest: number
  }[]
  const people = ((pageRows!.results ?? []) as { id: string }[]).map((p) => p.id)
  if (!entries.length && !people.length) return null

  // Preprints whose records change: those with an entry filled, and those with a version that has
  // no entries of its own and so reads its authors' pages (an older OSF import).
  const touched = new Map<string, { latest: number; versions: number[] }>()
  for (const e of entries) {
    const p = touched.get(e.preprint_id) ?? { latest: e.latest, versions: [] }
    if (!p.versions.includes(e.version)) p.versions.push(e.version)
    touched.set(e.preprint_id, p)
  }
  if (people.length) {
    const { results } = await db
      .prepare(
        `SELECT DISTINCT pa.preprint_id,
           (SELECT max(x.version) FROM preprint_versions x WHERE x.preprint_id = pa.preprint_id)
             AS latest
         FROM preprint_authors pa
         WHERE pa.person_id IN (SELECT value FROM json_each(?))
           AND EXISTS (SELECT 1 FROM preprint_versions pv
                       WHERE pv.preprint_id = pa.preprint_id AND NOT ${HAS_OWN_RECORD('pv')})`,
      )
      .bind(JSON.stringify(people))
      .all<{ preprint_id: string; latest: number }>()
    for (const r of results)
      if (!touched.has(r.preprint_id))
        touched.set(r.preprint_id, { latest: r.latest, versions: [] })
  }
  const preprints = [...touched.keys()]

  // One transaction: the iDs, each preprint's event, its DOIs queued to go again (the sweep sends
  // them, dois/sync.ts), and the account's event.
  const perPreprint = JSON.stringify(
    preprints.map((id) => ({ id, versions: touched.get(id)!.versions })),
  )
  await db.batch([
    // Only the entries and pages read above, so what is queued is exactly what is written.
    db
      .prepare(
        `UPDATE version_authors AS va SET orcid = ?2 WHERE ${fillable}
           AND (va.version_id, va.position) IN
             (SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]') FROM json_each(?4))`,
      )
      .bind(userId, orcid, sure, JSON.stringify(entries.map((e) => [e.version_id, e.position]))),
    db
      .prepare(
        `UPDATE people SET orcid = ?2, orcid_verified = 1
         WHERE ${pageless} AND id IN (SELECT value FROM json_each(?4))`,
      )
      .bind(userId, orcid, sure, JSON.stringify(people)),
    db
      .prepare(
        `INSERT INTO events (id, entity_type, entity_id, actor_id, kind, data)
         SELECT lower(hex(randomblob(16))), 'preprint', json_extract(value, '$.id'), NULL,
           'author_orcid_added',
           json_object('userId', ?1, 'orcid', ?2, 'versions', json(json_extract(value, '$.versions')))
         FROM json_each(?3)`,
      )
      .bind(userId, orcid, perPreprint),
    markDoisStaleStatement(db, preprints),
    db
      .prepare(
        `INSERT INTO events (id, entity_type, entity_id, actor_id, kind, data)
         VALUES (?, 'user', ?, NULL, 'orcid.spread', ?)`,
      )
      .bind(
        crypto.randomUUID(),
        userId,
        JSON.stringify({ orcid, entries: entries.length, preprints, people }),
      ),
  ])

  // This data center's copies; the others catch up within the record policy's window.
  if (typeof caches !== 'undefined') {
    await purge(env, [
      ...[...touched].flatMap(([id, p]) => recordPathsFor(id, p.latest)),
      // As written and as the site asks for it (`osf%3Aabc`): the cache keys the raw path.
      ...people.flatMap((id) => [
        `/api/v1/authors/${id}`,
        `/api/v1/authors/${encodeURIComponent(id)}`,
      ]),
    ]).catch((err) => console.error('[orcid] purge failed', err))
  }

  return {
    orcid,
    entries: entries.map((e) => `${e.version_id}:${e.position}`),
    preprints,
    people,
  }
}
