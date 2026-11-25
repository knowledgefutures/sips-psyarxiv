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
 * A person's `affiliation` is their employer now, from their OSF profile: the person's, never
 * a paper's.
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

export const PUBLIC = new Set(['accepted', 'withdrawn'])

/**
 * Versions by work: `catalog` (works with a public version: `{ id, versions, current }`, the
 * public versions oldest first, `current` the highest accepted, or the highest withdrawn if none
 * was accepted) and `history` (rejected and pending versions, `{ v, workIsPublic }`).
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
    const pub = vs.filter((v) => PUBLIC.has(v.attributes.reviews_state))
    for (const v of vs)
      if (!PUBLIC.has(v.attributes.reviews_state)) history.push({ v, workIsPublic: pub.length > 0 })
    if (!pub.length) continue
    const accepted = pub.filter((v) => v.attributes.reviews_state === 'accepted')
    const current = (accepted.length ? accepted : pub).at(-1)
    catalog.push({ id: g, versions: pub, current })
  }
  return { works, catalog, history }
}

// --- A version as a submission --------------------------------------------------------

/** The `submissions` row an OSF version is kept as. */
export const submissionId = (versionId) => `osf-${versionId}`

/**
 * One OSF version as a `source = 'osf'` submission, with its authors and subjects, as OSF had
 * them for that version.
 *
 *  - A rejected or pending version (`history`): OSF's moderation history, which feeds the
 *    moderators' trust signals. Never in this site's queue.
 *  - An accepted or withdrawn public version (`accepted`): the version's own metadata, which its
 *    page, the API, the exports and its DOI record read (`preprint_versions.submission_id`). In
 *    state `accepted` and out of every queue, count and trust signal (`OSF_HISTORY` in
 *    src/worker/moderation/osf.ts): no moderator here decided it. Its abstract stays where the
 *    import keeps it (the version row, or the preprint for the current one), not a third time.
 *
 * Authors carry no affiliation: OSF records none per paper, and a person's employer on their
 * profile now is not where they were when they wrote it. Their names are the ones typed on the
 * paper; the parts, OSF's citation names for the account, only where that is the same name.
 *
 * `o`: `{ kind: 'history' | 'accepted', preprintId, submitter, actions (the version's, oldest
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
  const accepted = o.kind === 'accepted'
  const decidedAt = decision
    ? ts(decision.attributes.date_created)
    : accepted
      ? ts(a.date_published ?? a.date_created)
      : null
  return {
    submission: {
      id,
      preprintId: o.preprintId,
      version: a.version,
      submitterId: o.submitter ?? 'osf:unknown',
      state: accepted ? 'accepted' : a.reviews_state === 'rejected' ? 'rejected' : 'pending',
      title: clean(a.title) || '',
      abstract: accepted ? '' : clean(a.description) || '',
      licenseId: v.relationships?.license?.data?.id ?? null,
      hasCoi: a.has_coi ?? null,
      coiStatement: clean(a.conflict_of_interest_statement) || null,
      dataStatus: assertion(a.has_data_links),
      dataLinks: a.data_links ?? [],
      preregStatus: assertion(a.has_prereg_links),
      preregLinks: a.prereg_links ?? [],
      tags: a.tags ?? [],
      submittedAt: ts(submit?.attributes.date_created ?? a.date_created),
      decidedAt,
      decidedBy: decision ? `osf:${decision.relationships.creator.data.id}` : null,
      osfId: v.id,
      createdAt: ts(a.date_created),
      updatedAt: ts(a.date_modified),
    },
    authors: o.authors.map((au, position) => {
      const p = o.people.get(au.personId)
      const sameName = p && p.name === au.name
      return {
        id: `${id}-${position}`,
        submissionId: id,
        position,
        name: au.name,
        givenName: sameName ? p.givenName : null,
        familyName: sameName ? p.familyName : null,
        orcid: p?.orcid ?? null,
        affiliation: null,
        personId: au.personId,
      }
    }),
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
