#!/usr/bin/env node
/**
 * Build the catalog and its history from the OSF scrape (tools/osf/scrape.mjs) as SQL for D1.
 *
 *   NODE_OPTIONS=--max-old-space-size=8192 node tools/osf/build.mjs
 *   node tools/import/load.mjs --local --dir data/import-osf      # then --remote
 *
 * Replaces everything imported from OSF — the demo snapshot's rows too (`source = 'osf'`,
 * `osf:`/`name:` people) — and leaves anything submitted here alone. Re-run it as later
 * scrape phases land (file revisions fill in `preprint_versions.file_revisions`).
 *
 * What goes where:
 *
 *  - **Works** (`preprints`): every base guid with an accepted or withdrawn version. The current
 *    version is the highest accepted one (or the highest withdrawn, if none was accepted).
 *    `first_posted_at` is the earliest public version's date, so a 2019 paper versioned in
 *    2026 still counts as 2019 (crum Q1).
 *  - **Versions** (`preprint_versions`): every public version, with its own DOI, file id,
 *    download link, public withdrawal reason, and — once scraped — its file revision count.
 *  - **People**: registered contributors as `osf:<user guid>` with account creation date,
 *    ORCID (and whether OSF verified it), affiliation and profile; unregistered contributors
 *    by their (unclaimed) OSF user id with the name the submitter typed. Only bibliographic
 *    contributors are authors.
 *  - **Submissions**: rejected and pending versions, as `source = 'osf'` history (submitter =
 *    the OSF user who submitted). They feed the moderators' trust signals ("2 prior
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

const SRC = resolve(
  (process.env.OSF_OUT ?? join(homedir(), 'psyarxiv-osf')).replace(/^~/, homedir()),
)
const OUT = resolve(import.meta.dirname, '../../data/import-osf')
const STATEMENT_BYTES = 90_000
const FILE_BYTES = 20_000_000

// --- Reading ------------------------------------------------------------------

const read = (path) => JSON.parse(gunzipSync(readFileSync(join(SRC, path))).toString('utf8'))
const pages = (dir) =>
  existsSync(join(SRC, dir))
    ? readdirSync(join(SRC, dir))
        .filter((f) => f.endsWith('.json.gz'))
        .sort()
    : []

/** `2016-08-15T19:14:01.955000` or `…Z` → `2016-08-15 19:14:01`. */
const ts = (v) => (v ? String(v).replace('Z', '').slice(0, 19).replace('T', ' ') : null)
const base = (versionId) => versionId.split('_v')[0]
const assertion = (v) => (['available', 'no', 'not_applicable'].includes(v) ? v : null)
const clean = (s) => (typeof s === 'string' ? s.trim() : s)

// --- SQL ----------------------------------------------------------------------

const q = (v) => {
  if (v === null || v === undefined) return 'NULL'
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL'
  if (typeof v === 'boolean') return v ? '1' : '0'
  return `'${String(v).replace(/'/g, "''")}'`
}
const json = (v) => q(JSON.stringify(v ?? []))

rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })
let fileNo = 0
let buf = []
let bufBytes = 0
const flush = () => {
  if (!buf.length) return
  writeFileSync(join(OUT, `${String(fileNo).padStart(3, '0')}.sql`), buf.join('\n') + '\n')
  fileNo++
  buf = []
  bufBytes = 0
}
const stmt = (s) => {
  buf.push(s)
  bufBytes += s.length
  if (bufBytes > FILE_BYTES) flush()
}
function insertRows(head, rows) {
  let batch = []
  let size = head.length
  for (const r of rows) {
    if (batch.length && size + r.length > STATEMENT_BYTES) {
      stmt(`${head} VALUES\n${batch.join(',\n')};`)
      batch = []
      size = head.length
    }
    batch.push(r)
    size += r.length + 2
  }
  if (batch.length) stmt(`${head} VALUES\n${batch.join(',\n')};`)
}
const row = (...vals) => `(${vals.join(', ')})`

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

const people = new Map()
const personName = new Map()

function currentAffiliation(employment) {
  if (!Array.isArray(employment) || !employment.length) return null
  const ongoing = employment.find((e) => e.ongoing && e.institution)
  if (ongoing) return clean(ongoing.institution)
  const latest = [...employment]
    .filter((e) => e.institution)
    .sort(
      (a, b) => (b.endYear ?? 0) - (a.endYear ?? 0) || (b.startYear ?? 0) - (a.startYear ?? 0),
    )[0]
  return latest ? clean(latest.institution) : null
}

/** OSF's citation names for a user: given and middle names, and family name with any suffix. */
function osfNames(a) {
  const family = [clean(a.family_name), clean(a.suffix)].filter(Boolean).join(' ')
  if (!family) return { givenName: null, familyName: null }
  const given = [clean(a.given_name), clean(a.middle_names)].filter(Boolean).join(' ')
  return { givenName: given || null, familyName: family }
}

function slimSocial(social) {
  if (!social) return undefined
  const out = {}
  for (const [k, v] of Object.entries(social)) {
    if (Array.isArray(v) ? v.length : v) out[k] = v
  }
  return Object.keys(out).length ? out : undefined
}

/** A contributor entry → `{ personId, name, bibliographic }`, registering the person. */
function contributor(c) {
  const userRel = c.relationships?.users?.data?.id ?? null
  const userEmbed = c.embeds?.users
  const u = userEmbed?.data
  const unregName = clean(c.attributes?.unregistered_contributor)
  let id
  let name
  if (u) {
    id = `osf:${u.id}`
    const a = u.attributes
    name = unregName || clean(a.full_name) || 'Unknown'
    const oi = a.external_identity?.ORCID
    const prev = people.get(id)
    if (!prev || prev.unregistered) {
      people.set(id, {
        id,
        name: clean(a.full_name) || name,
        ...osfNames(a),
        orcid: oi?.id ?? null,
        orcidVerified: oi?.status === 'VERIFIED',
        createdAt: ts(a.date_registered),
        affiliation: currentAffiliation(a.employment),
        profile:
          a.employment?.length || a.education?.length || slimSocial(a.social)
            ? {
                employment: a.employment?.length ? a.employment : undefined,
                education: a.education?.length ? a.education : undefined,
                social: slimSocial(a.social),
              }
            : null,
        unregistered: !!unregName,
      })
    }
  } else {
    // A deleted account keeps its name in the error's meta; an unregistered one in the entry.
    const meta = userEmbed?.errors?.[0]?.meta ?? {}
    name = unregName || clean(meta.full_name) || 'Unknown author'
    id = userRel ? `osf:${userRel}` : `name:${name.toLowerCase().replace(/\s+/g, ' ')}`
    if (!people.has(id))
      people.set(id, {
        id,
        name,
        givenName: null,
        familyName: null,
        orcid: null,
        orcidVerified: false,
        createdAt: null,
        affiliation: null,
        profile: null,
        unregistered: true,
      })
  }
  personName.set(id, people.get(id).name)
  return { personId: id, name, bibliographic: c.attributes?.bibliographic !== false }
}

function authorsOf(v) {
  const list = extraContributors.get(v.id) ?? v.embeds?.contributors?.data ?? []
  return [...list]
    .sort((a, b) => (a.attributes?.index ?? 0) - (b.attributes?.index ?? 0))
    .map(contributor)
    .filter((c) => c.bibliographic)
}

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

const works = new Map()
for (const v of versions.values()) {
  const g = base(v.id)
  if (!works.has(g)) works.set(g, [])
  works.get(g).push(v)
}
const PUBLIC = new Set(['accepted', 'withdrawn'])
const catalog = []
const historySubmissions = []
for (const [g, vs] of works) {
  vs.sort((a, b) => a.attributes.version - b.attributes.version)
  const pub = vs.filter((v) => PUBLIC.has(v.attributes.reviews_state))
  for (const v of vs)
    if (!PUBLIC.has(v.attributes.reviews_state))
      historySubmissions.push({ v, workIsPublic: pub.length > 0 })
  if (!pub.length) continue
  const accepted = pub.filter((v) => v.attributes.reviews_state === 'accepted')
  const current = (accepted.length ? accepted : pub).at(-1)
  catalog.push({ id: g, versions: pub, current })
}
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

// Native preprints keep their FTS rows; move their seqs clear of the import's 1..N.
stmt(
  `UPDATE preprints_fts SET rowid = rowid + 1000000 WHERE rowid IN (SELECT seq FROM preprints WHERE source = 'native' AND seq < 1000000);`,
)
stmt(`UPDATE preprints SET seq = seq + 1000000 WHERE source = 'native' AND seq < 1000000;`)
stmt(`DELETE FROM preprints_fts WHERE rowid IN (SELECT seq FROM preprints WHERE source = 'osf');`)
stmt(
  `DELETE FROM preprint_authors WHERE preprint_id IN (SELECT id FROM preprints WHERE source = 'osf');`,
)
stmt(
  `DELETE FROM preprint_subjects WHERE preprint_id IN (SELECT id FROM preprints WHERE source = 'osf');`,
)
stmt(
  `DELETE FROM preprint_versions WHERE preprint_id IN (SELECT id FROM preprints WHERE source = 'osf');`,
)
stmt(`DELETE FROM preprints WHERE source = 'osf';`)
stmt(
  `DELETE FROM submission_authors WHERE submission_id IN (SELECT id FROM submissions WHERE source = 'osf');`,
)
stmt(
  `DELETE FROM submission_subjects WHERE submission_id IN (SELECT id FROM submissions WHERE source = 'osf');`,
)
stmt(`DELETE FROM submissions WHERE source = 'osf';`)
stmt(`DELETE FROM withdrawal_requests WHERE source = 'osf';`)
stmt(`DELETE FROM events WHERE json_extract(data, '$.source') = 'osf';`)
stmt(`DELETE FROM message_templates WHERE id LIKE 'osf-tpl-%';`)
stmt(`DELETE FROM osf_records;`)
stmt(`DELETE FROM people WHERE (id LIKE 'osf:%' OR id LIKE 'name:%') AND user_id IS NULL;`)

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
    versionRows.push(
      row(
        q(v.id),
        q(w.id),
        va.version,
        q(clean(va.title) || '(untitled)'),
        // The current version's abstract is the preprint's; storing it twice costs ~80 MB.
        v === c ? 'NULL' : q(clean(va.description) || null),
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

// --- History: rejected and pending submissions -------------------------------------

const submissionRows = []
const submissionAuthorRows = []
const submissionSubjectRows = []
const submissionIdOf = new Map()
for (const { v, workIsPublic } of historySubmissions) {
  const a = v.attributes
  const id = `osf-${v.id}`
  submissionIdOf.set(v.id, id)
  const acts = actionsByVersion.get(v.id) ?? []
  const decision = [...acts]
    .reverse()
    .find((x) => ['reject', 'accept'].includes(x.attributes.trigger))
  const submit = acts.find((x) => x.attributes.trigger === 'submit')
  const submitter = submitterOf(v.id) ?? 'osf:unknown'
  submissionRows.push(
    row(
      q(id),
      q(workIsPublic ? base(v.id) : null),
      a.version,
      q(submitter),
      q(a.reviews_state === 'rejected' ? 'rejected' : 'pending'),
      q(clean(a.title) || ''),
      q(clean(a.description) || ''),
      q(v.relationships?.license?.data?.id ?? null),
      q(a.has_coi),
      q(clean(a.conflict_of_interest_statement) || null),
      q(assertion(a.has_data_links)),
      json(a.data_links ?? []),
      q(assertion(a.has_prereg_links)),
      json(a.prereg_links ?? []),
      json(a.tags ?? []),
      q(ts(submit?.attributes.date_created ?? a.date_created)),
      q(decision ? ts(decision.attributes.date_created) : null),
      q(decision ? `osf:${decision.relationships.creator.data.id}` : null),
      q('osf'),
      q(v.id),
      q(ts(a.date_created)),
      q(ts(a.date_modified)),
    ),
  )
  authorsOf(v).forEach((au, pos) =>
    submissionAuthorRows.push(
      row(
        q(`${id}-${pos}`),
        q(id),
        pos,
        q(au.name),
        q(people.get(au.personId)?.orcid ?? null),
        q(au.personId),
      ),
    ),
  )
  for (const s of subjectIds(v)) submissionSubjectRows.push(row(q(id), q(s)))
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
  eventRows.push(
    row(
      q(`osf-act-${a.id}`),
      q(entityType),
      q(entityId),
      q(`osf:${a.relationships.creator.data.id}`),
      q(`osf_${at.trigger}`),
      q(at.from_state),
      q(at.to_state),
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
  'INSERT OR REPLACE INTO people (id, name, given_name, family_name, orcid, osf_created_at, orcid_verified, affiliation, profile)',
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
)
insertRows(
  `INSERT INTO preprints (id, seq, title, abstract, state, current_version, first_posted_at, version_posted_at, modified_at, withdrawn_at, withdrawal_reason, license_id, publication_doi, has_coi, coi_statement, data_status, data_links, prereg_status, prereg_links, tags, author_count, first_author, source, osf_url, osf_download_url, osf_submitter_id, osf_node_id, osf_node_status)`,
  preprintRows,
)
insertRows(
  'INSERT INTO preprint_versions (id, preprint_id, version, title, abstract, doi, posted_at, state, withdrawn_at, withdrawal_reason, osf_id, osf_file_id, osf_download_url, file_revisions, file_history)',
  versionRows,
)
insertRows('INSERT OR IGNORE INTO preprint_authors (preprint_id, person_id, position)', authorRows)
insertRows('INSERT OR IGNORE INTO preprint_subjects (preprint_id, subject_id)', subjectRows)
insertRows('INSERT INTO preprints_fts (rowid, title, abstract, author, tag, subject)', ftsRows)
insertRows(
  `INSERT INTO submissions (id, preprint_id, version, submitter_id, state, title, abstract, license_id, has_coi, coi_statement, data_status, data_links, prereg_status, prereg_links, tags, submitted_at, decided_at, decided_by, source, osf_id, created_at, updated_at)`,
  submissionRows,
)
insertRows(
  'INSERT INTO submission_authors (id, submission_id, position, name, orcid, person_id)',
  submissionAuthorRows,
)
insertRows(
  'INSERT OR IGNORE INTO submission_subjects (submission_id, subject_id)',
  submissionSubjectRows,
)
insertRows(
  'INSERT INTO withdrawal_requests (id, preprint_id, requester_id, reason, state, decided_by, decided_at, source, created_at, updated_at)',
  requestRows,
)
insertRows(
  'INSERT INTO events (id, entity_type, entity_id, actor_id, kind, from_state, to_state, public_message, private_note, data, created_at)',
  eventRows,
)

// --- Message set from history (crum M13) -----------------------------------------------

const norm = (s) => s.replace(/\s+/g, ' ').trim()
const msgCounts = new Map()
const countMsg = (kind, text) => {
  const t = norm(text ?? '')
  if (t.length < 25) return
  const key = `${kind}\u0000${t}`
  msgCounts.set(key, (msgCounts.get(key) ?? 0) + 1)
}
/**
 * OSF has one "reject", used for two things the new workflow separates (crum M4): fixable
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
    pending: historySubmissions.filter((h) => h.v.attributes.reviews_state !== 'rejected').length,
  },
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

console.log(JSON.stringify(summary, null, 1))
console.log(`→ ${fileNo} files in ${OUT}`)
