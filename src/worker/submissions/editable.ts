import { and, eq, inArray, sql } from 'drizzle-orm'
import type { BatchItem } from 'drizzle-orm/batch'

import * as schema from '~/db/schema'
import { ACTIONS } from '~/shared/workflow'

import type { Db } from '../db'
import { HttpError, now } from '../http'

export const NOT_EDITABLE = 'This submission can no longer be edited.'

/**
 * Edits are checked twice: `requireEditable` before the body is read, and these when they are
 * written. A save or upload started on a draft can finish after Submit, in another tab or on a
 * slow connection; without the second check it changed a pending submission, and Accept then
 * published a file no moderator had opened.
 */
export const editable = (id: string) =>
  and(eq(schema.submissions.id, id), inArray(schema.submissions.state, ACTIONS.edit.from))

/**
 * `statements` in one batch, only while the submission is editable. The batch opens with the
 * `updated_at` bump, which writes NULL into that NOT NULL column once the state has moved on:
 * the statement fails, and D1 rolls the whole batch back.
 */
export async function editBatch(
  d: Db,
  id: string,
  statements: BatchItem<'sqlite'>[],
): Promise<void> {
  const states = sql.join(
    ACTIONS.edit.from.map((st) => sql`${st}`),
    sql`, `,
  )
  const touch = d
    .update(schema.submissions)
    .set({ updatedAt: sql`CASE WHEN state IN (${states}) THEN ${now()} END` })
    .where(eq(schema.submissions.id, id))
  try {
    await d.batch([touch, ...statements])
  } catch (e) {
    if (/NOT NULL constraint failed: submissions\.updated_at/.test(String((e as Error)?.message))) {
      throw new HttpError(409, NOT_EDITABLE)
    }
    throw e
  }
}
