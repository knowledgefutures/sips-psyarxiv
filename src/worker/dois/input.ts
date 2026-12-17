/**
 * A version, or a preprint's base DOI, as Doily's preprint input (`preprintInputSchema` in
 * Doily's src/deposit/inputs.ts), which Doily writes as Crossref `posted_content type="preprint"`.
 *
 * Each version is its own record: its own title, abstract, authors and license from the
 * submission it came from (an imported version's from the import's record of it, or, for one
 * imported before each version had one, the catalog's), its own page as the DOI's
 * target, `<id>_v<n>` as its item number, `version` (Crossref's `version_info`) its number, and
 * `isVersionOf` the base DOI and the version just before it. The base DOI (scheme.ts) carries the
 * latest public version's record, resolves to `/preprint/<id>` (which goes to the latest), has
 * `<id>` as its item number and no `version`, and lists every version's DOI as `hasVersion`. The
 * journal article, when the authors name one, is the work's, so every record carries it.
 *
 * A withdrawn preprint's records carry Crossref's `status` (Doily's `postedContentStatusSchema`)
 * as withdrawn, with the title as it reads off the site ("Withdrawn: …"), whether or not its
 * files were removed. A purged one's records keep only what a purge
 * leaves (the dates, the DOIs, the public statement) and its cleared title, since Crossref
 * requires one.
 */
import type { DoiMode } from '~/db/schema'
import { nameParts } from '~/shared/names'
import { displayTitle } from '~/shared/withdrawal'

import { HAS_OWN_RECORD } from '../catalog/own-record'

export interface PreprintContributor {
  kind: 'person'
  givenName?: string
  familyName: string
  /** Crossref's suffix, at most 10 characters ("Jr.", and the degrees COS put there). */
  suffix?: string
  orcid?: string
  /** Only for an ORCID from a sign-in with ORCID, never a typed one. */
  orcidAuthenticated?: true
  /** A plain name, or a name with its ROR id (Doily's `affiliationSchema`). */
  affiliations?: (string | PreprintAffiliation)[]
  role: 'author'
}

export interface PreprintAffiliation {
  name: string
  idType: 'ror'
  /** `https://ror.org/<id>`. */
  id: string
}

export interface PreprintRelation {
  relationshipType: 'isVersionOf' | 'hasVersion' | 'isPreprintOf'
  identifierType: 'doi'
  identifier: string
}

/** Crossref's `posted_content/status`: why a preprint was withdrawn, and when. */
export interface PreprintStatus {
  type: 'withdrawn'
  /** `YYYY-MM-DD`. */
  date?: string
  /** The public reason, for readers. */
  description: string
}

export interface PreprintDepositInput {
  url: string
  title: string
  abstract?: string
  /** Left out of a purged preprint's record. */
  contributors?: PreprintContributor[]
  language?: string
  license?: { url: string; startDate: string }
  relations?: PreprintRelation[]
  postedDate: string
  groupTitle: string
  itemNumber: string
  /** Left out of a base DOI's record, which stands for every version. */
  version?: string
  status?: PreprintStatus
}

/** A preprint taken back or taken down, as its versions' records say. */
export interface Takedown {
  type: PreprintStatus['type']
  /** When, as stored (`YYYY-MM-DD HH:MM:SS`); null when not recorded. */
  at: string | null
  /** The public reason; null when none was recorded. */
  reason: string | null
  /** Purged: the title, authors and abstract were cleared, so the record carries none. */
  purged?: boolean
}

/** What a deposit is built from (`loadVersionRecord`, `loadBaseRecord`). */
export interface VersionRecord {
  /** A version's own DOI, or the preprint's base DOI, which carries its latest public version. */
  kind: 'version' | 'base'
  preprintId: string
  /** The version; for a base, the version whose metadata it carries. */
  version: number
  /** Came from OSF: its DOIs and item numbers are `osf.io/<id>[_v<n>]`, as COS made them. */
  fromOsf: boolean
  /** The preprint's first posting, `YYYY-MM-DD HH:MM:SS` UTC: a base DOI's posted date. */
  firstPostedAt: string | null
  title: string
  abstract: string | null
  /** `YYYY-MM-DD HH:MM:SS` UTC. */
  postedAt: string | null
  language: string | null
  licenseUrl: string | null
  publicationDoi: string | null
  authors: {
    name: string
    /** As the author gave them; null on rows saved before the form asked, which are split. */
    givenName: string | null
    familyName: string | null
    orcid: string | null
    /**
     * Sent as authenticated: verified here (the author's account or OSF profile signed in with
     * it), or Crossref had it so for an OSF-era DOI (`version_authors.orcid_authenticated`).
     */
    orcidVerified: boolean
    affiliation: string | null
    /** `https://ror.org/<id>`, picked or matched on the Authors step. */
    affiliationRor: string | null
    /** Crossref's suffix for an OSF-era author; null otherwise. */
    suffix?: string | null
    /** Affiliations after the first, as Crossref has them for an OSF-era author. */
    moreAffiliations?: { name: string; ror?: string | null }[]
  }[]
  /**
   * The DOIs the record names (`relatedDois`): real ones, and those Doily took in the mode it
   * runs in now (registered or on their way), so a test run links its versions too. A version
   * names the base and the version just before it; a base names every version, oldest first.
   */
  baseDoi: string | null
  previousDoi: string | null
  versionDois: string[]
  /** Withdrawn; null while it is up. */
  takedown: Takedown | null
}

const DOI = /^10\.\d{4,9}\/\S+$/
const ORCID = /^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/
const ROR = /^0[a-z0-9]{6}\d{2}$/

/**
 * Every string with only characters XML allows: U+FFFE stood in for a hyphen in some
 * abstracts ("self\uFFFEesteem"), so it becomes one; the rest are dropped. Crossref refuses a
 * record with any of them.
 */
export function xmlSafe(v: unknown): unknown {
  if (typeof v === 'string') {
    return (
      v
        .replace(/\uFFFE/g, '-')
        // oxlint-disable-next-line no-control-regex -- the characters XML refuses
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFF]|\p{Cs}/gu, '')
    )
  }
  if (Array.isArray(v)) return v.map(xmlSafe)
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, xmlSafe(x)]))
  }
  return v
}

export function depositInput(r: VersionRecord, appUrl: string): PreprintDepositInput {
  return xmlSafe(buildInput(r, appUrl)) as PreprintDepositInput
}

function buildInput(r: VersionRecord, appUrl: string): PreprintDepositInput {
  const base = r.kind === 'base'
  // A base stands for the whole preprint, so it is dated by its first posting (Travis,
  // 2026-12-17); a version by its own.
  const postedDate = (
    (base ? r.firstPostedAt : null) ??
    r.postedAt ??
    new Date().toISOString()
  ).slice(0, 10)
  // A version's DOI resolves to that version's page (with the banner, once withdrawn); the base DOI to
  // the preprint's, which goes to the latest version.
  const page = `${appUrl.replace(/\/$/, '')}/preprint/${encodeURIComponent(r.preprintId)}`
  const url = base ? page : `${page}/v${r.version}`
  // COS numbered OSF's DOIs `osf.io/<id>[_v<n>]`, as their names; kept for every OSF-era preprint.
  const item = r.fromOsf ? `osf.io/${r.preprintId}` : r.preprintId
  const numbering = base
    ? { itemNumber: item }
    : { itemNumber: `${item}_v${r.version}`, version: String(r.version) }
  const versions = base
    ? unique(r.versionDois).map((identifier) => relation('hasVersion', identifier))
    : unique([r.baseDoi, r.previousDoi]).map((identifier) => relation('isVersionOf', identifier))
  if (r.takedown?.purged) {
    // What a purge leaves, and nothing it cleared: no authors, abstract, license, language or
    // journal article. Crossref requires a title, so the cleared one.
    return {
      url,
      title: r.title,
      ...(versions.length ? { relations: versions } : {}),
      postedDate,
      groupTitle: 'PsyArXiv',
      ...numbering,
      status: status(r.takedown),
    }
  }
  const abstract = paragraphs(r.abstract)
  const language = r.language?.trim().toLowerCase()
  const publication = r.publicationDoi && isDoi(r.publicationDoi) ? r.publicationDoi : null
  const relations: PreprintRelation[] = [
    ...versions,
    ...(publication ? [relation('isPreprintOf', publication)] : []),
  ]
  const withdrawn = r.takedown?.type === 'withdrawn'
  return {
    url,
    // As it reads wherever it leaves the site.
    title: withdrawn ? displayTitle(r.title.trim(), 'withdrawn') : r.title.trim(),
    ...(abstract ? { abstract } : {}),
    contributors: r.authors.map(contributor),
    ...(language && /^[a-z]{2}$/.test(language) ? { language } : {}),
    ...(r.licenseUrl ? { license: { url: r.licenseUrl, startDate: postedDate } } : {}),
    ...(relations.length ? { relations } : {}),
    postedDate,
    groupTitle: 'PsyArXiv',
    ...numbering,
    ...(r.takedown ? { status: status(r.takedown) } : {}),
  }
}

/** Well-formed DOIs, each once (DOIs are case-insensitive). */
function unique(dois: (string | null)[]): string[] {
  const seen = new Set<string>()
  return dois.filter((d): d is string => {
    if (!isDoi(d) || seen.has(d.toLowerCase())) return false
    seen.add(d.toLowerCase())
    return true
  })
}

/** Crossref's status block: the reason is required, so a missing one says what happened. */
function status(t: Takedown): PreprintStatus {
  const date = t.at?.slice(0, 10)
  const reason = t.reason?.trim().slice(0, 2000)
  return {
    type: t.type,
    ...(date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? { date } : {}),
    description: reason || `This preprint was ${t.type}.`,
  }
}

function contributor(a: VersionRecord['authors'][number]): PreprintContributor {
  const { givenName: given, familyName: family } = nameParts(a)
  const orcid = bareOrcid(a.orcid)
  const affiliation = a.affiliation?.trim()
  const affiliations = [
    ...(affiliation ? [{ name: affiliation, ror: a.affiliationRor }] : []),
    ...(a.moreAffiliations ?? []),
  ]
    .map((x) => ({ name: x.name.trim(), ror: rorUri(x.ror ?? null) }))
    .filter((x) => x.name)
    .map((x) => (x.ror ? { name: x.name, idType: 'ror' as const, id: x.ror } : x.name))
  const suffix = a.suffix?.trim()
  return {
    kind: 'person',
    ...(given ? { givenName: given } : {}),
    familyName: family,
    ...(suffix && suffix.length <= 10 ? { suffix } : {}),
    ...(orcid ? { orcid } : {}),
    ...(orcid && a.orcidVerified ? { orcidAuthenticated: true as const } : {}),
    ...(affiliations.length ? { affiliations } : {}),
    role: 'author',
  }
}

/** Paragraphs separated by one blank line, as Doily reads them; null when there is no text. */
export function paragraphs(text: string | null): string | null {
  const ps = (text ?? '')
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
  return ps.length ? ps.join('\n\n') : null
}

export function bareOrcid(raw: string | null): string | null {
  const v = (raw ?? '')
    .trim()
    .replace(/^https?:\/\/orcid\.org\//i, '')
    .toUpperCase()
  return ORCID.test(v) ? v : null
}

/** `version_authors.more_affiliations`, read leniently: a malformed value sends none. */
function moreAffiliations(raw: string): { name: string; ror?: string | null }[] {
  try {
    const list = JSON.parse(raw) as unknown
    return Array.isArray(list)
      ? list.filter((x): x is { name: string; ror?: string | null } => {
          if (!x || typeof x !== 'object') return false
          const { name, ror } = x as { name?: unknown; ror?: unknown }
          return typeof name === 'string' && (ror == null || typeof ror === 'string')
        })
      : []
  } catch {
    return []
  }
}

/** A malformed ROR id would get the whole deposit refused, so it is dropped instead. */
function rorUri(raw: string | null): string | null {
  const v = (raw ?? '').trim().replace(/^https?:\/\/ror\.org\//i, '')
  return ROR.test(v) ? `https://ror.org/${v}` : null
}

function isDoi(v: string | null): v is string {
  return !!v && DOI.test(v)
}

const relation = (
  relationshipType: PreprintRelation['relationshipType'],
  identifier: string,
): PreprintRelation => ({ relationshipType, identifierType: 'doi', identifier })

// --- Reading a version ------------------------------------------------------

/** What the version (or a submission, for the preview) says, before authors and related DOIs. */
interface Loaded {
  preprintId: string
  version: number
  title: string
  abstract: string | null
  postedAt: string | null
  fromOsf: boolean
  firstPostedAt: string | null
  /**
   * Where the authors are read: the version's own (`version_authors`), a submission's (the
   * moderators' preview), or the preprint's, for a version imported from OSF before versions
   * kept their own.
   */
  authorsOf: { versionId: string } | { submissionId: string } | { preprintId: string }
  language: string | null
  licenseUrl: string | null
  publicationDoi: string | null
  takedown: Takedown | null
}

/** A version's state and its preprint's, with when and why it was taken back or down. */
interface States {
  preprintState: string
  versionState: string
  withdrawnAt: string | null
  withdrawalReason: string | null
  purged: number
}

function takedownOf(s: States): Takedown | null {
  if (s.preprintState === 'withdrawn' || s.versionState === 'withdrawn' || s.purged) {
    return {
      type: 'withdrawn',
      at: s.withdrawnAt,
      reason: s.withdrawalReason,
      ...(s.purged ? { purged: true } : {}),
    }
  }
  return null
}

/**
 * A version, as `depositInput` takes it; null when there is no such version. It reads the
 * version's own metadata (schema `preprint_versions`), as accepted or imported. One imported from
 * OSF before versions kept their own (`HAS_OWN_RECORD`) reads the catalog: its own title and
 * abstract, the preprint's authors, license and language. No new `_v<n>` DOI is made for such a
 * version, since the preprint's authors may not be its: this is read for a base carrying it as
 * the latest, and for a DOI made before that rule. `mode` is the one
 * Doily runs in now (null when unknown): DOIs deposited in it are named, other modes' are not.
 *
 * A purged version reads only what the purge kept (the dates, the DOIs, the reason, the cleared
 * title): never its authors or abstract, which may linger in its submission.
 */
export async function loadVersionRecord(
  db: D1Database,
  versionId: string,
  mode: DoiMode | null,
): Promise<VersionRecord | null> {
  const s = await db
    .prepare(
      `SELECT v.preprint_id AS preprintId, v.version, v.posted_at AS postedAt,
         p.source = 'osf' AS fromOsf, p.first_posted_at AS firstPostedAt,
         p.state AS preprintState, v.state AS versionState,
         coalesce(v.withdrawn_at, p.withdrawn_at) AS withdrawnAt,
         coalesce(v.withdrawal_reason, p.withdrawal_reason) AS withdrawalReason,
         p.purged_at IS NOT NULL AS purged, p.title AS purgedTitle
       FROM preprint_versions v JOIN preprints p ON p.id = v.preprint_id
       WHERE v.id = ?`,
    )
    .bind(versionId)
    .first<
      Pick<Loaded, 'preprintId' | 'version' | 'postedAt' | 'firstPostedAt'> &
        States & { purgedTitle: string; fromOsf: number }
    >()
  if (!s) return null
  const takedown = takedownOf(s)
  if (takedown?.purged) {
    const related = await relatedDoisQuery(db, s.preprintId, mode).all<RelatedRow>()
    return {
      kind: 'version',
      preprintId: s.preprintId,
      version: s.version,
      fromOsf: !!s.fromOsf,
      firstPostedAt: s.firstPostedAt,
      title: s.purgedTitle,
      abstract: null,
      postedAt: s.postedAt,
      language: null,
      licenseUrl: null,
      publicationDoi: null,
      authors: [],
      ...relatedFor(related.results, s.version),
      takedown,
    }
  }
  const v = await db
    .prepare(
      `SELECT v.preprint_id AS preprintId, v.version, v.title,
         CASE WHEN v.abstract IS NULL AND v.version = p.current_version THEN p.abstract
              ELSE v.abstract END AS abstract,
         v.posted_at AS postedAt, ${HAS_OWN_RECORD('v')} AS own,
         CASE WHEN ${HAS_OWN_RECORD('v')} THEN v.language ELSE p.language END AS language,
         l.url AS licenseUrl, p.publication_doi AS publicationDoi
       FROM preprint_versions v
       JOIN preprints p ON p.id = v.preprint_id
       LEFT JOIN licenses l
         ON l.id = CASE WHEN ${HAS_OWN_RECORD('v')} THEN v.license_id ELSE p.license_id END
       WHERE v.id = ?`,
    )
    .bind(versionId)
    .first<Omit<Loaded, 'takedown' | 'authorsOf' | 'fromOsf' | 'firstPostedAt'> & { own: number }>()
  if (!v) return null
  const { own, ...rest } = v
  const authorsOf = own ? { versionId } : { preprintId: v.preprintId }
  return withAuthors(
    db,
    { ...rest, fromOsf: !!s.fromOsf, firstPostedAt: s.firstPostedAt, authorsOf, takedown },
    mode,
  )
}

/**
 * The preprint's base DOI record: its latest version, with every version's DOI as `hasVersion`. Null when the preprint has no versions. `own`
 * is the base's DOI when known before Doily has it (the first create names it): never listed as a
 * version of itself, as an old OSF version 1's plain DOI would be.
 */
export async function loadBaseRecord(
  db: D1Database,
  preprintId: string,
  mode: DoiMode | null,
  own: string | null = null,
): Promise<VersionRecord | null> {
  const latest = await db
    .prepare(`SELECT id FROM preprint_versions WHERE preprint_id = ? ORDER BY version DESC LIMIT 1`)
    .bind(preprintId)
    .first<{ id: string }>()
  const r = latest ? await loadVersionRecord(db, latest.id, mode) : null
  if (!r) return null
  const self = (own ?? r.baseDoi)?.toLowerCase()
  return { ...r, kind: 'base', versionDois: r.versionDois.filter((d) => d.toLowerCase() !== self) }
}

interface RelatedRow {
  version: number
  kind: 'version' | 'base'
  doi: string | null
}

/**
 * Each version's DOI and the base's, as a record may name them: a real one, or one registered in
 * `mode`. One still pending is left out, since Crossref refuses a relation to a DOI it does not
 * have yet; `linkRelated` sends the record again once it registers. A version with a row here
 * takes the row's DOI, so an old OSF version whose plain DOI has become the base names its new
 * `_v<n>` once registered, not the plain one.
 */
function relatedDoisQuery(db: D1Database, preprintId: string, mode: DoiMode | null) {
  return db
    .prepare(
      `SELECT pv.version, 'version' AS kind,
         CASE WHEN d.version_id IS NULL THEN pv.doi
              WHEN d.doi IS NULL THEN NULL
              WHEN d.mode = ? AND d.status = 'registered' THEN d.doi
              WHEN d.mode = ? AND d.status = 'pending' THEN NULL
              ELSE pv.doi END AS doi
       FROM preprint_versions pv LEFT JOIN version_dois d ON d.version_id = pv.id
       WHERE pv.preprint_id = ?
       UNION ALL
       SELECT 0, 'base', coalesce(
           (SELECT d.doi FROM version_dois d
            WHERE d.preprint_id = p.id AND d.kind = 'base' AND d.mode = ? AND d.status = 'registered'),
           p.base_doi)
       FROM preprints p WHERE p.id = ?
       ORDER BY 1`,
    )
    .bind(mode, mode, preprintId, mode, preprintId)
}

/** The base, the version before `version`, and every version's own DOI, oldest first. */
function relatedFor(
  rows: RelatedRow[],
  version: number,
): Pick<VersionRecord, 'baseDoi' | 'previousDoi' | 'versionDois'> {
  const base = rows.find((r) => r.kind === 'base')?.doi ?? null
  // A version's own DOI: never the base's (an old OSF version 1's plain DOI, once it is the base).
  const own = (r: RelatedRow | undefined) =>
    r?.doi && r.doi.toLowerCase() !== base?.toLowerCase() ? r.doi : null
  const versions = rows.filter((r) => r.kind === 'version')
  return {
    baseDoi: base,
    previousDoi: own(versions.find((r) => r.version === version - 1)),
    versionDois: versions.map(own).filter((d): d is string => !!d),
  }
}

/**
 * What a submission would deposit if accepted now, for the moderators' preview. A new preprint
 * has no id yet, so its address shows `xxxxx`.
 */
export async function submissionRecord(
  db: D1Database,
  submissionId: string,
  mode: DoiMode | null,
): Promise<VersionRecord | null> {
  const s = await db
    .prepare(
      `SELECT s.preprint_id, s.version, s.title, s.abstract, s.decided_at, s.state, s.language,
         l.url AS license_url, coalesce(s.publication_doi, p.publication_doi) AS publication_doi,
         p.current_version, p.source = 'osf' AS from_osf, p.first_posted_at
       FROM submissions s
       LEFT JOIN preprints p ON p.id = s.preprint_id
       LEFT JOIN licenses l ON l.id = s.license_id
       WHERE s.id = ?`,
    )
    .bind(submissionId)
    .first<{
      preprint_id: string | null
      version: number | null
      title: string
      abstract: string | null
      decided_at: string | null
      state: string
      language: string | null
      license_url: string | null
      publication_doi: string | null
      current_version: number | null
      from_osf: number | null
      first_posted_at: string | null
    }>()
  if (!s) return null
  return withAuthors(
    db,
    {
      preprintId: s.preprint_id ?? 'xxxxx',
      version: s.preprint_id ? (s.version ?? (s.current_version ?? 0) + 1) : 1,
      title: s.title,
      abstract: s.abstract,
      postedAt: s.state === 'accepted' ? s.decided_at : null,
      fromOsf: !!s.from_osf,
      firstPostedAt: s.first_posted_at,
      authorsOf: { submissionId },
      language: s.language,
      licenseUrl: s.license_url,
      publicationDoi: s.publication_doi,
      takedown: null,
    },
    mode,
  )
}

async function withAuthors(
  db: D1Database,
  v: Loaded,
  mode: DoiMode | null,
): Promise<VersionRecord> {
  // An ORCID counts as authenticated when the author's account, or their OSF profile, signed in
  // with that very ORCID. An imported version without a record of its own has the catalog's
  // authors, the preprint's, without the affiliation: the catalog's is the person's employer
  // now, from their OSF profile, not one given for this paper.
  const of = v.authorsOf
  const authorsQuery =
    'versionId' in of
      ? db
          .prepare(
            `SELECT a.name, a.given_name, a.family_name, a.orcid, a.affiliation,
               a.affiliation_ror AS affiliationRor, a.suffix,
               a.more_affiliations AS moreAffiliations,
               (a.orcid_authenticated = 1
                 OR EXISTS (SELECT 1 FROM people pe LEFT JOIN users u ON u.id = pe.user_id
                       WHERE pe.id = a.person_id
                         AND ((pe.orcid_verified = 1 AND pe.orcid = a.orcid)
                           OR (u.orcid_verified = 1 AND u.orcid = a.orcid)))) AS verified
             FROM version_authors a WHERE a.version_id = ? ORDER BY a.position`,
          )
          .bind(of.versionId)
      : 'submissionId' in of
        ? db
            .prepare(
              `SELECT a.name, a.given_name, a.family_name, a.orcid, a.affiliation,
             a.affiliation_ror AS affiliationRor,
             (EXISTS (SELECT 1 FROM users u
                      WHERE u.id = a.user_id AND u.orcid_verified = 1 AND u.orcid = a.orcid)
              OR EXISTS (SELECT 1 FROM people pe
                      WHERE pe.id = a.person_id AND pe.orcid_verified = 1 AND pe.orcid = a.orcid))
               AS verified
           FROM submission_authors a WHERE a.submission_id = ? ORDER BY a.position`,
            )
            .bind(of.submissionId)
        : db
            .prepare(
              `SELECT pe.name, pe.given_name, pe.family_name, pe.orcid, NULL AS affiliation,
             NULL AS affiliationRor, pe.orcid_verified AS verified
           FROM preprint_authors pa JOIN people pe ON pe.id = pa.person_id
           WHERE pa.preprint_id = ? ORDER BY pa.position`,
            )
            .bind(of.preprintId)
  const [authors, related] = await db.batch([
    authorsQuery,
    relatedDoisQuery(db, v.preprintId, mode),
  ])
  return {
    kind: 'version',
    preprintId: v.preprintId,
    version: v.version,
    fromOsf: v.fromOsf,
    firstPostedAt: v.firstPostedAt,
    title: v.title,
    abstract: v.abstract,
    postedAt: v.postedAt,
    language: v.language,
    licenseUrl: v.licenseUrl,
    publicationDoi: v.publicationDoi,
    authors: (
      authors!.results as {
        name: string
        given_name: string | null
        family_name: string | null
        orcid: string | null
        affiliation: string | null
        affiliationRor: string | null
        suffix?: string | null
        moreAffiliations?: string | null
        verified: number
      }[]
    ).map((a) => ({
      name: a.name,
      givenName: a.given_name,
      familyName: a.family_name,
      // A submission's ORCID iDs come only from authors' own accounts; an iD typed on a
      // draft before that is not sent.
      orcid: 'submissionId' in of && !a.verified ? null : a.orcid,
      orcidVerified: !!a.verified,
      affiliation: a.affiliation,
      affiliationRor: a.affiliationRor,
      ...(a.suffix ? { suffix: a.suffix } : {}),
      ...(a.moreAffiliations ? { moreAffiliations: moreAffiliations(a.moreAffiliations) } : {}),
    })),
    ...relatedFor(related!.results as RelatedRow[], v.version),
    takedown: v.takedown,
  }
}
