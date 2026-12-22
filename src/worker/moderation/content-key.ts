/**
 * A key for what a submission says: its details, file, authors and subjects. The review screen
 * gets the key of the content it shows, sends it back with the decision, and an accept publishes
 * only content with that key (publish.ts).
 */
import { sha256Hex } from '../crypto'

/** Columns that move without the content changing. Any other column counts as content. */
const SUBMISSION_BOOKKEEPING = new Set([
  'state',
  'preprint_id',
  'version',
  'submitted_at',
  'declaration_set_id',
  'declared_at',
  'declared_by',
  'decided_at',
  'decided_by',
  'claimed_by',
  'claimed_at',
  'appeal_state',
  'appeal_at',
  'created_at',
  'updated_at',
])
/** Author rows get new ids on each save, and their account, catalog person and access later. */
const AUTHOR_BOOKKEEPING = new Set(['id', 'submission_id', 'user_id', 'person_id', 'access'])

const content = (row: object, bookkeeping: Set<string>) =>
  Object.entries(row)
    .filter(([column]) => !bookkeeping.has(column))
    .sort(([a], [b]) => (a < b ? -1 : 1))

/** From whole rows (`SELECT *`), the authors in order. */
export function contentKey(
  submission: object,
  authors: object[],
  subjectIds: string[],
): Promise<string> {
  return sha256Hex(
    JSON.stringify([
      content(submission, SUBMISSION_BOOKKEEPING),
      authors.map((a) => content(a, AUTHOR_BOOKKEEPING)),
      [...subjectIds].sort(),
    ]),
  )
}
