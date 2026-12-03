#!/usr/bin/env node
/**
 * OSF's moderation history since an earlier scrape, as insert-only SQL for D1: what build.mjs
 * would add for the versions and withdrawal requests that changed, with the same ids, and nothing
 * deleted or replaced.
 *
 *   OSF_SINCE=2026-10-17 OSF_OUT=~/psyarxiv-osf-delta node tools/osf/scrape.mjs \
 *     preprints contributors withdrawals withdrawal_actions moderators taxonomy version_actions
 *   OSF_SINCE=2026-10-17 node tools/osf/delta.mjs        # → data/import-osf-delta
 *   PSYARXIV_D1=kf-sips-psyarxiv--staging--db node tools/import/load.mjs --remote --dir data/import-osf-delta
 *
 * Reads the delta scrape (`OSF_DELTA`, default `~/psyarxiv-osf-delta`) and, for context, the full
 * scrape the catalog was imported from (`OSF_OUT`, default `~/psyarxiv-osf`): which works were
 * public, and which already had an OSF withdraw action. A delta version replaces the full
 * scrape's copy of it.
 *
 * Writes, each `ON CONFLICT DO NOTHING`, so a row already there (from the full import or the
 * rolling sync) stays as it is:
 *
 *  - `submissions` (`source = 'osf'`) for rejected, pending and canceled versions that changed,
 *    with their authors and subjects, and `people` for those authors and the moderators.
 *  - `events` for every review action on a changed version (`osf-act-<id>`), on its history
 *    submission or on its preprint, as build.mjs maps them.
 *  - `withdrawal_requests` created or changed since then, and their events.
 *
 * What insert-only cannot do is printed, not written: rows the full import wrote whose state
 * OSF has since changed (a submission pending then and decided now, a withdrawal request decided
 * since). `--updates` writes those as guarded `UPDATE … WHERE state = 'pending'` statements into
 * `data/import-osf-delta-updates`, to load separately once agreed.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { gunzipSync } from 'node:zlib'

import {
  base,
  clean,
  currentAffiliation,
  groupWorks,
  json,
  osfNames,
  PEOPLE_INSERT,
  peopleRegistry,
  q,
  row,
  submissionId,
  submissionSql,
  SUBMISSION_AUTHOR_INSERT,
  SUBMISSION_INSERT,
  SUBMISSION_SUBJECT_INSERT,
  ts,
  unescapeOsf,
  versionSubmission,
} from './model.mjs'

const home = (p) => resolve(p.replace(/^~/, homedir()))
const FULL = home(process.env.OSF_OUT ?? '~/psyarxiv-osf')
const DELTA = home(process.env.OSF_DELTA ?? '~/psyarxiv-osf-delta')
const SINCE = process.env.OSF_SINCE
if (!SINCE || Number.isNaN(Date.parse(SINCE))) throw new Error('OSF_SINCE (a date) is required')
const OUT = resolve(import.meta.dirname, '../../data/import-osf-delta')
const UPDATES_OUT = resolve(import.meta.dirname, '../../data/import-osf-delta-updates')
const WRITE_UPDATES = process.argv.includes('--updates')
// Small statements and small files: production is live, and each file is one transaction.
const STATEMENT_BYTES = 90_000
const FILE_BYTES = 1_000_000
const IGNORE = 'ON CONFLICT DO NOTHING'

// --- Reading ------------------------------------------------------------------

const reader = (root) => ({
  read: (path) =>
    unescapeOsf(JSON.parse(gunzipSync(readFileSync(join(root, path))).toString('utf8'))),
  pages: (dir) =>
    existsSync(join(root, dir))
      ? readdirSync(join(root, dir))
          .filter((f) => f.endsWith('.json.gz'))
          .sort()
      : [],
})
const full = reader(FULL)
const delta = reader(DELTA)
const changedSince = (...dates) =>
  dates.filter(Boolean).some((d) => Date.parse(d.endsWith('Z') ? d : `${d}Z`) >= Date.parse(SINCE))

console.time('read')
// The full scrape's versions, slimmed to what grouping works needs; the delta's whole.
const versions = new Map()
const fullState = new Map()
for (const f of full.pages('preprints')) {
  for (const r of full.read(`preprints/${f}`).data) {
    const a = r.attributes
    fullState.set(r.id, a.reviews_state)
    versions.set(r.id, {
      id: r.id,
      attributes: {
        version: a.version,
        reviews_state: a.reviews_state,
        date_published: a.date_published,
      },
    })
  }
}
const changed = new Map()
for (const f of delta.pages('preprints'))
  for (const r of delta.read(`preprints/${f}`).data) changed.set(r.id, r)
for (const [id, v] of changed) versions.set(id, v)

const extraContributors = new Map()
for (const f of delta.pages('contributors'))
  extraContributors.set(f.replace('.json.gz', ''), delta.read(`contributors/${f}`).data)

const actionById = new Map()
let actionErrors = 0
for (const f of delta.pages('version_actions')) {
  const page = delta.read(`version_actions/${f}`)
  if (page.error) actionErrors++
  for (const a of page.data ?? []) actionById.set(a.id, a)
}
const actions = [...actionById.values()]
const missingActions = [...changed.keys()].filter(
  (id) => !existsSync(join(DELTA, `version_actions/${id}.json.gz`)),
).length

// Works with an OSF withdraw action, in the full scrape or the delta (see build.mjs).
const withdrawActionOn = new Set()
for (const [r, dir] of [
  [full, 'actions'],
  [full, 'version_actions'],
]) {
  for (const f of r.pages(dir))
    for (const a of r.read(`${dir}/${f}`).data ?? [])
      if (a.attributes.trigger === 'withdraw')
        withdrawActionOn.add(base(a.relationships?.target?.data?.id ?? ''))
}
for (const a of actions)
  if (a.attributes.trigger === 'withdraw')
    withdrawActionOn.add(base(a.relationships?.target?.data?.id ?? ''))

const allRequests = delta.pages('withdrawals').flatMap((f) => delta.read(`withdrawals/${f}`).data)
const requests = allRequests.filter((r) =>
  changedSince(r.attributes.created, r.attributes.modified, r.attributes.date_last_transitioned),
)
const requestActions = new Map()
for (const f of delta.pages('withdrawal_actions'))
  requestActions.set(f.replace('.json.gz', ''), delta.read(`withdrawal_actions/${f}`).data ?? [])
const fullRequestState = new Map()
for (const f of full.pages('withdrawals'))
  for (const r of full.read(`withdrawals/${f}`).data)
    fullRequestState.set(r.id, r.attributes.machine_state)

const taxonomy = delta.pages('taxonomy').flatMap((f) => delta.read(`taxonomy/${f}`).data)
const moderators = delta.pages('moderators').flatMap((f) => delta.read(`moderators/${f}`).data)
console.timeEnd('read')
console.log(
  `${versions.size} versions (${changed.size} changed since ${SINCE}), ${actions.length} actions on them, ${requests.length} of ${allRequests.length} withdrawal requests changed`,
)
if (missingActions || actionErrors)
  console.log(
    `WARNING: ${missingActions} changed versions without actions, ${actionErrors} with errors`,
  )

// --- People ---------------------------------------------------------------------

const { people, authorsOf: authorsWith } = peopleRegistry()
const authorsOf = (v) => authorsWith(v, extraContributors)
for (const m of moderators) {
  const u = m.embeds?.user?.data
  const id = `osf:${u?.id ?? m.id}`
  if (people.has(id)) continue
  const a = u?.attributes ?? {}
  people.set(id, {
    id,
    name: clean(a.full_name) || clean(m.attributes.full_name),
    ...osfNames(a),
    orcid: a.external_identity?.ORCID?.id ?? null,
    orcidVerified: a.external_identity?.ORCID?.status === 'VERIFIED',
    createdAt: ts(a.date_registered),
    affiliation: currentAffiliation(a.employment),
    profile: null,
    unregistered: false,
  })
}

// --- Actions by version, and who submitted (as build.mjs) ---------------------------

const actionsByVersion = new Map()
for (const a of actions) {
  const t = a.relationships?.target?.data?.id
  if (!t) continue
  if (!actionsByVersion.has(t)) actionsByVersion.set(t, [])
  actionsByVersion.get(t).push(a)
}
for (const list of actionsByVersion.values())
  list.sort((a, b) => a.attributes.date_created.localeCompare(b.attributes.date_created))
const submitterOf = (versionId) => {
  const s = actionsByVersion.get(versionId)?.find((a) => a.attributes.trigger === 'submit')
  if (s) return `osf:${s.relationships.creator.data.id}`
  const v = versions.get(versionId)
  const list = extraContributors.get(versionId) ?? v?.embeds?.contributors?.data ?? []
  const admin = [...list]
    .sort((a, b) => (a.attributes?.index ?? 0) - (b.attributes?.index ?? 0))
    .find((c) => c.attributes?.permission === 'admin')
  const id = admin?.relationships?.users?.data?.id ?? admin?.embeds?.users?.data?.id
  return id ? `osf:${id}` : null
}

// --- Works, and the history submissions that changed ----------------------------------

const { catalog, history } = groupWorks(versions.values())
const catalogIds = new Set(catalog.map((w) => w.id))
const subjectKnown = new Set(taxonomy.map((t) => t.id))
const subjectIds = (v) =>
  [...new Set((v.attributes.subjects ?? []).flat().map((s) => s.id))].filter((s) =>
    subjectKnown.has(s),
  )

const submissionIdOf = new Map()
for (const { v } of history) submissionIdOf.set(v.id, submissionId(v.id))

const submissionRows = []
const submissionAuthorRows = []
const submissionSubjectRows = []
const submissions = []
for (const { v, workIsPublic } of history) {
  if (!changed.has(v.id)) continue
  const s = versionSubmission(v, {
    preprintId: workIsPublic ? base(v.id) : null,
    submitter: submitterOf(v.id),
    actions: actionsByVersion.get(v.id),
    authors: authorsOf(v),
    subjects: subjectIds(v),
    people,
  })
  submissions.push(s.submission)
  const sql = submissionSql(s)
  submissionRows.push(sql.submission)
  submissionAuthorRows.push(...sql.authors)
  submissionSubjectRows.push(...sql.subjects)
}

// --- Events (as build.mjs) -------------------------------------------------------------

const eventRows = []
const eventSamples = []
const referencedPreprints = new Set()
let orphanActions = 0
for (const a of actions) {
  const t = a.relationships?.target?.data?.id
  if (!t) continue
  let entityType
  let entityId
  if (submissionIdOf.has(t)) {
    entityType = 'submission'
    entityId = submissionIdOf.get(t)
  } else if (catalogIds.has(base(t))) {
    entityType = 'preprint'
    entityId = base(t)
    referencedPreprints.add(entityId)
  } else {
    orphanActions++
    continue
  }
  const at = a.attributes
  const toState =
    entityType === 'submission' && at.to_state === 'withdrawn' ? 'canceled' : at.to_state
  const e = {
    id: `osf-act-${a.id}`,
    entityType,
    entityId,
    actorId: `osf:${a.relationships.creator.data.id}`,
    kind: `osf_${at.trigger}`,
    fromState: at.from_state,
    toState,
    publicMessage: clean(at.comment) || null,
    data: { source: 'osf', version: Number(t.split('_v')[1] ?? 1), osfVersion: t },
    createdAt: ts(at.date_created),
  }
  eventSamples.push(e)
  eventRows.push(eventRow(e))
}

function eventRow(e) {
  return row(
    q(e.id),
    q(e.entityType),
    q(e.entityId),
    q(e.actorId),
    q(e.kind),
    q(e.fromState),
    q(e.toState),
    q(e.publicMessage),
    'NULL',
    json(e.data),
    q(e.createdAt),
  )
}

const REQUEST_STATE = { accepted: 'approved', rejected: 'declined', pending: 'pending' }
const requestRows = []
const requestSamples = []
for (const r of requests) {
  const a = r.attributes
  const t = r.relationships?.target?.data?.id
  if (!t) continue
  const acts = requestActions.get(r.id) ?? []
  const decision = acts.find((x) => ['accept', 'reject'].includes(x.attributes.trigger))
  if (!catalogIds.has(base(t)) && submissionIdOf.has(t)) {
    const e = {
      id: `osf-req-cancel-${r.id}`,
      entityType: 'submission',
      entityId: submissionIdOf.get(t),
      actorId: `osf:${r.relationships.creator.data.id}`,
      kind: 'canceled',
      fromState: 'pending',
      toState: 'canceled',
      publicMessage: clean(a.comment) || null,
      data: { source: 'osf', withdrawalRequestId: r.id },
      createdAt: ts(a.date_last_transitioned ?? a.created),
    }
    eventSamples.push(e)
    eventRows.push(eventRow(e))
    continue
  }
  referencedPreprints.add(base(t))
  const req = {
    id: r.id,
    preprintId: base(t),
    requesterId: `osf:${r.relationships.creator.data.id}`,
    reason: clean(a.comment) || '(no reason given)',
    state: REQUEST_STATE[a.machine_state] ?? 'pending',
    decidedBy: decision ? `osf:${decision.relationships?.creator?.data?.id}` : null,
    decidedAt: a.machine_state === 'pending' ? null : ts(a.date_last_transitioned),
    createdAt: ts(a.created),
    updatedAt: ts(a.modified),
  }
  requestSamples.push(req)
  requestRows.push(
    row(
      q(req.id),
      q(req.preprintId),
      q(req.requesterId),
      q(req.reason),
      q(req.state),
      q(req.decidedBy),
      q(req.decidedAt),
      q('osf'),
      q(req.createdAt),
      q(req.updatedAt),
    ),
  )
  if (
    decision?.attributes.trigger === 'accept' &&
    catalogIds.has(base(t)) &&
    !withdrawActionOn.has(base(t))
  ) {
    const e = {
      id: `osf-req-wd-${r.id}`,
      entityType: 'preprint',
      entityId: base(t),
      actorId: `osf:${decision.relationships?.creator?.data?.id ?? 'unknown'}`,
      kind: 'withdrawn',
      fromState: 'published',
      toState: 'withdrawn',
      publicMessage: clean(a.comment) || null,
      data: { source: 'osf', withdrawalRequestId: r.id, byRequest: true },
      createdAt: ts(decision.attributes.date_created),
    }
    eventSamples.push(e)
    eventRows.push(eventRow(e))
  }
  for (const x of acts) {
    const xa = x.attributes
    const kind =
      { submit: 'requested', accept: 'approved', reject: 'declined' }[xa.trigger] ??
      `osf_${xa.trigger}`
    const e = {
      id: `osf-req-${x.id}`,
      entityType: 'withdrawal',
      entityId: r.id,
      actorId: `osf:${x.relationships?.creator?.data?.id ?? 'unknown'}`,
      kind,
      fromState: REQUEST_STATE[xa.from_state] ?? xa.from_state,
      toState: REQUEST_STATE[xa.to_state] ?? xa.to_state,
      publicMessage: xa.trigger === 'reject' ? clean(xa.comment) || null : null,
      data: {
        source: 'osf',
        comment: xa.trigger === 'accept' ? clean(xa.comment) || undefined : undefined,
      },
      createdAt: ts(xa.date_created),
    }
    eventSamples.push(e)
    eventRows.push(eventRow(e))
  }
}

const peopleRows = [...people.values()].map((p) =>
  row(
    q(p.id),
    q(p.name),
    q(p.givenName),
    q(p.familyName),
    q(p.orcid),
    q(p.createdAt),
    p.orcidVerified ? 1 : 0,
    q(p.affiliation),
    p.profile ? q(JSON.stringify(p.profile)) : 'NULL',
  ),
)

// --- SQL out ------------------------------------------------------------------------

function writer(dir) {
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  let fileNo = 0
  let buf = []
  let bytes = 0
  const flush = () => {
    if (!buf.length) return
    writeFileSync(join(dir, `${String(fileNo).padStart(3, '0')}.sql`), buf.join('\n') + '\n')
    fileNo++
    buf = []
    bytes = 0
  }
  const stmt = (s) => {
    if (bytes && bytes + s.length > FILE_BYTES) flush()
    buf.push(s)
    bytes += s.length
  }
  const insertRows = (head, rows, tail = IGNORE) => {
    const end = `\n${tail};`
    let batch = []
    let size = head.length + end.length
    for (const r of rows) {
      if (batch.length && size + r.length > STATEMENT_BYTES) {
        stmt(`${head} VALUES\n${batch.join(',\n')}${end}`)
        batch = []
        size = head.length + end.length
      }
      batch.push(r)
      size += r.length + 2
    }
    if (batch.length) stmt(`${head} VALUES\n${batch.join(',\n')}${end}`)
  }
  return { stmt, insertRows, flush, files: () => fileNo }
}

const out = writer(OUT)
// INSERT OR IGNORE in model.mjs's heads would also hide a NOT NULL error; plain INSERT … ON
// CONFLICT DO NOTHING skips only rows already there.
const plain = (head) => head.replace(/^INSERT OR IGNORE INTO/, 'INSERT INTO')
out.insertRows(PEOPLE_INSERT, peopleRows)
out.insertRows(SUBMISSION_INSERT, submissionRows)
out.insertRows(SUBMISSION_AUTHOR_INSERT, submissionAuthorRows)
out.insertRows(plain(SUBMISSION_SUBJECT_INSERT), submissionSubjectRows)
out.insertRows(
  'INSERT INTO withdrawal_requests (id, preprint_id, requester_id, reason, state, decided_by, decided_at, source, created_at, updated_at)',
  requestRows,
)
out.insertRows(
  'INSERT INTO events (id, entity_type, entity_id, actor_id, kind, from_state, to_state, public_message, private_note, data, created_at)',
  eventRows,
)
out.flush()

// --- What insert-only leaves stale ------------------------------------------------------

// A version the full import kept as a pending submission that OSF has decided since.
const staleSubmissions = []
for (const [id, v] of changed) {
  if (fullState.get(id) !== 'pending' || v.attributes.reviews_state === 'pending') continue
  const s = submissions.find((x) => x.osfId === id)
  staleSubmissions.push({
    id: submissionId(id),
    osfId: id,
    now: v.attributes.reviews_state,
    submission: s ?? null,
  })
}
// A withdrawal request the full import kept as pending that OSF has decided since.
const staleRequests = requestSamples.filter(
  (r) => fullRequestState.get(r.id) === 'pending' && r.state !== 'pending',
)
if (WRITE_UPDATES) {
  const up = writer(UPDATES_OUT)
  for (const x of staleSubmissions) {
    // Rejected or canceled: the submission as build.mjs would write it now. Accepted: the
    // version is in the catalog (the sync brought it), and its old submission row is closed as
    // accepted by OSF's accept action rather than left pending.
    const accept = [...(actionsByVersion.get(x.osfId) ?? [])]
      .reverse()
      .find((a) => a.attributes.trigger === 'accept')
    const s = x.submission ?? {
      id: x.id,
      state: 'accepted',
      decidedAt: ts(accept?.attributes.date_created),
      decidedBy: accept ? `osf:${accept.relationships.creator.data.id}` : null,
      preprintId: base(x.osfId),
      updatedAt: ts(changed.get(x.osfId).attributes.date_modified),
    }
    up.stmt(
      `UPDATE submissions SET state = ${q(s.state)}, decided_at = ${q(s.decidedAt)}, decided_by = ${q(s.decidedBy)}, preprint_id = coalesce(preprint_id, ${q(s.preprintId)}), updated_at = ${q(s.updatedAt)} WHERE id = ${q(s.id)} AND source = 'osf' AND state = 'pending';`,
    )
  }
  for (const r of staleRequests) {
    up.stmt(
      `UPDATE withdrawal_requests SET state = ${q(r.state)}, decided_by = ${q(r.decidedBy)}, decided_at = ${q(r.decidedAt)}, updated_at = ${q(r.updatedAt)} WHERE id = ${q(r.id)} AND source = 'osf' AND state = 'pending';`,
    )
  }
  up.flush()
  console.log(`→ ${up.files()} update files in ${UPDATES_OUT}`)
}

// --- Report -----------------------------------------------------------------------------

const countBy = (xs, f) => xs.reduce((m, x) => ((m[f(x)] = (m[f(x)] ?? 0) + 1), m), {})
const summary = {
  since: SINCE,
  changedVersions: changed.size,
  changedByState: countBy([...changed.values()], (v) => v.attributes.reviews_state),
  rows: {
    people: peopleRows.length,
    submissions: submissionRows.length,
    submissionAuthors: submissionAuthorRows.length,
    submissionSubjects: submissionSubjectRows.length,
    withdrawalRequests: requestRows.length,
    events: eventRows.length,
  },
  submissionsByState: countBy(submissions, (s) => s.state),
  eventsByKind: countBy(eventSamples, (e) => `${e.entityType}:${e.kind}`),
  orphanActions,
  stale: {
    pendingSubmissionsNowDecided: countBy(staleSubmissions, (x) => x.now),
    pendingRequestsNowDecided: countBy(staleRequests, (r) => r.state),
  },
}
writeFileSync(
  join(OUT, 'summary.json'),
  JSON.stringify(
    {
      ...summary,
      referencedPreprints: [...referencedPreprints].sort(),
      submissionPreprints: [
        ...new Set(submissions.map((s) => s.preprintId).filter(Boolean)),
      ].sort(),
      staleSubmissions: staleSubmissions.map((x) => ({ id: x.id, now: x.now })),
      staleRequests: staleRequests.map((r) => r.id),
    },
    null,
    1,
  ),
)
writeFileSync(
  join(OUT, 'samples.json'),
  JSON.stringify({ submissions, events: eventSamples, requests: requestSamples }, null, 1),
)
console.log(JSON.stringify(summary, null, 1))
console.log(`→ ${out.files()} files in ${OUT}`)
