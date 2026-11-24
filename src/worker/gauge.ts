/**
 * Downloads and in-page reads sent to Gauge from the server (kf/gauge@1), signed with the
 * site's secret in `KF_GAUGE_URL`, as well as counted here (usage.ts): the site's own numbers
 * stay the public ones, since they carry OSF's history. Gauge leaves bots out by user agent.
 * Off when the console gave no `KF_GAUGE_URL` (local development, an environment without it).
 */
import type { Context } from 'hono'

import type { AppEnv } from './env'

export function sendGaugeEvent(
  c: Context<AppEnv>,
  e: { preprintId: string; version: number; kind: 'download' | 'read' },
): void {
  const raw = c.env.KF_GAUGE_URL
  if (!raw) return
  let endpoint: string
  let auth: string
  try {
    const u = new URL(raw)
    auth = btoa(`${decodeURIComponent(u.username)}:${decodeURIComponent(u.password)}`)
    endpoint = new URL('/v1/e', u.origin).toString()
  } catch {
    return
  }
  const cf = (c.req.raw as { cf?: { country?: string } }).cf
  const body = {
    // Gauge's kinds are view, download, search and custom: a read in the page's viewer is custom.
    kind: e.kind === 'download' ? 'download' : 'custom',
    name: e.kind === 'download' ? 'manuscript' : 'read',
    subject: `preprint:${e.preprintId}_v${e.version}`,
    path: new URL(c.req.url).pathname,
    hostname: new URL(c.req.url).hostname,
    ...(c.req.header('Referer') ? { referrer: c.req.header('Referer') } : {}),
    ...(cf?.country && /^[A-Z]{2}$/.test(cf.country) ? { country: cf.country } : {}),
    ...(c.req.header('User-Agent') ? { userAgent: c.req.header('User-Agent') } : {}),
  }
  const work = fetch(endpoint, {
    method: 'POST',
    headers: { authorization: `Basic ${auth}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
    .then((res) => {
      if (!res.ok) console.warn(`[gauge] event refused: ${res.status}`)
    })
    .catch((err) => console.warn('[gauge] event failed', err))
  try {
    c.executionCtx.waitUntil(work)
  } catch {
    // No execution context (tests): let it run.
  }
}
