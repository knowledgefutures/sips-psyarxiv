/**
 * The OSF scrape's records as catalog rows: the parts of tools/osf/build.mjs that read one record
 * at a time, kept apart so they can be tested on small fixtures shaped like the scrape
 * (`model.test.mjs`). build.mjs reads the scrape, groups it, and writes what these return as SQL.
 */

// --- Values -------------------------------------------------------------------------

/** `2016-08-15T19:14:01.955000` or `…Z` → `2016-08-15 19:14:01`. */
export const ts = (v) => (v ? String(v).replace('Z', '').slice(0, 19).replace('T', ' ') : null)
/** The work's guid: `abc12_v2` → `abc12`. */
export const base = (versionId) => versionId.split('_v')[0]
export const assertion = (v) => (['available', 'no', 'not_applicable'].includes(v) ? v : null)
export const clean = (s) => (typeof s === 'string' ? s.trim() : s)

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

/**
 * One pass of HTML unescaping: `Urbach &amp; Kutas` → `Urbach & Kutas`, `p &lt; .05` → `p < .05`.
 * Single pass, so a writer's literal `&amp;lt;` becomes `&lt;`, not `<`.
 */
export function unescapeHtml(s) {
  return s.replace(
    /&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|(amp|lt|gt|quot|apos));/g,
    (m, dec, hex, name) => {
      if (name) return NAMED[name]
      const cp = dec ? Number(dec) : parseInt(hex, 16)
      return cp > 0 && cp <= 0x10ffff && (cp < 0xd800 || cp > 0xdfff) ? String.fromCodePoint(cp) : m
    },
  )
}

/**
 * OSF's API hands back every string its users typed HTML-escaped: titles, abstracts, statements,
 * keywords, links (`?a=1&amp;b=2`), names and profiles. The catalog keeps plain text and escapes
 * on output, so each OSF response is unescaped once, whole, where it comes in (build.mjs's
 * `read`, osf-sync.ts's `page`), before anything here reads it.
 */
export function unescapeOsf(v) {
  if (typeof v === 'string') return v.includes('&') ? unescapeHtml(v) : v
  if (Array.isArray(v)) return v.map(unescapeOsf)
  if (v && typeof v === 'object') {
    const out = {}
    for (const [k, x] of Object.entries(v)) out[k] = unescapeOsf(x)
    return out
  }
  return v
}

// --- SQL ----------------------------------------------------------------------------

export const q = (v) => {
  if (v === null || v === undefined) return 'NULL'
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL'
  if (typeof v === 'boolean') return v ? '1' : '0'
  return `'${String(v).replace(/'/g, "''")}'`
}
export const json = (v) => q(JSON.stringify(v ?? []))
export const row = (...vals) => `(${vals.join(', ')})`

// --- People ---------------------------------------------------------------------------

export function currentAffiliation(employment) {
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
export function osfNames(a) {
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

/**
 * The catalog's people, as contributor entries name them: `people` (id → row) and
 * `contributor(entry)`, which registers the person and returns `{ personId, name, bibliographic }`.
 * A person's `affiliation` is their employer now, from their OSF profile; an imported version's
 * authors are given it (`authorEntries`).
 */
export function peopleRegistry() {
  const people = new Map()
  const personName = new Map()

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

  /** A version's authors, in order: its bibliographic contributors. */
  function authorsOf(v, extraContributors) {
    const list = extraContributors?.get(v.id) ?? v.embeds?.contributors?.data ?? []
    return [...list]
      .sort((a, b) => (a.attributes?.index ?? 0) - (b.attributes?.index ?? 0))
      .map(contributor)
      .filter((c) => c.bibliographic)
  }

  return { people, personName, contributor, authorsOf }
}

// --- Works ----------------------------------------------------------------------------

/**
 * Whether a version was ever public: accepted, or withdrawn after it was posted. OSF also calls a
 * submission its author pulled from the queue before a decision "withdrawn"; it has no
 * `date_published` (and no DOI), OSF shows it to nobody but moderators, and here it is a canceled
 * submission, not a withdrawn preprint (1,574 versions in the scrape of 2026-10, 1,225 of them
 * whole works).
 */
export const isPublic = (v) =>
  v.attributes.reviews_state === 'accepted' ||
  (v.attributes.reviews_state === 'withdrawn' && !!v.attributes.date_published)

const PERMISSION_RANK = { read: 1, write: 2, admin: 3 }

/**
 * Who could edit each catalog work on OSF: every contributor with an OSF account on
 * its current version, bibliographic or not, with their permission (`admin`, `write`, `read`);
 * the highest if they are listed twice. `[{ preprintId, personId, permission }]`.
 */
export function permissionRows(catalog, extraContributors) {
  const out = []
  for (const w of catalog) {
    const v = w.current
    const list = extraContributors?.get(v.id) ?? v.embeds?.contributors?.data ?? []
    const best = new Map()
    for (const c of list) {
      const user = c.relationships?.users?.data?.id ?? c.embeds?.users?.data?.id
      const permission = c.attributes?.permission
      if (!user || !PERMISSION_RANK[permission] || c.attributes?.unregistered_contributor) continue
      const id = `osf:${user}`
      if ((PERMISSION_RANK[best.get(id)] ?? 0) < PERMISSION_RANK[permission])
        best.set(id, permission)
    }
    for (const [personId, permission] of best) out.push({ preprintId: w.id, personId, permission })
  }
  return out
}

/**
 * Versions by work: `catalog` (works with a public version: `{ id, versions, current }`, the
 * public versions oldest first, `current` the highest accepted, or the highest withdrawn if none
 * was accepted) and `history` (rejected, pending and canceled versions, `{ v, workIsPublic }`).
 */
export function groupWorks(versions) {
  const works = new Map()
  for (const v of versions) {
    const g = base(v.id)
    if (!works.has(g)) works.set(g, [])
    works.get(g).push(v)
  }
  const catalog = []
  const history = []
  for (const [g, vs] of works) {
    vs.sort((a, b) => a.attributes.version - b.attributes.version)
    const pub = vs.filter(isPublic)
    for (const v of vs) if (!isPublic(v)) history.push({ v, workIsPublic: pub.length > 0 })
    if (!pub.length) continue
    const accepted = pub.filter((v) => v.attributes.reviews_state === 'accepted')
    const current = (accepted.length ? accepted : pub).at(-1)
    catalog.push({ id: g, versions: pub, current })
  }
  return { works, catalog, history }
}

// --- A version's own metadata, and OSF's moderation history ------------------------------

/**
 * A version's contributors as printed on it: the names typed on the paper, and their parts (OSF's
 * citation names for the account) only where that is the same name. The affiliation is the
 * institution on the person's OSF profile when it was scraped, on every version: OSF records none
 * per paper, and its pages show the profile's. `o`: `{ authors (`authorsOf`),
 * people }`.
 */
function authorEntries(o) {
  return o.authors.map((au, position) => {
    const p = o.people.get(au.personId)
    const sameName = p && p.name === au.name
    return {
      position,
      name: au.name,
      givenName: sameName ? p.givenName : null,
      familyName: sameName ? p.familyName : null,
      orcid: p?.orcid ?? null,
      affiliation: p?.affiliation ?? null,
      personId: au.personId,
    }
  })
}

/**
 * One public (accepted or withdrawn) OSF version's own metadata, as the catalog keeps every
 * version's (schema `preprint_versions`): its abstract, license, statements and keywords for its
 * row, its contributors for `version_authors`, its subjects for `version_subjects`. OSF has no
 * materials statement or language per version; those keep the columns' defaults.
 *
 * `o`: `{ authors (`authorsOf`), subjects (ids), people }`.
 */
export function versionRecord(v, o) {
  const a = v.attributes
  return {
    metadata: {
      abstract: clean(a.description) || null,
      licenseId: v.relationships?.license?.data?.id ?? null,
      hasCoi: a.has_coi ?? null,
      coiStatement: clean(a.conflict_of_interest_statement) || null,
      dataStatus: assertion(a.has_data_links),
      dataLinks: a.data_links ?? [],
      preregStatus: assertion(a.has_prereg_links),
      preregLinks: a.prereg_links ?? [],
      tags: a.tags ?? [],
    },
    authors: authorEntries(o).map((x) => ({ versionId: v.id, ...x })),
    subjects: [...new Set(o.subjects)].map((subjectId) => ({ versionId: v.id, subjectId })),
  }
}

/** `versionRecord`'s metadata as SQL values, in the order of `VERSION_METADATA_COLUMNS`. */
export const VERSION_METADATA_COLUMNS =
  'abstract, license_id, has_coi, coi_statement, data_status, data_links, prereg_status, prereg_links, tags'
export const versionMetadataSql = (m) => [
  q(m.abstract),
  q(m.licenseId),
  q(m.hasCoi),
  q(m.coiStatement),
  q(m.dataStatus),
  json(m.dataLinks),
  q(m.preregStatus),
  json(m.preregLinks),
  json(m.tags),
]
export const VERSION_AUTHOR_INSERT = `INSERT INTO version_authors (version_id, position, person_id, name, given_name, family_name, orcid, affiliation)`
export const VERSION_SUBJECT_INSERT = `INSERT OR IGNORE INTO version_subjects (version_id, subject_id)`

/** `versionRecord`'s authors and subjects as SQL value tuples, in the columns above. */
export function versionRecordSql({ authors, subjects }) {
  return {
    authors: authors.map((a) =>
      row(
        q(a.versionId),
        a.position,
        q(a.personId),
        q(a.name),
        q(a.givenName),
        q(a.familyName),
        q(a.orcid),
        q(a.affiliation),
      ),
    ),
    subjects: subjects.map((x) => row(q(x.versionId), q(x.subjectId))),
  }
}

/** The `submissions` row a rejected or pending OSF version is kept as. */
export const submissionId = (versionId) => `osf-${versionId}`

/** A history version's submission state: canceled when its author pulled it before a decision. */
const historyState = (a) =>
  a.reviews_state === 'rejected'
    ? 'rejected'
    : a.reviews_state === 'withdrawn'
      ? 'canceled'
      : 'pending'

/**
 * A rejected, pending or canceled OSF version as a `source = 'osf'` submission, with its authors and
 * subjects: OSF's moderation history, which feeds the moderators' trust signals. Never in this
 * site's queue. Public versions are not submissions here (`versionRecord`).
 *
 * `o`: `{ preprintId (the work, when it is public), submitter, actions (the version's, oldest
 * first), authors (`authorsOf`), subjects (ids), people }`.
 */
export function versionSubmission(v, o) {
  const a = v.attributes
  const id = submissionId(v.id)
  const acts = o.actions ?? []
  const decision = [...acts]
    .reverse()
    .find((x) => ['reject', 'accept'].includes(x.attributes.trigger))
  const submit = acts.find((x) => x.attributes.trigger === 'submit')
  return {
    submission: {
      id,
      preprintId: o.preprintId,
      version: a.version,
      submitterId: o.submitter ?? 'osf:unknown',
      state: historyState(a),
      title: clean(a.title) || '',
      abstract: clean(a.description) || '',
      licenseId: v.relationships?.license?.data?.id ?? null,
      hasCoi: a.has_coi ?? null,
      coiStatement: clean(a.conflict_of_interest_statement) || null,
      dataStatus: assertion(a.has_data_links),
      dataLinks: a.data_links ?? [],
      preregStatus: assertion(a.has_prereg_links),
      preregLinks: a.prereg_links ?? [],
      tags: a.tags ?? [],
      submittedAt: ts(submit?.attributes.date_created ?? a.date_created),
      decidedAt: decision
        ? ts(decision.attributes.date_created)
        : a.reviews_state === 'withdrawn'
          ? ts(a.date_withdrawn)
          : null,
      decidedBy: decision ? `osf:${decision.relationships.creator.data.id}` : null,
      osfId: v.id,
      createdAt: ts(a.date_created),
      updatedAt: ts(a.date_modified),
    },
    authors: authorEntries(o).map((x) => ({ id: `${id}-${x.position}`, submissionId: id, ...x })),
    subjects: [...new Set(o.subjects)].map((subjectId) => ({ submissionId: id, subjectId })),
  }
}

export const SUBMISSION_INSERT = `INSERT INTO submissions (id, preprint_id, version, submitter_id, state, title, abstract, license_id, has_coi, coi_statement, data_status, data_links, prereg_status, prereg_links, tags, submitted_at, decided_at, decided_by, source, osf_id, created_at, updated_at)`
export const SUBMISSION_AUTHOR_INSERT = `INSERT INTO submission_authors (id, submission_id, position, name, given_name, family_name, orcid, affiliation, person_id)`
export const SUBMISSION_SUBJECT_INSERT = `INSERT OR IGNORE INTO submission_subjects (submission_id, subject_id)`

/** `versionSubmission`'s rows as SQL value tuples, in the columns above. */
export function submissionSql({ submission: s, authors, subjects }) {
  return {
    submission: row(
      q(s.id),
      q(s.preprintId),
      s.version,
      q(s.submitterId),
      q(s.state),
      q(s.title),
      q(s.abstract),
      q(s.licenseId),
      q(s.hasCoi),
      q(s.coiStatement),
      q(s.dataStatus),
      json(s.dataLinks),
      q(s.preregStatus),
      json(s.preregLinks),
      json(s.tags),
      q(s.submittedAt),
      q(s.decidedAt),
      q(s.decidedBy),
      q('osf'),
      q(s.osfId),
      q(s.createdAt),
      q(s.updatedAt),
    ),
    authors: authors.map((a) =>
      row(
        q(a.id),
        q(a.submissionId),
        a.position,
        q(a.name),
        q(a.givenName),
        q(a.familyName),
        q(a.orcid),
        q(a.affiliation),
        q(a.personId),
      ),
    ),
    subjects: subjects.map((x) => row(q(x.submissionId), q(x.subjectId))),
  }
}

// --- People ---------------------------------------------------------------------------

/**
 * OSF's people, written over the previous import's, except one claimed here (`user_id`): the
 * clear step keeps those, and the person keeps their account and the name and ORCID iD they
 * gave here. (A plain replace would drop the claim with the row.)
 */
export const PEOPLE_INSERT =
  'INSERT INTO people (id, name, given_name, family_name, orcid, osf_created_at, orcid_verified, affiliation, profile)'
export const PEOPLE_UPSERT = `ON CONFLICT(id) DO UPDATE SET name = excluded.name,
  given_name = excluded.given_name, family_name = excluded.family_name, orcid = excluded.orcid,
  osf_created_at = excluded.osf_created_at, orcid_verified = excluded.orcid_verified,
  affiliation = excluded.affiliation, profile = excluded.profile
  WHERE people.user_id IS NULL`

// --- Clearing the previous import, and keeping what was done here ----------------------

/**
 * Preprints imported from OSF that this site has since changed: a version accepted here, a claim
 * (`submitter_id`), a base DOI, a journal article named here, a withdrawal or removal. Kept in
 * `import_keep` before the clear and put back as the rows load (`HOLD_LOCAL`, `RESTORE_LOCAL`).
 * A table, not a temporary one: each file of the load is its own transaction, and a load that
 * fails is run again from the start. The first run's copy is the one that stays (`INSERT OR
 * IGNORE`): by the second run the rows are OSF's again, with none of what was done here.
 */
const NATIVE_VERSION = `EXISTS (SELECT 1 FROM preprint_versions nv
  WHERE nv.preprint_id = preprints.id AND nv.osf_id IS NULL)`

/**
 * A table's clear in pieces: `times` deletes of at most `rows` rows each (`piece(n)` is the n-th),
 * two to a file, then `all`, the whole delete, which finds nothing left unless the table outgrew
 * the pieces. D1 runs a file as one transaction and gives up on one that rewrites most of the
 * database ("storage operation exceeded timeout", 2026-11-25, with the whole clear in one file),
 * so no file deletes more than about one file of the load inserts.
 */
function inPieces(times, piece, all) {
  const files = []
  for (let n = 0; n < times; n += 2) {
    files.push([piece(n), ...(n + 1 < times ? [piece(n + 1)] : [])])
  }
  files.at(-1).push(all)
  return files
}

/** At most `rows` rows of `table` matching `where` (over the table as `t`). */
const some = (table, where, rows) => () =>
  `DELETE FROM ${table} WHERE rowid IN (SELECT t.rowid FROM ${table} t ${where} LIMIT ${rows});`

const OSF_PREPRINT = `JOIN preprints p ON p.id = t.preprint_id WHERE p.source = 'osf'`
const OSF_VERSION = `JOIN preprint_versions v ON v.id = t.version_id WHERE v.osf_id IS NOT NULL`
/** OSF's people (as `t`, a table alias with its dot, or none) that no account has claimed. */
const osfPeople = (t = '') =>
  `(${t}id LIKE 'osf:%' OR ${t}id LIKE 'name:%') AND ${t}user_id IS NULL`

/**
 * The import's first files, each a list of statements: keep what was done here, then clear the
 * previous import, a table at a time and in pieces (`inPieces`), children before the rows they
 * are found by. The counts leave room over the catalog of 2026-11 (57k preprints, 67k versions,
 * 276k version authors, 171k events, 102k people); a table that outgrows them is still cleared,
 * by its last file. Every file is safe to run again.
 */
export const CLEAR_FILES = [
  [
    `CREATE TABLE IF NOT EXISTS import_keep (preprint_id TEXT PRIMARY KEY, submitter_id TEXT,
  base_doi TEXT, publication_doi TEXT, state TEXT, withdrawn_at TEXT, withdrawal_reason TEXT,
  removed_at TEXT, removal_reason TEXT, purged_at TEXT, removal_category TEXT);`,
    `INSERT OR IGNORE INTO import_keep SELECT id, submitter_id, base_doi,
  CASE WHEN submitter_id IS NOT NULL OR ${NATIVE_VERSION} THEN publication_doi END,
  state, withdrawn_at, withdrawal_reason, removed_at, removal_reason, purged_at, removal_category
FROM preprints WHERE source = 'osf' AND (submitter_id IS NOT NULL OR base_doi IS NOT NULL
  OR state = 'withdrawn' OR ${NATIVE_VERSION});`,
    // Native preprints keep their FTS rows; move their seqs clear of the import's 1..N.
    `UPDATE preprints_fts SET rowid = rowid + 1000000 WHERE rowid IN (SELECT seq FROM preprints WHERE source = 'native' AND seq < 1000000);`,
    `UPDATE preprints SET seq = seq + 1000000 WHERE source = 'native' AND seq < 1000000;`,
  ],
  // The search entries go by their preprints' seqs, so while every preprint is still there.
  ...inPieces(
    18,
    (n) =>
      `DELETE FROM preprints_fts WHERE rowid IN (SELECT seq FROM preprints WHERE source = 'osf' ORDER BY seq LIMIT 5000 OFFSET ${n * 5000});`,
    `DELETE FROM preprints_fts WHERE rowid IN (SELECT seq FROM preprints WHERE source = 'osf');`,
  ),
  ...inPieces(
    6,
    some('preprint_authors', OSF_PREPRINT, 60000),
    `DELETE FROM preprint_authors WHERE preprint_id IN (SELECT id FROM preprints WHERE source = 'osf');`,
  ),
  ...inPieces(
    6,
    some('preprint_subjects', OSF_PREPRINT, 60000),
    `DELETE FROM preprint_subjects WHERE preprint_id IN (SELECT id FROM preprints WHERE source = 'osf');`,
  ),
  // Only the versions that came from OSF: one accepted here stays, with its own metadata.
  ...inPieces(
    8,
    some('version_authors', OSF_VERSION, 60000),
    `DELETE FROM version_authors WHERE version_id IN (SELECT id FROM preprint_versions WHERE osf_id IS NOT NULL);`,
  ),
  ...inPieces(
    8,
    some('version_subjects', OSF_VERSION, 60000),
    `DELETE FROM version_subjects WHERE version_id IN (SELECT id FROM preprint_versions WHERE osf_id IS NOT NULL);`,
  ),
  ...inPieces(
    10,
    some('preprint_versions', `WHERE t.osf_id IS NOT NULL`, 10000),
    `DELETE FROM preprint_versions WHERE osf_id IS NOT NULL;`,
  ),
  ...inPieces(
    10,
    some('preprints', `WHERE t.source = 'osf'`, 10000),
    `DELETE FROM preprints WHERE source = 'osf';`,
  ),
  [
    `DELETE FROM submission_authors WHERE submission_id IN (SELECT id FROM submissions WHERE source = 'osf');`,
    `DELETE FROM submission_subjects WHERE submission_id IN (SELECT id FROM submissions WHERE source = 'osf');`,
    `DELETE FROM submissions WHERE source = 'osf';`,
    `DELETE FROM withdrawal_requests WHERE source = 'osf';`,
    `DELETE FROM message_templates WHERE id LIKE 'osf-tpl-%';`,
    `DELETE FROM osf_records;`,
  ],
  ...inPieces(
    10,
    some('events', `WHERE json_extract(t.data, '$.source') = 'osf'`, 30000),
    `DELETE FROM events WHERE json_extract(data, '$.source') = 'osf';`,
  ),
  ...inPieces(
    8,
    some('people', `WHERE ${osfPeople('t.')}`, 20000),
    `DELETE FROM people WHERE ${osfPeople()};`,
  ),
]

/** The clear's statements in order, as one list. */
export const CLEAR_IMPORT = CLEAR_FILES.flat()

/** An imported preprint whose latest version was accepted here, as `p`. */
const LATEST_IS_NATIVE = `SELECT p.id FROM preprints p
  JOIN preprint_versions v ON v.preprint_id = p.id AND v.version = p.current_version
  WHERE p.source = 'osf' AND v.osf_id IS NULL`

/**
 * What `CLEAR_IMPORT` kept that is the preprint's alone, put back on the rows loaded so far: the
 * claim, the base and journal-article DOIs, and a withdrawal. build.mjs ends every
 * file that inserts preprints or versions with these, so a row is never committed without them:
 * a withdrawn one is not up while the load runs, and a claimed one stays its submitter's.
 * Safe to run any number of times.
 */
export const HOLD_LOCAL = [
  `UPDATE preprints SET submitter_id = coalesce(k.submitter_id, preprints.submitter_id),
  base_doi = coalesce(k.base_doi, preprints.base_doi),
  publication_doi = coalesce(k.publication_doi, preprints.publication_doi)
FROM import_keep k WHERE k.preprint_id = preprints.id;`,
  // A withdrawal made here stands, whatever OSF still shows, with its files removed or not (as
  // moderation/withdrawal.ts writes them). A purged preprint comes back unpurged: the import
  // brought its metadata back, so Staff → Files removed purges it again.
  `UPDATE preprints SET state = k.state, withdrawn_at = k.withdrawn_at,
  withdrawal_reason = k.withdrawal_reason, removed_at = k.removed_at,
  removal_reason = k.removal_reason, removal_category = k.removal_category, purged_at = NULL
FROM import_keep k WHERE k.preprint_id = preprints.id AND k.state = 'withdrawn';`,
  `UPDATE preprint_versions SET state = 'withdrawn',
  withdrawn_at = coalesce(withdrawn_at, (SELECT k.withdrawn_at FROM import_keep k WHERE k.preprint_id = preprint_versions.preprint_id))
WHERE state = 'published'
  AND preprint_id IN (SELECT preprint_id FROM import_keep WHERE state = 'withdrawn');`,
]

/**
 * The import's last statements: put back what `CLEAR_IMPORT` kept. A preprint with a version
 * accepted here after OSF's latest takes that version as its current one again, its row, authors,
 * subjects and search entry rebuilt from the version's own metadata, as Accept wrote them.
 */
export const RESTORE_LOCAL = [
  ...HOLD_LOCAL,
  `UPDATE preprints SET title = v.title, abstract = v.abstract, current_version = v.version,
  version_posted_at = v.posted_at, modified_at = v.posted_at, license_id = v.license_id,
  has_coi = v.has_coi, coi_statement = v.coi_statement, data_status = v.data_status,
  data_links = v.data_links, prereg_status = v.prereg_status, prereg_links = v.prereg_links,
  materials_status = v.materials_status, materials_links = v.materials_links, tags = v.tags,
  language = v.language,
  author_count = (SELECT count(*) FROM version_authors a WHERE a.version_id = v.id),
  first_author = (SELECT a.name FROM version_authors a WHERE a.version_id = v.id ORDER BY a.position LIMIT 1)
FROM preprint_versions v
WHERE v.preprint_id = preprints.id AND preprints.source = 'osf' AND v.osf_id IS NULL
  AND v.version = (SELECT max(x.version) FROM preprint_versions x WHERE x.preprint_id = preprints.id)
  AND v.version > preprints.current_version;`,
  `DELETE FROM preprint_authors WHERE preprint_id IN (${LATEST_IS_NATIVE});`,
  `INSERT OR IGNORE INTO preprint_authors (preprint_id, person_id, position)
SELECT v.preprint_id, a.person_id, a.position FROM version_authors a
JOIN preprint_versions v ON v.id = a.version_id
JOIN preprints p ON p.id = v.preprint_id AND p.current_version = v.version
WHERE p.id IN (${LATEST_IS_NATIVE});`,
  `DELETE FROM preprint_subjects WHERE preprint_id IN (${LATEST_IS_NATIVE});`,
  `INSERT OR IGNORE INTO preprint_subjects (preprint_id, subject_id)
SELECT v.preprint_id, vs.subject_id FROM version_subjects vs
JOIN preprint_versions v ON v.id = vs.version_id
JOIN preprints p ON p.id = v.preprint_id AND p.current_version = v.version
WHERE p.id IN (${LATEST_IS_NATIVE});`,
  `DELETE FROM preprints_fts WHERE rowid IN (SELECT seq FROM preprints WHERE id IN (${LATEST_IS_NATIVE}));`,
  `INSERT INTO preprints_fts (rowid, title, abstract, author, tag, subject)
SELECT p.seq, v.title, v.abstract,
  (SELECT group_concat(name, '; ') FROM (SELECT a.name FROM version_authors a WHERE a.version_id = v.id ORDER BY a.position)),
  (SELECT group_concat(value, '; ') FROM json_each(v.tags)),
  (SELECT group_concat(name, '; ') FROM (SELECT s.name FROM version_subjects vs JOIN subjects s ON s.id = vs.subject_id WHERE vs.version_id = v.id ORDER BY s.name))
FROM preprints p JOIN preprint_versions v ON v.preprint_id = p.id AND v.version = p.current_version
WHERE p.id IN (${LATEST_IS_NATIVE});`,
  `DROP TABLE import_keep;`,
]

// --- Moderation statistics -----------------------------------------------------------

/** OSF's withdrawal request states, in this site's words. */
export const REQUEST_STATE = { accepted: 'approved', rejected: 'declined', pending: 'pending' }

/** The Monday that starts the week of a date, as YYYY-MM-DD. */
export const weekOf = (d) => {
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
function periodStats(actionsByVersion, requests, keyOf) {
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

/**
 * OSF's moderation per month and per week, from its review actions (by version, oldest first)
 * and withdrawal requests: `osf_records` `moderation_stats` and `moderation_stats_weekly`, which
 * the staff overview and Admin → OSF import chart. `month` stays on the monthly rows for readers
 * of the earlier shape.
 */
export function moderationStatsOf(actionsByVersion, requests) {
  return {
    monthly: periodStats(actionsByVersion, requests, (d) => d.slice(0, 7)).map((x) => ({
      month: x.period,
      ...x,
    })),
    weekly: periodStats(actionsByVersion, requests, weekOf),
  }
}
