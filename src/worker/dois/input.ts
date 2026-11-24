/**
 * A version as Doily's preprint input (`preprintInputSchema` in Doily's
 * src/deposit/inputs.ts), which Doily writes as Crossref `posted_content type="preprint"`.
 *
 * Each version is its own record: its own title, abstract, authors and licence from the
 * submission it came from, its own page as the DOI's target, `<id>_v<n>` as its item number,
 * and `isVersionOf` every earlier version's DOI, OSF's `10.31234` ones included. The journal
 * article, when the authors name one, is the work's, so every version carries it.
 *
 * `version` is for Crossref's `version_info`, which Doily does not take yet; its schema drops
 * keys it doesn't know, so it is sent now and used once Doily has it.
 */
import type { DoiMode } from '~/db/schema'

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

export interface PreprintDepositInput {
  url: string
  title: string
  abstract?: string
  contributors: PreprintContributor[]
  language?: string
  license?: { url: string; startDate: string }
  relations?: PreprintRelation[]
  postedDate: string
  groupTitle: string
  itemNumber: string
  version: string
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
}

const DOI = /^10\.\d{4,9}\/\S+$/
const ORCID = /^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/
const ROR = /^0[a-z0-9]{6}\d{2}$/

export function depositInput(r: VersionRecord, appUrl: string): PreprintDepositInput {
  const postedDate = (r.postedAt ?? new Date().toISOString()).slice(0, 10)
  const abstract = paragraphs(r.abstract)
  const language = r.language?.trim().toLowerCase()
  const versionOf = [...new Set([r.workDoi, ...r.earlierDois].filter(isDoi))]
  const publication = r.publicationDoi && isDoi(r.publicationDoi) ? r.publicationDoi : null
  const relations: PreprintRelation[] = [
    ...versionOf.map((identifier) => relation('isVersionOf', identifier)),
    ...(publication ? [relation('isPreprintOf', publication)] : []),
  ]
  return {
    // The DOI names one version, so it resolves to that version's page.
    url: `${appUrl.replace(/\/$/, '')}/preprint/${encodeURIComponent(r.preprintId)}/v${r.version}`,
    title: r.title.trim(),
    ...(abstract ? { abstract } : {}),
    contributors: r.authors.map(contributor),
    ...(language && /^[a-z]{2}$/.test(language) ? { language } : {}),
    ...(r.licenseUrl ? { license: { url: r.licenseUrl, startDate: postedDate } } : {}),
    ...(relations.length ? { relations } : {}),
    postedDate,
    groupTitle: 'PsyArXiv',
    itemNumber: `${r.preprintId}_v${r.version}`,
    version: String(r.version),
  }
}

function contributor(a: VersionRecord['authors'][number]): PreprintContributor {
  const { given, family } = splitName(a.name)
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

/**
 * "Jane Q. Smith" → given "Jane Q.", family "Smith". Authors give one name, and Crossref needs a
 * family name; particles ("van der Berg") come out wrong.
 */
export function splitName(name: string): { given: string | null; family: string } {
  const parts = name.trim().split(/\s+/)
  const family = parts.pop() ?? name
  return { given: parts.length ? parts.join(' ') : null, family }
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
}

/**
 * A version accepted here, as `depositInput` takes it; null when there is no such version or it
 * came from OSF (no submission to read its authors from). `mode` is the one Doily runs in now
 * (null when unknown): earlier versions' DOIs minted in it are named, other modes' are not.
 */
export async function loadVersionRecord(
  db: D1Database,
  versionId: string,
  mode: DoiMode | null,
): Promise<VersionRecord | null> {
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
    .first<Base>()
  return v ? withAuthors(db, v, mode) : null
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
        `SELECT a.name, a.orcid, a.affiliation, a.affiliation_ror AS affiliationRor,
           (EXISTS (SELECT 1 FROM users u
                    WHERE u.id = a.user_id AND u.orcid_verified = 1 AND u.orcid = a.orcid)
            OR EXISTS (SELECT 1 FROM people pe
                    WHERE pe.id = a.person_id AND pe.orcid_verified = 1 AND pe.orcid = a.orcid))
             AS verified
         FROM submission_authors a WHERE a.submission_id = ? ORDER BY a.position`,
      )
      .bind(v.submissionId),
    db
      .prepare(
        `SELECT coalesce(pv.doi,
           CASE WHEN d.mode = ? AND d.status != 'failed' THEN d.doi END) AS doi
         FROM preprint_versions pv LEFT JOIN version_dois d ON d.version_id = pv.id
         WHERE pv.preprint_id = ? AND pv.version < ? ORDER BY pv.version`,
      )
      .bind(mode, v.preprintId, v.version),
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
        orcid: string | null
        affiliation: string | null
        affiliationRor: string | null
        verified: number
      }[]
    ).map((a) => ({
      name: a.name,
      orcid: a.orcid,
      orcidVerified: !!a.verified,
      affiliation: a.affiliation,
      affiliationRor: a.affiliationRor,
    })),
    earlierDois: (earlier!.results as { doi: string | null }[])
      .map((r) => r.doi)
      .filter((d): d is string => !!d),
    workDoi: null,
  }
}
