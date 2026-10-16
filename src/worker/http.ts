/**
 * One error type and one response shape for the whole API.
 *
 * Handlers throw; `onError` in index.ts renders. A route then reads as its happy path with
 * guards that bail out, and the JSON shape is decided in exactly one place.
 */
import type { Context } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { z } from 'zod'

import type { AppEnv } from './env'

/** Extra keys are merged into the body, for things like `hint` or `issues`. */
export class HttpError extends Error {
  constructor(
    readonly status: ContentfulStatusCode,
    message: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message)
    this.name = 'HttpError'
  }
}

/**
 * Parse and validate a JSON body, or throw a 422 carrying the issues.
 *
 * A missing or unparseable body becomes `{}` so the schema decides what's required — "no
 * body at all" and "body missing a field" then fail the same legible way.
 */
export async function readBody<S extends z.ZodType>(
  c: Context<AppEnv>,
  schema: S,
): Promise<z.infer<S>> {
  const parsed = schema.safeParse(await c.req.json().catch(() => ({})))
  if (!parsed.success) {
    // The first issue goes in the message: clients show `error`, and "Invalid body" alone
    // tells an editor nothing about which field to fix.
    const first = parsed.error.issues[0]
    const where = first?.path.length ? `${first.path.join('.')}: ` : ''
    throw new HttpError(422, first ? `${where}${first.message}` : 'Invalid body', {
      issues: parsed.error.issues,
    })
  }
  return parsed.data as z.infer<S>
}

/** A bounded integer query param. Query strings are strings; NaN must not leak into SQL. */
export function intParam(raw: string | undefined, fallback: number, max: number): number {
  const n = Number(raw ?? fallback)
  if (!Number.isFinite(n)) return fallback
  return Math.min(Math.max(Math.trunc(n), 0), max)
}

/** SQLite stores our timestamps as `YYYY-MM-DD HH:MM:SS` in UTC. One writer for all of them. */
export function now(): string {
  return new Date().toISOString().slice(0, 19).replace('T', ' ')
}
