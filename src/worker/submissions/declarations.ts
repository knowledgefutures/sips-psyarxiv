/**
 * Declarations (#195): the wording's versions, and the check at submit. Nothing is stored before
 * submitting; a submit or resubmit names the version it answered and the answers, and is refused
 * unless that is the current version and every answer is Yes.
 */
import type { DeclarationAnswers, DeclarationRecord, DeclarationSet } from '~/shared/declarations'
import { allConfirmed } from '~/shared/declarations'

import { HttpError } from '../http'

interface Row {
  id: string
  version: number
  statements: string
  created_at: string
  created_by_name?: string | null
}

const toSet = (r: Row): DeclarationSet => ({
  id: r.id,
  version: r.version,
  statements: JSON.parse(r.statements) as string[],
  createdAt: r.created_at,
  ...(r.created_by_name !== undefined ? { createdByName: r.created_by_name } : {}),
})

export async function currentDeclarations(db: D1Database): Promise<DeclarationSet | null> {
  const r = await db
    .prepare(
      'SELECT id, version, statements, created_at FROM declaration_sets ORDER BY version DESC LIMIT 1',
    )
    .first<Row>()
  return r ? toSet(r) : null
}

/** Every version, newest first, with who wrote it. */
export async function allDeclarations(db: D1Database): Promise<DeclarationSet[]> {
  const { results } = await db
    .prepare(
      `SELECT d.id, d.version, d.statements, d.created_at, u.name AS created_by_name
       FROM declaration_sets d LEFT JOIN users u ON u.id = d.created_by ORDER BY d.version DESC`,
    )
    .all<Row>()
  return results.map(toSet)
}

/** A new version of the wording, which is then the one asked. */
export async function saveDeclarations(
  db: D1Database,
  statements: string[],
  userId: string,
): Promise<DeclarationSet> {
  const clean = statements.map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean)
  if (!clean.length) throw new HttpError(422, 'Keep at least one statement.')
  const current = await currentDeclarations(db)
  if (current && JSON.stringify(current.statements) === JSON.stringify(clean)) return current
  const id = crypto.randomUUID()
  await db
    .prepare(
      `INSERT INTO declaration_sets (id, version, statements, created_by)
       VALUES (?, coalesce((SELECT max(version) FROM declaration_sets), 0) + 1, ?, ?)`,
    )
    .bind(id, JSON.stringify(clean), userId)
    .run()
  return (await currentDeclarations(db))!
}

/** The version a submit confirmed, or why it can't go. */
export async function checkDeclarations(
  db: D1Database,
  given: DeclarationAnswers | undefined,
): Promise<DeclarationSet> {
  const current = await currentDeclarations(db)
  if (!current) throw new HttpError(500, 'The declarations are missing. Tell the PsyArXiv team.')
  if (!given) {
    throw new HttpError(422, 'Confirm the declarations before submitting.', {
      missing: [{ key: 'declarations', label: 'Confirm the declarations', step: 'declarations' }],
    })
  }
  if (given.setId !== current.id) {
    throw new HttpError(
      409,
      'The declarations have been updated since you opened this page. Read them again and confirm.',
      { declarations: current },
    )
  }
  if (!allConfirmed(current, given.answers)) {
    throw new HttpError(422, 'Every declaration must be confirmed to submit.')
  }
  return current
}

/** What moderators see of a submission's declarations. */
export async function declarationRecord(
  db: D1Database,
  sub: { declaration_set_id: string | null; declared_at: string | null },
): Promise<DeclarationRecord | null> {
  if (!sub.declaration_set_id || !sub.declared_at) return null
  const [set, current] = await Promise.all([
    db
      .prepare('SELECT id, version, statements, created_at FROM declaration_sets WHERE id = ?')
      .bind(sub.declaration_set_id)
      .first<Row>(),
    currentDeclarations(db),
  ])
  if (!set) return null
  return {
    at: sub.declared_at,
    version: set.version,
    statements: JSON.parse(set.statements) as string[],
    current: current?.id === set.id,
  }
}
