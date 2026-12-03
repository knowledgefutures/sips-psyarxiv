#!/usr/bin/env node
/**
 * Build the catalog and its history from the OSF scrape (tools/osf/scrape.mjs) as SQL for D1.
 *
 *   NODE_OPTIONS=--max-old-space-size=8192 node tools/osf/build.mjs
 *   node tools/import/load.mjs --local --dir data/import-osf      # then --remote
 *
 * Replaces everything imported from OSF — the demo snapshot's rows too (`source = 'osf'`,
 * `osf:`/`name:` people) — and leaves anything submitted here alone. What this site changed on
 * an imported preprint is kept and put back (`CLEAR_IMPORT`, `HOLD_LOCAL`, `RESTORE_LOCAL` in
 * model.mjs): a version accepted here, a claim, a base or journal-article DOI, a withdrawal
 * (with its files removed or not). The claim, the DOIs and the state go back in the same file as
 * the rows, so a withdrawn preprint is never up while the load runs. Re-run it as later scrape phases land (file
 * revisions fill in `preprint_versions.file_revisions`).
 *
 * What goes where:
 *
 *  - **Works** (`preprints`): every base guid with an accepted or withdrawn version. The current
 *    version is the highest accepted one (or the highest withdrawn, if none was accepted).
 *    `first_posted_at` is the earliest public version's date, so a 2019 paper versioned in
 *    2026 still counts as 2019.
 *  - **Versions** (`preprint_versions`): every public version, with its own DOI, file id,
 *    download link, public withdrawal reason, and — once scraped — its file revision count.
 *  - **People**: registered contributors as `osf:<user guid>` with account creation date,
 *    ORCID (and whether OSF verified it), affiliation and profile; unregistered contributors
 *    by their (unclaimed) OSF user id with the name the submitter typed. Only bibliographic
 *    contributors are authors.
 *  - **Version metadata**: each public version's own (tools/osf/model.mjs, `versionRecord`):
 *    its abstract, license, statements and keywords on its row, its contributors in
 *    `version_authors` (with the institution on their OSF profile: OSF has none per paper),
 *    its subjects in `version_subjects`, read by its page, the API, the exports and its DOI
 *    record.
 *  - **Submissions**: rejected and pending versions, as `source = 'osf'` history (`versionSubmission`;
 *    submitter = the OSF user who submitted). They feed the moderators' trust signals ("2 prior
 *    rejections"); they never enter this site's queue.
 *  - **Events**: every review action (submit, accept, reject, withdraw, comment edits) on its
 *    preprint or submission, and every withdrawal request's actions, with the comments.
 *  - **Withdrawal requests**: all of them, with the author's reason, whatever the outcome.
 *  - **Message templates**: moderators' messages that recur in OSF's history, ranked by use
 *    (`osf-tpl-*`), beside the hand-written defaults.
 *  - **osf_records**: provider record, moderator roster, monthly moderation statistics, and the
 *    import summary.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { gunzipSync } from 'node:zlib'

import {
  assertion,
  base,
  clean,
  CLEAR_FILES,
  currentAffiliation,
  groupWorks,
  HOLD_LOCAL,
  json,
  osfNames,
  PEOPLE_INSERT,
  PEOPLE_UPSERT,
  peopleRegistry,
  q,
  RESTORE_LOCAL,
  row,
  submissionId,
  submissionSql,
  SUBMISSION_AUTHOR_INSERT,
  SUBMISSION_INSERT,
  SUBMISSION_SUBJECT_INSERT,
  ts,
  VERSION_AUTHOR_INSERT,
  VERSION_METADATA_COLUMNS,
  VERSION_SUBJECT_INSERT,
  versionMetadataSql,
  versionRecord,
  versionRecordSql,
  unescapeOsf,
  versionSubmission,
} from './model.mjs'

const SRC = resolve(
  (process.env.OSF_OUT ?? join(homedir(), 'psyarxiv-osf')).replace(/^~/, homedir()),
)
const OUT = resolve(import.meta.dirname, '../../data/import-osf')
const STATEMENT_BYTES = 90_000
const FILE_BYTES = 20_000_000

// --- Reading ------------------------------------------------------------------

// OSF's strings arrive HTML-escaped; unescapeOsf (model.mjs) makes them plain text.
const read = (path) =>
  unescapeOsf(JSON.parse(gunzipSync(readFileSync(join(SRC, path))).toString('utf8')))
const pages = (dir) =>
  existsSync(join(SRC, dir))
    ? readdirSync(join(SRC, dir))
        .filter((f) => f.endsWith('.json.gz'))
        .sort()
    : []

// --- SQL ----------------------------------------------------------------------

rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })
let fileNo = 0
let buf = []
let bufBytes = 0
// The file being written inserts preprints or versions: it ends with `HOLD_LOCAL`, so a claim, a
// withdrawal or a removal made here is on those rows when the file's transaction commits.
let hold = false
const flush = () => {
  if (!buf.length) return
  if (hold) buf.push(...HOLD_LOCAL)
  hold = false
  writeFileSync(join(OUT, `${String(fileNo).padStart(3, '0')}.sql`), buf.join('\n') + '\n')
  fileNo++
  buf = []
  bufBytes = 0
}
const stmt = (s) => {
  if (/^INSERT INTO (preprints|preprint_versions) /.test(s)) hold = true
  buf.push(s)
  bufBytes += s.length
  if (bufBytes > FILE_BYTES) flush()
}
/** `tail`: what follows the values, such as an upsert clause. */
function insertRows(head, rows, tail = '') {
  const end = tail ? `\n${tail};` : ';'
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

// --- Load the scrape ------------------------------------------------------------

console.time('read')
const versions = new Map()
for (const f of pages('preprints')) {
  for (const r of read(`preprints/${f}`).data) versions.set(r.id, r)
}
const extraContributors = new Map()
for (const f of pages('contributors'))
  extraContributors.set(f.replace('.json.gz', ''), read(`contributors/${f}`).data)
// The global action list omits most versions; version_actions fills them in per version.
const actionById = new Map()
for (const f of pages('actions')) for (const a of read(`actions/${f}`).data) actionById.set(a.id, a)
for (const f of pages('version_actions'))
  for (const a of read(`version_actions/${f}`).data ?? []) actionById.set(a.id, a)
const actions = [...actionById.values()]
const requests = pages('withdrawals').flatMap((f) => read(`withdrawals/${f}`).data)
const requestActions = new Map()
for (const f of pages('withdrawal_actions'))
  requestActions.set(f.replace('.json.gz', ''), read(`withdrawal_actions/${f}`).data ?? [])
const taxonomy = pages('taxonomy').flatMap((f) => read(`taxonomy/${f}`).data)
const licenses = pages('licenses').flatMap((f) => read(`licenses/${f}`).data)
const moderators = pages('moderators').flatMap((f) => read(`moderators/${f}`).data)
const nodeStatus = new Map()
for (const f of pages('nodes')) {
  const d = read(`nodes/${f}`)
  const id = f.replace('.json.gz', '')
  nodeStatus.set(
    id,
    d.error
      ? d.error.startsWith('410')
        ? 'deleted'
        : 'private'
      : d.data?.attributes?.public
        ? 'public'
        : 'private',
  )
}
const fileRevisions = new Map()
// Each version's file revisions, oldest first: the app shows them as sub-versions (1.1, 1.2…).
const fileHistory = new Map()
for (const f of pages('files')) {
  const id = f.replace('.json.gz', '')
  const revs = read(`files/${f}`).versions
  fileRevisions.set(id, revs?.length ?? null)
  if (revs?.length)
    fileHistory.set(
      id,
      revs
        // OSF's viewer link is its region's MFR host plus the download link, so only a
        // non-US host is stored (`mfr`); the app rebuilds the link (src/shared/osf-files.ts).
        .map((r) => {
          const mfr = r.links?.render?.split('/render?')[0]
          return {
            n: Number(r.id),
            at: ts(r.attributes?.date_created),
            size: r.attributes?.size ?? null,
            url: r.links?.download ?? null,
            ...(mfr && mfr !== 'https://mfr.osf.io' ? { mfr } : {}),
          }
        })
        .sort((a, b) => a.n - b.n),
    )
}
const provider = existsSync(join(SRC, 'provider/provider.json.gz'))
  ? read('provider/provider.json.gz').data
  : null
console.timeEnd('read')
console.log(
  `${versions.size} versions, ${actions.length} actions, ${requests.length} withdrawal requests, ${nodeStatus.size} nodes, ${fileRevisions.size} file histories`,
)

// --- People ---------------------------------------------------------------------

const { people, personName, authorsOf: authorsWith } = peopleRegistry()
const authorsOf = (v) => authorsWith(v, extraContributors)

for (const m of moderators) {
  const u = m.embeds?.user?.data
  const id = `osf:${u?.id ?? m.id}`
  if (!people.has(id)) {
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
  personName.set(id, people.get(id).name)
}

// --- Actions by version ---------------------------------------------------------

const actionsByVersion = new Map()
for (const a of actions) {
  const t = a.relationships?.target?.data?.id
  if (!t) continue
  if (!actionsByVersion.has(t)) actionsByVersion.set(t, [])
  actionsByVersion.get(t).push(a)
}
for (const list of actionsByVersion.values())
  list.sort((a, b) => a.attributes.date_created.localeCompare(b.attributes.date_created))
/**
 * Who submitted a version: the creator of its OSF "submit" action. OSF logged those for only
 * some versions (2,096 of 7,063 rejected/pending ones), so otherwise the first contributor with
 * admin permission — on OSF, the submitter is the version's admin.
 */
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

// --- Works ----------------------------------------------------------------------

const { works, catalog, history: historySubmissions } = groupWorks(versions.values())
catalog.sort(
  (a, b) =>
    (
      a.versions[0].attributes.date_published ?? a.versions[0].attributes.date_created
    ).localeCompare(
      b.versions[0].attributes.date_published ?? b.versions[0].attributes.date_created,
    ) || a.id.localeCompare(b.id),
)

const subjectName = new Map(taxonomy.map((t) => [t.id, t.attributes.text]))
const subjectIds = (v) =>
  [...new Set((v.attributes.subjects ?? []).flat().map((s) => s.id))].filter((s) =>
    subjectName.has(s),
  )
const doiOf = (v) =>
  (v.links?.preprint_doi ?? '').replace(/^https?:\/\/(dx\.)?doi\.org\//, '') || null
const downloadOf = (v) => (v.links?.html ? `${v.links.html.replace(/\/$/, '')}/download` : null)

// --- Emit: clear the previous import ---------------------------------------------

// What this site changed on imported preprints is kept, and put back as the rows load
// (`HOLD_LOCAL`) and at the end (`RESTORE_LOCAL`).
// Each of the clear's files is its own transaction, small enough for D1 (`CLEAR_FILES`).
for (const file of CLEAR_FILES) {
  for (const sql of file) stmt(sql)
  flush()
}

// --- Vocabularies ----------------------------------------------------------------

const parentOf = new Map(taxonomy.map((t) => [t.id, t.attributes.parent?.id ?? null]))
const depthOf = (id) => {
  let d = 0
  for (let p = parentOf.get(id); p; p = parentOf.get(p)) d++
  return d
}
insertRows(
  'INSERT OR REPLACE INTO subjects (id, name, parent_id, depth, position, active)',
  [...taxonomy]
    .sort((a, b) => a.attributes.text.localeCompare(b.attributes.text))
    .map((t, i) => row(q(t.id), q(t.attributes.text), q(parentOf.get(t.id)), depthOf(t.id), i, 1)),
)
const SHORT = {
  'No license': 'No license',
  'CC-By Attribution 4.0 International': 'CC BY 4.0',
  'CC0 1.0 Universal': 'CC0 1.0',
}
insertRows(
  'INSERT OR REPLACE INTO licenses (id, name, short_name, url, selectable)',
  licenses.map((l) =>
    row(
      q(l.id),
      q(l.attributes.name),
      q(SHORT[l.attributes.name] ?? l.attributes.name),
      q(l.attributes.url || null),
      l.attributes.name === 'No license' ? 0 : 1,
    ),
  ),
)

// --- Catalog --------------------------------------------------------------------

const preprintRows = []
const versionRows = []
const authorRows = []
const subjectRows = []
const ftsRows = []
const versionAuthorRows = []
const versionSubjectRows = []
// Rejected and pending versions, as OSF's history (below).
const submissionRows = []
const submissionAuthorRows = []
const submissionSubjectRows = []
const addSubmission = (s) => {
  const sql = submissionSql(s)
  submissionRows.push(sql.submission)
  submissionAuthorRows.push(...sql.authors)
  submissionSubjectRows.push(...sql.subjects)
}
const node = (v) => v.relationships?.node?.data?.id ?? null

catalog.forEach((w, i) => {
  const seq = i + 1
  const c = w.current
  const a = c.attributes
  const withdrawn = a.reviews_state === 'withdrawn'
  const authors = authorsOf(c)
  const nodeId = node(c) ?? w.versions.map(node).find(Boolean) ?? null
  const firstPosted = ts(
    w.versions[0].attributes.date_published ?? w.versions[0].attributes.date_created,
  )
  const subj = subjectIds(c)
  preprintRows.push(
    row(
      q(w.id),
      seq,
      q(clean(a.title) || '(untitled)'),
      q(clean(a.description) || null),
      q(withdrawn ? 'withdrawn' : 'published'),
      a.version,
      q(firstPosted),
      q(ts(a.date_published ?? a.date_created)),
      q(ts(a.date_modified)),
      q(withdrawn ? ts(a.date_withdrawn) : null),
      q(withdrawn ? clean(a.withdrawal_justification) || 'Withdrawn' : null),
      // OSF takes a withdrawn preprint's files down: withdrawn here, files removed.
      q(withdrawn ? ts(a.date_withdrawn) : null),
      q(withdrawn ? 'osf' : null),
      q(c.relationships?.license?.data?.id ?? null),
      q(clean(a.doi) || null),
      q(a.has_coi),
      q(clean(a.conflict_of_interest_statement) || null),
      q(assertion(a.has_data_links)),
      json(a.data_links ?? []),
      q(assertion(a.has_prereg_links)),
      json(a.prereg_links ?? []),
      json(a.tags ?? []),
      authors.length,
      q(authors[0]?.name ?? null),
      q('osf'),
      q(c.links?.html ?? null),
      q(downloadOf(c)),
      q(submitterOf(w.versions[0].id) ?? submitterOf(c.id)),
      q(nodeId),
      q(nodeId ? (nodeStatus.get(nodeId) ?? null) : null),
    ),
  )
  for (const v of w.versions) {
    const va = v.attributes
    const vw = va.reviews_state === 'withdrawn'
    const record = versionRecord(v, { authors: authorsOf(v), subjects: subjectIds(v), people })
    const recordSql = versionRecordSql(record)
    versionAuthorRows.push(...recordSql.authors)
    versionSubjectRows.push(...recordSql.subjects)
    versionRows.push(
      row(
        q(v.id),
        q(w.id),
        va.version,
        q(clean(va.title) || '(untitled)'),
        q(doiOf(v)),
        q(ts(va.date_published ?? va.date_created)),
        q(vw ? 'withdrawn' : 'published'),
        q(vw ? ts(va.date_withdrawn) : null),
        q(vw ? clean(va.withdrawal_justification) || 'Withdrawn' : null),
        q(v.id),
        q(v.relationships?.primary_file?.data?.id ?? null),
        q(downloadOf(v)),
        q(fileRevisions.get(v.id) ?? null),
        fileHistory.has(v.id) ? json(fileHistory.get(v.id)) : 'NULL',
        ...versionMetadataSql(record.metadata),
      ),
    )
  }
  authors.forEach((au, pos) => authorRows.push(row(q(w.id), q(au.personId), pos)))
  for (const s of subj) subjectRows.push(row(q(w.id), q(s)))
  ftsRows.push(
    row(
      seq,
      q(a.title),
      q(a.description),
      q(authors.map((x) => x.name).join('; ')),
      q((a.tags ?? []).join('; ')),
      q(subj.map((s) => subjectName.get(s)).join('; ')),
    ),
  )
})

// --- History: rejected, pending and canceled submissions ----------------------

const submissionIdOf = new Map()
for (const { v, workIsPublic } of historySubmissions) {
  submissionIdOf.set(v.id, submissionId(v.id))
  addSubmission(
    versionSubmission(v, {
      preprintId: workIsPublic ? base(v.id) : null,
      submitter: submitterOf(v.id),
      actions: actionsByVersion.get(v.id),
      authors: authorsOf(v),
      subjects: subjectIds(v),
      people,
    }),
  )
}

// --- Events -----------------------------------------------------------------------

// An action on a rejected or pending version belongs to that history submission; any other
// action on a work in the catalog belongs to the preprint. Actions on versions that are no
// longer on OSF at all are counted and dropped.
const catalogIds = new Set(catalog.map((w) => w.id))
const eventRows = []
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
  } else {
    orphanActions++
    continue
  }
  const at = a.attributes
  // A submission's "withdrawn" on OSF is its author pulling it before a decision: canceled here.
  const toState =
    entityType === 'submission' && at.to_state === 'withdrawn' ? 'canceled' : at.to_state
  eventRows.push(
    row(
      q(`osf-act-${a.id}`),
      q(entityType),
      q(entityId),
      q(`osf:${a.relationships.creator.data.id}`),
      q(`osf_${at.trigger}`),
      q(at.from_state),
      q(toState),
      q(clean(at.comment) || null),
      'NULL',
      json({ source: 'osf', version: Number(t.split('_v')[1] ?? 1), osfVersion: t }),
      q(ts(at.date_created)),
    ),
  )
}

const REQUEST_STATE = { accepted: 'approved', rejected: 'declined', pending: 'pending' }
// Works OSF already logs a withdraw review action for. An approved request on any other work
// gets a preprint 'withdrawn' event, as an approval here does, so the decision history counts it.
const withdrawActionOn = new Set(
  actions
    .filter((a) => a.attributes.trigger === 'withdraw')
    .map((a) => base(a.relationships?.target?.data?.id ?? '')),
)
const requestRows = []
for (const r of requests) {
  const a = r.attributes
  const t = r.relationships?.target?.data?.id
  if (!t) continue
  const acts = requestActions.get(r.id) ?? []
  const decision = acts.find((x) => ['accept', 'reject'].includes(x.attributes.trigger))
  // A request on a work that was never public pulled a submission from the queue: the author's
  // cancellation of that submission, kept on it, not a withdrawal request.
  if (!catalogIds.has(base(t)) && submissionIdOf.has(t)) {
    eventRows.push(
      row(
        q(`osf-req-cancel-${r.id}`),
        q('submission'),
        q(submissionIdOf.get(t)),
        q(`osf:${r.relationships.creator.data.id}`),
        q('canceled'),
        q('pending'),
        q('canceled'),
        q(clean(a.comment) || null),
        'NULL',
        json({ source: 'osf', withdrawalRequestId: r.id }),
        q(ts(a.date_last_transitioned ?? a.created)),
      ),
    )
    continue
  }
  requestRows.push(
    row(
      q(r.id),
      q(base(t)),
      q(`osf:${r.relationships.creator.data.id}`),
      q(clean(a.comment) || '(no reason given)'),
      q(REQUEST_STATE[a.machine_state] ?? 'pending'),
      q(decision ? `osf:${decision.relationships?.creator?.data?.id}` : null),
      q(a.machine_state === 'pending' ? null : ts(a.date_last_transitioned)),
      q('osf'),
      q(ts(a.created)),
      q(ts(a.modified)),
    ),
  )
  if (
    decision?.attributes.trigger === 'accept' &&
    catalogIds.has(base(t)) &&
    !withdrawActionOn.has(base(t))
  ) {
    eventRows.push(
      row(
        q(`osf-req-wd-${r.id}`),
        q('preprint'),
        q(base(t)),
        q(`osf:${decision.relationships?.creator?.data?.id ?? 'unknown'}`),
        q('withdrawn'),
        q('published'),
        q('withdrawn'),
        q(clean(a.comment) || null),
        'NULL',
        json({ source: 'osf', withdrawalRequestId: r.id, byRequest: true }),
        q(ts(decision.attributes.date_created)),
      ),
    )
  }
  for (const x of acts) {
    const xa = x.attributes
    const kind =
      { submit: 'requested', accept: 'approved', reject: 'declined' }[xa.trigger] ??
      `osf_${xa.trigger}`
    // On an approval OSF's comment field repeats the author's reason; only a decline carries
    // the moderator's own message.
    const message = xa.trigger === 'reject' ? clean(xa.comment) || null : null
    eventRows.push(
      row(
        q(`osf-req-${x.id}`),
        q('withdrawal'),
        q(r.id),
        q(`osf:${x.relationships?.creator?.data?.id ?? 'unknown'}`),
        q(kind),
        q(REQUEST_STATE[xa.from_state] ?? xa.from_state),
        q(REQUEST_STATE[xa.to_state] ?? xa.to_state),
        q(message),
        'NULL',
        json({
          source: 'osf',
          comment: xa.trigger === 'accept' ? clean(xa.comment) || undefined : undefined,
        }),
        q(ts(xa.date_created)),
      ),
    )
  }
}

// --- People out -------------------------------------------------------------------

insertRows(
  PEOPLE_INSERT,
  [...people.values()].map((p) =>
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
  ),
  PEOPLE_UPSERT,
)
insertRows(
  `INSERT INTO preprints (id, seq, title, abstract, state, current_version, first_posted_at, version_posted_at, modified_at, withdrawn_at, withdrawal_reason, removed_at, removal_category, license_id, publication_doi, has_coi, coi_statement, data_status, data_links, prereg_status, prereg_links, tags, author_count, first_author, source, osf_url, osf_download_url, osf_submitter_id, osf_node_id, osf_node_status)`,
  preprintRows,
)
insertRows(
  `INSERT INTO preprint_versions (id, preprint_id, version, title, doi, posted_at, state, withdrawn_at, withdrawal_reason, osf_id, osf_file_id, osf_download_url, file_revisions, file_history, ${VERSION_METADATA_COLUMNS})`,
  versionRows,
)
insertRows(VERSION_AUTHOR_INSERT, versionAuthorRows)
insertRows(VERSION_SUBJECT_INSERT, versionSubjectRows)
insertRows('INSERT OR IGNORE INTO preprint_authors (preprint_id, person_id, position)', authorRows)
insertRows('INSERT OR IGNORE INTO preprint_subjects (preprint_id, subject_id)', subjectRows)
insertRows('INSERT INTO preprints_fts (rowid, title, abstract, author, tag, subject)', ftsRows)
insertRows(SUBMISSION_INSERT, submissionRows)
insertRows(SUBMISSION_AUTHOR_INSERT, submissionAuthorRows)
insertRows(SUBMISSION_SUBJECT_INSERT, submissionSubjectRows)
insertRows(
  'INSERT INTO withdrawal_requests (id, preprint_id, requester_id, reason, state, decided_by, decided_at, source, created_at, updated_at)',
  requestRows,
)
insertRows(
  'INSERT INTO events (id, entity_type, entity_id, actor_id, kind, from_state, to_state, public_message, private_note, data, created_at)',
  eventRows,
)

// --- Message set from history -----------------------------------------------

const norm = (s) => s.replace(/\s+/g, ' ').trim()
const msgCounts = new Map()
const countMsg = (kind, text) => {
  const t = norm(text ?? '')
  if (t.length < 25) return
  const key = `${kind}\u0000${t}`
  msgCounts.set(key, (msgCounts.get(key) ?? 0) + 1)
}
/**
 * OSF has one "reject", used for two things the new workflow separates: fixable
 * problems ("please resubmit", author mismatch, missing contact email) become Request
 * revisions messages; final grounds (scope, integrity) stay Reject.
 */
const FIXABLE =
  /resubmit|mismatch|do(es)? not match|title page|contact e-?mail|more than one issue|multiple issues|update the (metadata|submission)/i
for (const a of actions) {
  const t = a.attributes.trigger
  const k =
    t === 'reject'
      ? FIXABLE.test(a.attributes.comment ?? '')
        ? 'revise'
        : 'reject'
      : { accept: 'accept', withdraw: 'withdraw' }[t]
  if (k) countMsg(k, a.attributes.comment)
}
for (const list of requestActions.values())
  for (const x of list)
    if (x.attributes.trigger === 'reject') countMsg('decline_withdrawal', x.attributes.comment)
const byKind = new Map()
for (const [key, n] of msgCounts) {
  if (n < 5) continue
  const [kind, text] = key.split('\u0000')
  if (!byKind.has(kind)) byKind.set(kind, [])
  byKind.get(kind).push({ text, n })
}
// Sentences every message opens with; the title is the first one that says something.
const BOILERPLATE = [
  /^thank you for (your submission|submitting)/i,
  /^please resubmit\.?$/i,
  /^dear authors?,?$/i,
  /^hello,?$/i,
  /^you are receiving this notification because/i,
]
function titleFor(text) {
  const sentences = text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean)
  const pick =
    sentences.find((s) => s.length > 12 && !BOILERPLATE.some((re) => re.test(s))) ??
    sentences[0] ??
    text
  return pick.length > 80 ? `${pick.slice(0, 77).trimEnd()}…` : pick
}

const templateRows = []
const messageStats = {}
for (const [kind, raw] of byKind) {
  // Variants that differ only past their opening ("this preprint" / "this submission", a
  // trailing signature) are one message: keep the most used wording, sum the uses.
  const merged = new Map()
  for (const { text, n } of raw) {
    const key = text
      .toLowerCase()
      .replace(/\bsubmission\b/g, 'preprint')
      .slice(0, 140)
    const prev = merged.get(key)
    if (!prev) merged.set(key, { text, n, top: n })
    else {
      prev.n += n
      if (n > prev.top) Object.assign(prev, { text, top: n })
    }
  }
  const list = [...merged.values()].sort((a, b) => b.n - a.n)
  messageStats[kind] = list.length
  list.slice(0, 12).forEach(({ text, n }, i) => {
    const title = titleFor(text)
    const id = `osf-tpl-${createHash('sha1').update(`${kind}:${text}`).digest('hex').slice(0, 12)}`
    templateRows.push(row(q(id), q(kind), q(title), 'NULL', q(text), i, 1, n))
  })
}
insertRows(
  'INSERT OR REPLACE INTO message_templates (id, kind, title, public_reason, body, position, active, usage_count)',
  templateRows,
)
// The hand-written defaults (migration 0002, `tpl-*`) give way wherever history has real ones;
// they stay for the kinds OSF never had (decline, approve_withdrawal).
const kindsFromHistory = [...byKind.keys()]
if (kindsFromHistory.length) {
  stmt(
    `UPDATE message_templates SET active = 0 WHERE id LIKE 'tpl-%' AND kind IN (${kindsFromHistory.map(q).join(', ')});`,
  )
}

// --- Moderation statistics (monthly and weekly) ---------------------------------------

const month = (d) => d.slice(0, 7)
/** The Monday that starts the week of a date, as YYYY-MM-DD. */
const weekOf = (d) => {
  const t = new Date(`${d.slice(0, 10)}T00:00:00Z`)
  t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7))
  return t.toISOString().slice(0, 10)
}
const median = (xs) => {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  return Math.round(s[Math.floor(s.length / 2)] * 10) / 10
}
/** Submissions, decisions and median hours to decision per period (`keyOf` maps a date). */
function periodStats(keyOf) {
  const periods = new Map()
  const at = (key) => {
    if (!periods.has(key))
      periods.set(key, {
        period: key,
        submitted: 0,
        accepted: 0,
        rejected: 0,
        withdrawn: 0,
        hours: [],
        moderators: new Set(),
        requests: { approved: 0, declined: 0, pending: 0 },
      })
    return periods.get(key)
  }
  for (const list of actionsByVersion.values()) {
    const submit = list.find((x) => x.attributes.trigger === 'submit')
    for (const x of list) {
      const a = x.attributes
      const row = at(keyOf(a.date_created))
      if (a.trigger === 'submit') row.submitted++
      if (a.trigger === 'accept' || a.trigger === 'reject') {
        row[a.trigger === 'accept' ? 'accepted' : 'rejected']++
        row.moderators.add(x.relationships.creator.data.id)
        if (submit)
          row.hours.push(
            (Date.parse(a.date_created) - Date.parse(submit.attributes.date_created)) / 3_600_000,
          )
      }
      if (a.trigger === 'withdraw') row.withdrawn++
    }
  }
  for (const r of requests) {
    at(keyOf(r.attributes.created)).requests[
      REQUEST_STATE[r.attributes.machine_state] ?? 'pending'
    ]++
  }
  return [...periods.values()]
    .sort((a, b) => a.period.localeCompare(b.period))
    .map((x) => ({
      period: x.period,
      submitted: x.submitted,
      accepted: x.accepted,
      rejected: x.rejected,
      withdrawn: x.withdrawn,
      medianHoursToDecision: median(x.hours),
      activeModerators: x.moderators.size,
      withdrawalRequests: x.requests,
    }))
}
// `month` stays for readers of the earlier shape.
const moderationStats = periodStats(month).map((x) => ({ month: x.period, ...x }))
const moderationStatsWeekly = periodStats(weekOf)

// --- osf_records ----------------------------------------------------------------------

const summary = {
  importedAt: new Date().toISOString(),
  source: SRC,
  versions: versions.size,
  works: works.size,
  catalog: catalog.length,
  publishedWorks: catalog.filter((w) => w.current.attributes.reviews_state === 'accepted').length,
  withdrawnWorks: catalog.filter((w) => w.current.attributes.reviews_state === 'withdrawn').length,
  publicVersions: versionRows.length,
  historySubmissions: {
    rejected: historySubmissions.filter((h) => h.v.attributes.reviews_state === 'rejected').length,
    pending: historySubmissions.filter((h) => h.v.attributes.reviews_state === 'pending').length,
    canceled: historySubmissions.filter((h) => h.v.attributes.reviews_state === 'withdrawn').length,
  },
  // Each public version's own authors and subjects (`version_authors`, `version_subjects`).
  versionAuthors: versionAuthorRows.length,
  versionSubjects: versionSubjectRows.length,
  people: people.size,
  peopleWithOrcid: [...people.values()].filter((p) => p.orcid).length,
  peopleWithVerifiedOrcid: [...people.values()].filter((p) => p.orcidVerified).length,
  peopleWithAffiliation: [...people.values()].filter((p) => p.affiliation).length,
  reviewActions: actions.length,
  withdrawalRequests: requests.length,
  withdrawalRequestActions: [...requestActions.values()].reduce((n, l) => n + l.length, 0),
  linkedProjects: {
    scraped: nodeStatus.size,
    public: [...nodeStatus.values()].filter((s) => s === 'public').length,
    private: [...nodeStatus.values()].filter((s) => s === 'private').length,
    deleted: [...nodeStatus.values()].filter((s) => s === 'deleted').length,
  },
  fileHistories: {
    scraped: fileRevisions.size,
    of: [...versions.values()].filter((v) => v.relationships?.primary_file?.data).length,
  },
  messageTemplatesFromHistory: templateRows.length,
  recurringMessagesByKind: messageStats,
  orphanActions,
  moderators: moderators.length,
}
const records = {
  import_summary: summary,
  moderation_stats: moderationStats,
  moderation_stats_weekly: moderationStatsWeekly,
  moderators: moderators.map((x) => ({
    id: x.embeds?.user?.data?.id ?? x.id,
    name: x.attributes.full_name,
    group: x.attributes.permission_group,
    registered: ts(x.embeds?.user?.data?.attributes?.date_registered),
    orcid: x.embeds?.user?.data?.attributes?.external_identity?.ORCID?.id ?? null,
  })),
  provider: provider ? { id: provider.id, ...provider.attributes, permissions: undefined } : null,
}
insertRows(
  'INSERT OR REPLACE INTO osf_records (key, value)',
  Object.entries(records).map(([k, v]) => row(q(k), q(JSON.stringify(v)))),
)
flush()

// --- Put back what this site changed (kept by the clear step) ----------------------------

for (const sql of RESTORE_LOCAL) stmt(sql)
flush()

console.log(JSON.stringify(summary, null, 1))
console.log(`→ ${fileNo} files in ${OUT}`)
