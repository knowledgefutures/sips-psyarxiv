/**
 * Claiming OSF-era records at sign-in.
 *
 * The import keeps OSF's people as `people` rows `osf:<guid>`, and each preprint's OSF submitter
 * as `preprints.osf_submitter_id` with no `submitter_id`. When someone signs in and KF Auth's
 * identities claim says which OSF account (GUID) or verified ORCID is theirs, the matching
 * people become theirs, and so do the preprints those people submitted. No email ever passes
 * between COS and us: the match is the login itself.
 *
 *  - `osf:<guid>` matches the OSF account linked on KF.
 *  - A verified ORCID matches an imported person whose ORCID OSF marked verified (OSF does so
 *    when the person signed in to OSF with it). A typed ORCID never claims anything.
 *  - A person already linked to another account is left alone and flagged for admins.
 *
 * Safe to run any number of times: every write is conditional on the row still being
 * unclaimed, and an event is logged only for what changed.
 */
import { fillOwnOrcid } from './submissions/orcid'

/** What KF Auth's `https://knowledgefutures.org/identities` claim says is linked. */
export interface Identities {
  osf?: string
  orcid?: string
}

export const IDENTITIES_CLAIM = 'https://knowledgefutures.org/identities'

const OSF_GUID = /^[a-z0-9]{5,10}$/i
const ORCID_ID = /^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/

/** The identities claim from userinfo, keeping only well-formed ids. */
export function readIdentities(info: Record<string, unknown>): Identities {
  const raw = info[IDENTITIES_CLAIM]
  if (!raw || typeof raw !== 'object') return {}
  const { osf, orcid } = raw as { osf?: unknown; orcid?: unknown }
  const out: Identities = {}
  if (typeof osf === 'string' && OSF_GUID.test(osf)) out.osf = osf.toLowerCase()
  if (typeof orcid === 'string' && ORCID_ID.test(orcid)) out.orcid = orcid
  return out
}

/** How a person came to be matched. */
export type ClaimVia = 'osf' | 'orcid' | 'admin'

export interface ClaimResult {
  /** People newly linked to the account by this run. */
  people: string[]
  /** Preprints whose submitter this run set to the account. */
  preprints: number
  /** People that matched but belong to another account (flagged for admins). */
  conflicts: { personId: string; userId: string }[]
}

interface ClaimOptions {
  /** Who did it: the person themselves at sign-in (default), or an admin. */
  actorId?: string | null
  /** An admin's claim by hand: these people, whatever the identities say. */
  personIds?: string[]
}

/** A random id in the shape `crypto.randomUUID()` gives, for rows written by SQL. */
const SQL_UUID = `lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))`

export async function claimOsfRecords(
  db: D1Database,
  userId: string,
  ids: Identities,
  opts: ClaimOptions = {},
): Promise<ClaimResult> {
  const actorId = opts.actorId === undefined ? userId : opts.actorId

  // Who matches, and how.
  const candidates = new Map<string, { userId: string | null; via: ClaimVia }>()
  const consider = (rows: { id: string; user_id: string | null }[], via: ClaimVia) => {
    for (const r of rows)
      if (!candidates.has(r.id)) candidates.set(r.id, { userId: r.user_id, via })
  }
  if (opts.personIds?.length) {
    const { results } = await db
      .prepare(`SELECT id, user_id FROM people WHERE id IN (SELECT value FROM json_each(?))`)
      .bind(JSON.stringify(opts.personIds))
      .all<{ id: string; user_id: string | null }>()
    consider(results, 'admin')
  }
  if (ids.osf) {
    const { results } = await db
      .prepare(`SELECT id, user_id FROM people WHERE id = ?`)
      .bind(`osf:${ids.osf}`)
      .all<{ id: string; user_id: string | null }>()
    consider(results, 'osf')
  }
  if (ids.orcid) {
    const { results } = await db
      .prepare(
        `SELECT id, user_id FROM people
         WHERE orcid = ? AND orcid_verified = 1 AND id LIKE 'osf:%'`,
      )
      .bind(ids.orcid)
      .all<{ id: string; user_id: string | null }>()
    consider(results, 'orcid')
  }

  // Link the unclaimed ones; a concurrent claim can't take a row twice (user_id IS NULL).
  const unclaimed = [...candidates].filter(([, c]) => c.userId === null).map(([id]) => id)
  const linked: string[] = []
  if (unclaimed.length) {
    const results = await db.batch(
      unclaimed.map((id) =>
        db
          .prepare(`UPDATE people SET user_id = ? WHERE id = ? AND user_id IS NULL`)
          .bind(userId, id),
      ),
    )
    results.forEach((r, i) => {
      if ((r.meta?.changes ?? 0) > 0) linked.push(unclaimed[i]!)
    })
  }

  // Anyone else's: flag once per person and account.
  const conflicts = [...candidates]
    .filter(([, c]) => c.userId !== null && c.userId !== userId)
    .map(([personId, c]) => ({ personId, userId: c.userId! }))
  for (const k of conflicts) {
    await flagOnce(db, userId, 'osf.claim_conflict', { personId: k.personId, linkedTo: k.userId })
  }

  // Every OSF person this account holds now, however it got them (earlier runs, an admin).
  const { results: owned } = await db
    .prepare(`SELECT id FROM people WHERE user_id = ? AND id LIKE 'osf:%'`)
    .bind(userId)
    .all<{ id: string }>()
  let preprints = 0
  if (owned.length) {
    const people = JSON.stringify(owned.map((p) => p.id))
    const unclaimedPreprints = `osf_submitter_id IN (SELECT value FROM json_each(?))
      AND (submitter_id IS NULL OR submitter_id = '')`
    // One event per preprint, written before the update that the same condition then sees.
    const [, update] = await db.batch([
      db
        .prepare(
          `INSERT INTO events (id, entity_type, entity_id, actor_id, kind, data)
           SELECT ${SQL_UUID}, 'preprint', id, ?, 'osf.claimed',
             json_object('userId', ?, 'personId', osf_submitter_id)
           FROM preprints WHERE ${unclaimedPreprints}`,
        )
        .bind(actorId, userId, people),
      db
        .prepare(`UPDATE preprints SET submitter_id = ? WHERE ${unclaimedPreprints}`)
        .bind(userId, people),
    ])
    preprints = update?.meta?.changes ?? 0
  }

  if (linked.length || preprints) {
    await db
      .prepare(
        `INSERT INTO events (id, entity_type, entity_id, actor_id, kind, data)
         VALUES (?, 'user', ?, ?, 'osf.claimed', ?)`,
      )
      .bind(
        crypto.randomUUID(),
        userId,
        actorId,
        JSON.stringify({
          people: linked.map((id) => ({ id, via: candidates.get(id)!.via })),
          preprints,
        }),
      )
      .run()
  }

  return { people: linked, preprints, conflicts }
}

/**
 * The sign-in claim again, from the OSF GUID and verified ORCID the account already holds
 * (`recordIdentities` stored them at sign-in): an OSF person imported after that sign-in, by a
 * later import or the rolling sync, becomes theirs without signing in again. Only one indexed
 * read when there is nothing new to claim; null then.
 */
export async function claimFromAccount(
  db: D1Database,
  userId: string,
): Promise<ClaimResult | null> {
  const u = await db
    .prepare(`SELECT osf_guid, orcid, orcid_verified FROM users WHERE id = ?`)
    .bind(userId)
    .first<{ osf_guid: string | null; orcid: string | null; orcid_verified: number }>()
  if (!u) return null
  const ids: Identities = {}
  if (u.osf_guid) ids.osf = u.osf_guid
  if (u.orcid && u.orcid_verified) ids.orcid = u.orcid
  if (!ids.osf && !ids.orcid) return null
  const waiting = await db
    .prepare(
      `SELECT 1 FROM people WHERE user_id IS NULL AND (id = ?
         OR (orcid = ? AND orcid_verified = 1 AND id LIKE 'osf:%')) LIMIT 1`,
    )
    .bind(ids.osf ? `osf:${ids.osf}` : null, ids.orcid ?? null)
    .first()
  if (!waiting) return null
  return claimOsfRecords(db, userId, ids)
}

/** An admin-facing flag on the account, logged once per (kind, person). */
async function flagOnce(
  db: D1Database,
  userId: string,
  kind: string,
  data: { personId?: string; guid?: string; linkedTo: string },
): Promise<void> {
  const key = data.personId ?? data.guid ?? ''
  const seen = await db
    .prepare(
      `SELECT 1 FROM events WHERE entity_type = 'user' AND entity_id = ? AND kind = ?
         AND coalesce(json_extract(data, '$.personId'), json_extract(data, '$.guid')) = ? LIMIT 1`,
    )
    .bind(userId, kind, key)
    .first()
  if (seen) return
  await db
    .prepare(
      `INSERT INTO events (id, entity_type, entity_id, actor_id, kind, data)
       VALUES (?, 'user', ?, NULL, ?, ?)`,
    )
    .bind(crypto.randomUUID(), userId, kind, JSON.stringify(data))
    .run()
}

/**
 * Keep the account's OSF GUID and verified ORCID in step with the identities claim, and say
 * which of them may claim. A GUID another account already holds is flagged and not used.
 */
export async function recordIdentities(
  db: D1Database,
  user: { id: string; osfGuid: string | null; orcid: string | null; orcidVerified: boolean },
  ids: Identities,
): Promise<Identities> {
  const usable: Identities = {}
  if (ids.osf) {
    if (user.osfGuid === ids.osf) {
      usable.osf = ids.osf
    } else {
      const holder = await db
        .prepare(`SELECT id FROM users WHERE osf_guid = ? AND id != ?`)
        .bind(ids.osf, user.id)
        .first<{ id: string }>()
      if (holder) {
        await flagOnce(db, user.id, 'osf.guid_conflict', { guid: ids.osf, linkedTo: holder.id })
      } else {
        await db
          .prepare(`UPDATE users SET osf_guid = ?, updated_at = datetime('now') WHERE id = ?`)
          .bind(ids.osf, user.id)
          .run()
        usable.osf = ids.osf
      }
    }
  }
  if (ids.orcid) {
    if (user.orcid !== ids.orcid || !user.orcidVerified) {
      await db
        .prepare(
          `UPDATE users SET orcid = ?, orcid_verified = 1, updated_at = datetime('now') WHERE id = ?`,
        )
        .bind(ids.orcid, user.id)
        .run()
      await fillOwnOrcid(db, user.id, ids.orcid)
    }
    usable.orcid = ids.orcid
  }
  return usable
}
