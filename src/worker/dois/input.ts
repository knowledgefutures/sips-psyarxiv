/**
 * A version as Doily's preprint input (`preprintInputSchema` in Doily's
 * src/deposit/inputs.ts), which Doily writes as Crossref `posted_content type="preprint"`.
 *
 * Each version is its own record: its own title, abstract, authors and licence from the
 * submission it came from, its own page as the DOI's target, `<id>_v<n>` as its item number,
 * `version` (Crossref's `version_info`) its number, and `isVersionOf` every earlier version's
 * DOI, OSF's `10.31234` ones included. The journal article, when the authors name one, is the
 * work's, so every version carries it.
 *
 * A withdrawn or removed preprint's versions carry Crossref's `status` (Doily's
 * `postedContentStatusSchema`): withdrawn, with the title as it reads off the site
 * ("Withdrawn: …"); removed, with only what the tombstone shows (the dates, the DOIs, the public
 * reason) and the tombstone's title, since Crossref requires one.
 */
import type { DoiMode } from '~/db/schema'
import { nameParts } from '~/shared/names'
import { displayTitle, REMOVED_TITLE } from '~/shared/withdrawal'

export interface PreprintContributor {
  kind: 'person'
  givenName?: string
  familyName: string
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
  relationshipType: 'isVersionOf' | 'isPreprintOf'
  identifierType: 'doi'
  identifier: string
}

/** Crossref's `posted_content/status`: why a preprint was withdrawn or removed, and when. */
export interface PreprintStatus {
  type: 'withdrawn' | 'removed'
  /** `YYYY-MM-DD`. */
  date?: string
  /** The public reason, for readers. */
  description: string
}

export interface PreprintDepositInput {
  url: string
  title: string
  abstract?: string
  /** Left out of a removed preprint's record. */
  contributors?: PreprintContributor[]
  language?: string
  license?: { url: string; startDate: string }
  relations?: PreprintRelation[]
  postedDate: string
  groupTitle: string
  itemNumber: string
  version: string
  status?: PreprintStatus
}

/** A preprint taken back or taken down, as its versions' records say. */
export interface Takedown {
  type: PreprintStatus['type']
  /** When, as stored (`YYYY-MM-DD HH:MM:SS`); null when not recorded. */
  at: string | null
  /** The public reason; null when none was recorded. */
  reason: string | null
}

/** What a version's deposit is built from (`loadVersionRecord`). */
export interface VersionRecord {
  preprintId: string
  version: number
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
    orcidVerified: boolean
    affiliation: string | null
    /** `https://ror.org/<id>`, picked or matched on the Authors step. */
    affiliationRor: string | null
  }[]
  /**
   * Earlier versions' DOIs, oldest first: the real ones, and those Doily minted in the mode it
   * runs in now (registered or on their way), so a test run links its versions too.
   */
  earlierDois: string[]
  /** The work's DOI, when versions are minted under one (scheme.ts); null otherwise. */
  workDoi: string | null
  /** Withdrawn or removed; null while it is up. */
  takedown: Takedown | null
}

const DOI = /^10\.\d{4,9}\/\S+$/
const ORCID = /^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/
const ROR = /^0[a-z0-9]{6}\d{2}$/

export function depositInput(r: VersionRecord, appUrl: string): PreprintDepositInput {
  const postedDate = (r.postedAt ?? new Date().toISOString()).slice(0, 10)
  // The DOI names one version, so it resolves to that version's page (a tombstone, once removed).
  const url = `${appUrl.replace(/\/$/, '')}/preprint/${encodeURIComponent(r.preprintId)}/v${r.version}`
  const versionOf = [...new Set([r.workDoi, ...r.earlierDois].filter(isDoi))]
  if (r.takedown?.type === 'removed') {
    // What the tombstone shows, and nothing it hides: no authors, abstract, licence, language or
    // journal article. Crossref requires a title, so the tombstone's.
    return {
      url,
      title: REMOVED_TITLE,
      ...(versionOf.length
        ? { relations: versionOf.map((identifier) => relation('isVersionOf', identifier)) }
        : {}),
      postedDate,
      groupTitle: 'PsyArXiv',
      itemNumber: `${r.preprintId}_v${r.version}`,
      version: String(r.version),
      status: status(r.takedown),
    }
  }
  const abstract = paragraphs(r.abstract)
  const language = r.language?.trim().toLowerCase()
  const publication = r.publicationDoi && isDoi(r.publicationDoi) ? r.publicationDoi : null
  const relations: PreprintRelation[] = [
    ...versionOf.map((identifier) => relation('isVersionOf', identifier)),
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
    itemNumber: `${r.preprintId}_v${r.version}`,
    version: String(r.version),
    ...(r.takedown ? { status: status(r.takedown) } : {}),
  }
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
  const ror = rorUri(a.affiliationRor)
  return {
    kind: 'person',
    ...(given ? { givenName: given } : {}),
    familyName: family,
    ...(orcid ? { orcid } : {}),
    ...(orcid && a.orcidVerified ? { orcidAuthenticated: true as const } : {}),
    ...(affiliation
      ? {
          affiliations: [
            ror ? { name: affiliation, idType: 'ror' as const, id: ror } : affiliation,
          ],
        }
      : {}),
    role: 'author',
  }
}

/** Paragraphs separated by one blank line, as Doily reads them; null when there is no text. */
function paragraphs(text: string | null): string | null {
  const ps = (text ?? '')
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
  return ps.length ? ps.join('\n\n') : null
}

function bareOrcid(raw: string | null): string | null {
  const v = (raw ?? '')
    .trim()
    .replace(/^https?:\/\/orcid\.org\//i, '')
    .toUpperCase()
  return ORCID.test(v) ? v : null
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

/** What the version and its submission say, before authors and earlier DOIs are read. */
interface Base {
  preprintId: string
  version: number
  title: string
  abstract: string | null
  postedAt: string | null
  submissionId: string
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
  removedAt: string | null
  removalReason: string | null
}

function takedownOf(s: States): Takedown | null {
  if (s.preprintState === 'removed' || s.versionState === 'removed') {
    return { type: 'removed', at: s.removedAt, reason: s.removalReason }
  }
  if (s.preprintState === 'withdrawn' || s.versionState === 'withdrawn') {
    return { type: 'withdrawn', at: s.withdrawnAt, reason: s.withdrawalReason }
  }
  return null
}

/**
 * A version accepted here, as `depositInput` takes it; null when there is no such version or it
 * came from OSF (no submission to read its authors from). `mode` is the one Doily runs in now
 * (null when unknown): earlier versions' DOIs minted in it are named, other modes' are not.
 *
 * A removed version reads only what its tombstone shows (the dates, the DOIs, the reason), all of
 * which a purge keeps: never its submission, whose title and authors the tombstone hides.
 */
export async function loadVersionRecord(
  db: D1Database,
  versionId: string,
  mode: DoiMode | null,
): Promise<VersionRecord | null> {
  const s = await db
    .prepare(
      `SELECT v.preprint_id AS preprintId, v.version, v.posted_at AS postedAt,
         p.state AS preprintState, v.state AS versionState,
         coalesce(v.withdrawn_at, p.withdrawn_at) AS withdrawnAt,
         coalesce(v.withdrawal_reason, p.withdrawal_reason) AS withdrawalReason,
         p.removed_at AS removedAt, p.removal_reason AS removalReason
       FROM preprint_versions v JOIN preprints p ON p.id = v.preprint_id
       WHERE v.id = ?`,
    )
    .bind(versionId)
    .first<Pick<Base, 'preprintId' | 'version' | 'postedAt'> & States>()
  if (!s) return null
  const takedown = takedownOf(s)
  if (takedown?.type === 'removed') {
    const earlier = await earlierDoisQuery(db, s.preprintId, s.version, mode).all<{
      doi: string | null
    }>()
    return {
      preprintId: s.preprintId,
      version: s.version,
      title: REMOVED_TITLE,
      abstract: null,
      postedAt: s.postedAt,
      language: null,
      licenseUrl: null,
      publicationDoi: null,
      authors: [],
      earlierDois: dois(earlier.results),
      workDoi: null,
      takedown,
    }
  }
  const v = await db
    .prepare(
      `SELECT v.preprint_id AS preprintId, v.version, v.title, v.abstract, v.posted_at AS postedAt,
         v.submission_id AS submissionId, s.language, l.url AS licenseUrl,
         p.publication_doi AS publicationDoi
       FROM preprint_versions v
       JOIN preprints p ON p.id = v.preprint_id
       JOIN submissions s ON s.id = v.submission_id
       LEFT JOIN licenses l ON l.id = coalesce(s.license_id, p.license_id)
       WHERE v.id = ?`,
    )
    .bind(versionId)
    .first<Omit<Base, 'takedown'>>()
  return v ? withAuthors(db, { ...v, takedown }, mode) : null
}

/** Earlier versions' DOIs, oldest first: real ones, and those minted in `mode` and not refused. */
function earlierDoisQuery(
  db: D1Database,
  preprintId: string,
  version: number,
  mode: DoiMode | null,
) {
  return db
    .prepare(
      `SELECT coalesce(pv.doi,
         CASE WHEN d.mode = ? AND d.status != 'failed' THEN d.doi END) AS doi
       FROM preprint_versions pv LEFT JOIN version_dois d ON d.version_id = pv.id
       WHERE pv.preprint_id = ? AND pv.version < ? ORDER BY pv.version`,
    )
    .bind(mode, preprintId, version)
}

const dois = (rows: { doi: string | null }[]) =>
  rows.map((r) => r.doi).filter((d): d is string => !!d)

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
         p.current_version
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
      submissionId,
      language: s.language,
      licenseUrl: s.license_url,
      publicationDoi: s.publication_doi,
      takedown: null,
    },
    mode,
  )
}

async function withAuthors(db: D1Database, v: Base, mode: DoiMode | null): Promise<VersionRecord> {
  // An ORCID counts as authenticated when the author's account, or their OSF profile, signed in
  // with that very ORCID.
  const [authors, earlier] = await db.batch([
    db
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
      .bind(v.submissionId),
    earlierDoisQuery(db, v.preprintId, v.version, mode),
  ])
  return {
    preprintId: v.preprintId,
    version: v.version,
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
        verified: number
      }[]
    ).map((a) => ({
      name: a.name,
      givenName: a.given_name,
      familyName: a.family_name,
      orcid: a.orcid,
      orcidVerified: !!a.verified,
      affiliation: a.affiliation,
      affiliationRor: a.affiliationRor,
    })),
    earlierDois: dois(earlier!.results as { doi: string | null }[]),
    workDoi: null,
    takedown: v.takedown,
  }
}
