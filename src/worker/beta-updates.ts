/**
 * Beta testing updates, read for the testers' page and for Admin, Feedback. Credits are the
 * names of the people whose notes an update answers; the notes themselves stay with admins
 * (testers write them assuming other testers won't read them).
 */
import type { BetaUpdateKind } from '~/db/schema'
import type { BetaUpdate } from '~/shared/beta'

interface Row {
  id: string
  date: string
  kind: BetaUpdateKind
  title: string
  body: string | null
  place: string | null
  path: string | null
  feedbackIds: string
}

export async function listBetaUpdates(
  db: D1Database,
  viewerId: string,
  { admin = false }: { admin?: boolean } = {},
): Promise<BetaUpdate[]> {
  const [updates, credits] = await db.batch([
    db.prepare(
      `SELECT id, date, kind, title, body, place, path, feedback_ids AS feedbackIds
       FROM beta_updates ORDER BY date DESC, created_at DESC`,
    ),
    // One row per update and person, earliest note first.
    db.prepare(
      `SELECT b.id AS updateId, u.id AS userId, u.name AS name, min(f.created_at) AS firstAt
       FROM beta_updates b, json_each(b.feedback_ids) j
       JOIN feedback f ON f.id = j.value
       JOIN users u ON u.id = f.user_id
       GROUP BY b.id, u.id ORDER BY firstAt`,
    ),
  ])
  const byUpdate = new Map<string, { userId: string; name: string }[]>()
  for (const r of credits!.results as { updateId: string; userId: string; name: string }[]) {
    byUpdate.set(r.updateId, [...(byUpdate.get(r.updateId) ?? []), r])
  }
  return (updates!.results as unknown as Row[]).map((r) => {
    const people = byUpdate.get(r.id) ?? []
    return {
      id: r.id,
      date: r.date,
      kind: r.kind,
      title: r.title,
      body: r.body,
      place: r.place,
      path: r.path,
      credits: people.map((p) => p.name),
      mine: people.some((p) => p.userId === viewerId),
      ...(admin ? { feedbackIds: JSON.parse(r.feedbackIds) as string[] } : {}),
    }
  })
}
