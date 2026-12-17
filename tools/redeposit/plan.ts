/**
 * What the redeposit sends for each OSF-era DOI: Doily's copy of COS's record (imported from
 * Crossref, `deposit.input`) with a few fields taken from PsyArXiv, by the reconciling table of
 * https://claude.ai/artifact/TBBrWpssGKawSQSiHJTahd (Thomas, 2026-12-10).
 *
 *   From PsyArXiv   the URL, the version number, links between DOIs that exist, the abstract,
 *                   the title, and the license where Crossref has none
 *   From both       ORCIDs (PsyArXiv's verified ones, added to the matching author) and the
 *                   journal article (`isPreprintOf`)
 *   From Crossref   everything else: names, affiliations, ROR, posted date, funding, references
 *
 * A record COS stripped by mistake (no authors, a title such as "REMOVED DUE TO POLICY
 * VIOLATIONS" or "WITHDRAWN", for a preprint published here) gets PsyArXiv's full record instead.
 *
 * A DOI keeps the role its URL gives it now: `osf.io/<id>` (or `/preprint/<id>`) is the base and
 * goes to `/preprint/<id>`, `osf.io/<id>_v<n>` (or `/preprint/<id>/v<n>`) is version n's and goes
 * to `/preprint/<id>/v<n>`. Nothing new is minted.
 *
 * Every DOI is sent, held with a reason (a later pass releases a reason), or skipped as not this
 * job's. Held: withdrawn versions, DOIs with no page here, DOIs Crossref has to move first.
 */
import { nameParts } from '~/shared/names'
import {
  bareOrcid,
  depositInput,
  loadVersionRecord,
  paragraphs,
  type VersionRecord,
} from '~/worker/dois/input'

export type Json = Record<string, unknown>

/** A live deposit as Doily holds it (its `deposit` table). */
export interface DoilyRecord {
  depositId: string
  /** Lowercased. */
  doi: string
  url: string
  /** The deposit's input, as Doily would send it: for an imported DOI, COS's record mapped. */
  input: Json
  /** Crossref has it: imported, or registered through Doily. */
  registered: boolean
  /** What the import could not map (a deposit of `input` would drop it); empty when none. */
  unmapped: string[]
}

export type Role = { kind: 'base' } | { kind: 'version'; version: number }

/**
 * Why a DOI waits: `crossref_move` (filed under another owner, Crossref moves it first),
 * `never_send` (another service's work), `withdrawn`, `no_page`, `unknown_url` (its URL is not a
 * PsyArXiv or OSF page of its own preprint), `url_mismatch` (a `_v<n>` DOI pointing at another
 * version), `not_registered`, `lossy` (the import could not map all of COS's record),
 * `already_registered` (a DOI planned as new that doi.org already knows).
 */
export type HoldReason =
  | 'crossref_move'
  | 'never_send'
  | 'withdrawn'
  | 'no_page'
  | 'unknown_url'
  | 'url_mismatch'
  | 'not_registered'
  | 'lossy'
  | 'already_registered'

/** Not this job's: a DOI not shaped like an OSF-era one, or one PsyArXiv's own sweep sends. */
export type SkipReason = 'not_osf_era' | 'psyarxiv_sends_it'

export type Change =
  | 'new_doi'
  | 'full_record'
  | 'url'
  | 'version'
  | 'title'
  | 'abstract'
  | 'license'
  | 'item_number'
  | 'links_added'
  | 'links_dropped'
  | 'journal'
  | 'orcid'

/** Worth a look before sending; the record goes anyway. */
export type Flag =
  | 'orcid_conflict'
  | 'orcid_unmatched'
  | 'journal_conflict'
  | 'journal_missing'
  | 'abstract_kept'
  | 'base_without_versions'
  | 'author_count_differs'

export interface PlanItem {
  doi: string
  /** Doily's deposit; none for a DOI registered for the first time. */
  depositId?: string
  outcome: 'send' | 'hold' | 'skip'
  reason?: HoldReason | SkipReason
  detail?: string
  preprintId?: string
  role?: 'base' | `v${number}`
  changes: Change[]
  flags: Flag[]
  /** Each changed field as Doily has it and as it would be sent. */
  diff?: Record<string, { before: unknown; after: unknown }>
  /** The record to send, DOI included. */
  input?: Json
}

/** A version whose page shows another DOI than the `_v<n>` Crossref holds for it. */
export interface VersionDoiFix {
  versionId: string
  preprintId: string
  version: number
  state: string
  shows: string | null
  doi: string
}

export interface PlanResult {
  items: PlanItem[]
  versionDoiFixes: VersionDoiFix[]
}

interface Catalog {
  preprints: Map<string, { state: string; purged: boolean; source: string }>
  versions: Map<string, { id: string; version: number; state: string; doi: string | null }[]>
  /** DOIs PsyArXiv's own sweep has a row for (sent, or named in a first create), lowercased. */
  pipelineDois: Set<string>
  pipelineVersions: Set<string>
  /** DOIs PsyArXiv's sweep has registered, which Doily's copy may predate. */
  pipelineRegistered: { doi: string; preprintId: string; version: number; kind: string }[]
  /** Versions with metadata of their own (`HAS_OWN_RECORD`). */
  ownRecord: Set<string>
}

const OSF_DOI = /^10\.\d{4,9}\/osf\.io\/([a-z0-9]+)(?:_v(\d+))?$/
const DOI = /^10\.\d{4,9}\/\S+$/
const VERSION_LINKS = new Set(['isVersionOf', 'hasVersion'])

/** The role a DOI's URL gives it, when the URL is a page of preprint `id`; null otherwise. */
export function roleOf(url: string, id: string): Role | null {
  const m =
    /^https?:\/\/(?:www\.)?osf\.io\/([a-z0-9]+)(?:_v(\d+))?\/?$/i.exec(url.trim()) ??
    /^https?:\/\/(?:www\.)?psyarxiv\.(?:org|com)\/preprint\/([a-z0-9]+)(?:\/v(\d+))?\/?$/i.exec(
      url.trim(),
    )
  if (!m || m[1]!.toLowerCase() !== id.toLowerCase()) return null
  return m[2] ? { kind: 'version', version: Number(m[2]) } : { kind: 'base' }
}

/** A record COS emptied by mistake: no person among its authors and a placeholder title. */
export function isStripped(input: Json): boolean {
  const title = String(input.title ?? '')
    .trim()
    .toUpperCase()
  const people = ((input.contributors as Json[] | undefined) ?? []).filter(
    (c) => c.kind === 'person',
  )
  return (
    people.length === 0 && ['', 'WITHDRAWN', 'REMOVED DUE TO POLICY VIOLATIONS'].includes(title)
  )
}

async function loadCatalog(db: D1Database): Promise<Catalog> {
  const preprints = new Map<string, { state: string; purged: boolean; source: string }>()
  for (const p of (
    await db
      .prepare('SELECT id, state, purged_at IS NOT NULL AS purged, source FROM preprints')
      .all<{ id: string; state: string; purged: number; source: string }>()
  ).results) {
    preprints.set(p.id.toLowerCase(), { state: p.state, purged: !!p.purged, source: p.source })
  }
  const versions: Catalog['versions'] = new Map()
  for (const v of (
    await db.prepare('SELECT id, preprint_id, version, state, doi FROM preprint_versions').all<{
      id: string
      preprint_id: string
      version: number
      state: string
      doi: string | null
    }>()
  ).results) {
    const key = v.preprint_id.toLowerCase()
    const list = versions.get(key) ?? []
    list.push({ id: v.id, version: v.version, state: v.state, doi: v.doi })
    versions.set(key, list)
  }
  const pipelineDois = new Set<string>()
  const pipelineVersions = new Set<string>()
  const pipelineRegistered: Catalog['pipelineRegistered'] = []
  for (const r of (
    await db
      .prepare(
        'SELECT version_id, preprint_id, version, kind, doi, status, mint_request FROM version_dois',
      )
      .all<{
        version_id: string
        preprint_id: string
        version: number
        kind: string
        doi: string | null
        status: string
        mint_request: string | null
      }>()
  ).results) {
    pipelineVersions.add(r.version_id)
    if (r.doi) pipelineDois.add(r.doi.toLowerCase())
    if (r.doi && r.status === 'registered') {
      pipelineRegistered.push({
        doi: r.doi.toLowerCase(),
        preprintId: r.preprint_id,
        version: r.version,
        kind: r.kind,
      })
    }
    try {
      const target = (JSON.parse(r.mint_request ?? 'null') as { target?: { doi?: string } } | null)
        ?.target?.doi
      if (target) pipelineDois.add(target.toLowerCase())
    } catch {
      // A request kept in an older shape names no DOI.
    }
  }
  const ownRecord = new Set(
    (
      await db
        .prepare('SELECT DISTINCT version_id FROM version_authors')
        .all<{ version_id: string }>()
    ).results.map((r) => r.version_id),
  )
  return { preprints, versions, pipelineDois, pipelineVersions, pipelineRegistered, ownRecord }
}

/** Each preprint's registered DOIs by the role their URLs give them. */
interface PreprintRoles {
  base: string[]
  versions: Map<number, string[]>
}

class Roles {
  private readonly byPreprint = new Map<string, PreprintRoles>()

  add(preprintId: string, doi: string, role: Role) {
    const key = preprintId.toLowerCase()
    const entry: PreprintRoles = this.byPreprint.get(key) ?? { base: [], versions: new Map() }
    if (role.kind === 'base') entry.base.push(doi)
    else entry.versions.set(role.version, [...(entry.versions.get(role.version) ?? []), doi])
    this.byPreprint.set(key, entry)
  }

  /** The base: the plain DOI when it is one. */
  base(prefix: string, preprintId: string): string | null {
    const list = this.byPreprint.get(preprintId.toLowerCase())?.base ?? []
    const plain = `${prefix}/osf.io/${preprintId}`.toLowerCase()
    return list.find((d) => d === plain) ?? [...list].sort()[0] ?? null
  }

  /** Version n's DOI: its own `_v<n>` when it has one, else the plain DOI pointing at it. */
  version(prefix: string, preprintId: string, n: number): string | null {
    const list = this.byPreprint.get(preprintId.toLowerCase())?.versions.get(n) ?? []
    const own = `${prefix}/osf.io/${preprintId}_v${n}`.toLowerCase()
    return list.find((d) => d === own) ?? [...list].sort()[0] ?? null
  }

  versionNumbers(preprintId: string): number[] {
    return [...(this.byPreprint.get(preprintId.toLowerCase())?.versions.keys() ?? [])].sort(
      (a, b) => a - b,
    )
  }
}

/**
 * Every live deposit under an OSF-era name, as sent, held or skipped, and the version pages
 * whose DOI should change. `holds` maps DOIs (lowercased) to a hold reason from outside: the
 * lists of DOIs Crossref has to move, and other services' works.
 */
export async function plan(o: {
  db: D1Database
  deposits: DoilyRecord[]
  holds: Map<string, HoldReason>
  appUrl: string
  /** `DOI_PREFIX`: the OSF-era DOIs are `<prefix>/osf.io/<id>` and `…_v<n>`. */
  prefix: string
  /** Journal DOIs doi.org doesn't know (lowercased): Crossref refuses a record linking to one. */
  missing?: Set<string>
}): Promise<PlanResult> {
  const app = o.appUrl.replace(/\/$/, '')
  const missing = o.missing ?? new Set<string>()
  const prefix = o.prefix.toLowerCase()
  const osfDoi = (doi: string) => {
    const m = OSF_DOI.exec(doi)
    return m && doi.startsWith(`${prefix}/`) ? m : null
  }
  const catalog = await loadCatalog(o.db)
  const roles = new Roles()
  const registered = new Set<string>()
  for (const d of o.deposits) {
    if (!d.registered) continue
    registered.add(d.doi)
    const m = osfDoi(d.doi)
    const role = m ? roleOf(d.url, m[1]!) : null
    if (m && role && (!m[2] || (role.kind === 'version' && role.version === Number(m[2])))) {
      roles.add(m[1]!, d.doi, role)
    }
  }

  // Registered by PsyArXiv after Doily's copy was made: they exist, so records may link to them.
  for (const r of catalog.pipelineRegistered) {
    if (registered.has(r.doi)) continue
    registered.add(r.doi)
    const m = osfDoi(r.doi)
    if (!m) continue
    if (r.kind === 'base' && !m[2]) roles.add(m[1]!, r.doi, { kind: 'base' })
    else if (r.kind === 'version' && Number(m[2]) === r.version) {
      roles.add(m[1]!, r.doi, { kind: 'version', version: r.version })
    }
  }

  // OSF-era versions showing their own `_v<n>` that OSF never registered and nothing sends.
  const inDoily = new Set(o.deposits.map((d) => d.doi))
  const fresh: { preprintId: string; versionId: string; version: number; doi: string }[] = []
  for (const [preprintId, list] of catalog.versions) {
    const p = catalog.preprints.get(preprintId)
    if (p?.source !== 'osf' || p.state !== 'published' || p.purged) continue
    for (const v of list) {
      const own = `${prefix}/osf.io/${preprintId}_v${v.version}`
      if (v.state !== 'published' || v.doi?.toLowerCase() !== own) continue
      if (catalog.pipelineVersions.has(v.id) || !catalog.ownRecord.has(v.id)) continue
      if (inDoily.has(own) || o.holds.has(own)) continue
      // Another DOI already is this version at Crossref: registering this one would be a new `_v<n>`.
      if (roles.version(prefix, preprintId, v.version)) continue
      fresh.push({ preprintId, versionId: v.id, version: v.version, doi: own })
      registered.add(own)
      roles.add(preprintId, own, { kind: 'version', version: v.version })
    }
  }
  fresh.sort((a, b) => (a.doi < b.doi ? -1 : 1))

  const items: PlanItem[] = []
  for (const f of fresh) {
    const record = await loadVersionRecord(o.db, f.versionId, 'live')
    if (!record) continue
    const role: Role = { kind: 'version', version: f.version }
    const built = fullRecord(f.doi, null, record, role, versionLinks(f.preprintId, role, f.doi))
    items.push({
      doi: f.doi,
      outcome: 'send',
      preprintId: f.preprintId,
      role: `v${f.version}`,
      changes: ['new_doi'],
      flags: built.flags,
      diff: built.diff,
      input: built.input,
    })
  }
  const sorted = [...o.deposits].sort((a, b) => (a.doi < b.doi ? -1 : 1))
  for (const d of sorted) {
    const item = await planOne(d)
    items.push(item)
  }

  // Version pages showing another DOI than the `_v<n>` Crossref holds for that version.
  const versionDoiFixes: VersionDoiFix[] = []
  for (const [preprintId, list] of catalog.versions) {
    const p = catalog.preprints.get(preprintId)
    if (p?.source !== 'osf') continue
    for (const v of list) {
      if (catalog.pipelineVersions.has(v.id)) continue
      const own = `${prefix}/osf.io/${preprintId}_v${v.version}`
      if (!registered.has(own) || roles.version(prefix, preprintId, v.version) !== own) continue
      if (v.doi?.toLowerCase() === own) continue
      versionDoiFixes.push({
        versionId: v.id,
        preprintId,
        version: v.version,
        state: v.state,
        shows: v.doi,
        doi: own,
      })
    }
  }
  versionDoiFixes.sort((a, b) => (a.doi < b.doi ? -1 : 1))
  for (const i of items) if (i.input) i.input = xmlSafe(i.input) as Json
  return { items, versionDoiFixes }

  async function planOne(d: DoilyRecord): Promise<PlanItem> {
    const base = { doi: d.doi, depositId: d.depositId, changes: [], flags: [] }
    const hold = (reason: HoldReason, detail?: string): PlanItem => ({
      ...base,
      outcome: 'hold',
      reason,
      ...(detail ? { detail } : {}),
    })
    const m = osfDoi(d.doi)
    if (!m) return { ...base, outcome: 'skip', reason: 'not_osf_era' }
    const preprintId = m[1]!
    const external = o.holds.get(d.doi)
    if (external) return { ...hold(external), preprintId }
    if (catalog.pipelineDois.has(d.doi)) {
      return { ...base, outcome: 'skip', reason: 'psyarxiv_sends_it', preprintId }
    }
    if (!d.registered) return { ...hold('not_registered'), preprintId }
    const role = roleOf(d.url, preprintId)
    if (!role) return { ...hold('unknown_url', d.url), preprintId }
    if (m[2] && (role.kind !== 'version' || role.version !== Number(m[2]))) {
      return { ...hold('url_mismatch', d.url), preprintId }
    }
    const roleName = role.kind === 'base' ? 'base' : (`v${role.version}` as const)
    const p = catalog.preprints.get(preprintId)
    if (!p) return { ...hold('no_page'), preprintId, role: roleName }
    if (p.purged) return { ...hold('withdrawn', 'purged'), preprintId, role: roleName }
    if (p.state !== 'published')
      return { ...hold('withdrawn', p.state), preprintId, role: roleName }
    const versions = catalog.versions.get(preprintId) ?? []
    const v =
      role.kind === 'version'
        ? versions.find((x) => x.version === role.version)
        : versions.filter((x) => x.state === 'published').sort((a, b) => b.version - a.version)[0]
    if (!v) return { ...hold('no_page', roleName), preprintId, role: roleName }
    if (v.state !== 'published') {
      return { ...hold('withdrawn', v.state), preprintId, role: roleName }
    }
    if (d.unmapped.length) {
      return { ...hold('lossy', d.unmapped.join(', ')), preprintId, role: roleName }
    }
    const record = await loadVersionRecord(o.db, v.id, 'live')
    if (!record) return { ...hold('no_page', roleName), preprintId, role: roleName }

    const links = versionLinks(preprintId, role, d.doi)
    const built = isStripped(d.input)
      ? fullRecord(d.doi, d.input, record, role, links)
      : patch(d, record, role, links)
    if (role.kind === 'base' && !roles.versionNumbers(preprintId).length) {
      built.flags.push('base_without_versions')
    }
    return {
      ...base,
      outcome: 'send',
      preprintId,
      role: roleName,
      changes: built.changes,
      flags: built.flags,
      diff: built.diff,
      input: built.input,
    }
  }

  /** The links a DOI's record should carry to the preprint's other registered DOIs. */
  function versionLinks(preprintId: string, role: Role, self: string): Json[] {
    const out: Json[] = []
    const add = (type: string, doi: string | null) => {
      if (doi && doi !== self && registered.has(doi)) {
        out.push({ relationshipType: type, identifierType: 'doi', identifier: doi })
      }
    }
    if (role.kind === 'base') {
      for (const n of roles.versionNumbers(preprintId)) {
        add('hasVersion', roles.version(prefix, preprintId, n))
      }
    } else {
      add('isVersionOf', roles.base(prefix, preprintId))
      add('isVersionOf', roles.version(prefix, preprintId, role.version - 1))
    }
    return out
  }

  function patch(d: DoilyRecord, record: VersionRecord, role: Role, links: Json[]): Built {
    const before = d.input
    const after: Json = structuredClone(before)
    const changes: Change[] = []
    const flags: Flag[] = []
    const diff: Built['diff'] = {}
    const set = (key: string, value: unknown, change: Change) => {
      if (JSON.stringify(before[key]) === JSON.stringify(value)) return
      if (value === undefined) delete after[key]
      else after[key] = value
      diff[key] = { before: before[key], after: value }
      if (!changes.includes(change)) changes.push(change)
    }
    const preprintId = record.preprintId

    set('url', pageUrl(app, preprintId, role), 'url')
    set('version', role.kind === 'version' ? String(role.version) : undefined, 'version')
    // COS's item number, which Crossref's JSON leaves out: sent again so it isn't dropped.
    if (!before.itemNumber) set('itemNumber', osfItemNumber(preprintId, role), 'item_number')

    const title = record.title.trim()
    if (title) set('title', title, 'title')
    const abstract = paragraphs(record.abstract)
    if (abstract) set('abstract', abstract, 'abstract')
    else if (before.abstract) flags.push('abstract_kept')
    if (!hasLicense(before.license) && record.licenseUrl) {
      const startDate = String(before.postedDate ?? record.postedAt ?? '').slice(0, 10)
      set('license', { url: record.licenseUrl, ...(startDate ? { startDate } : {}) }, 'license')
    }

    // Links: Crossref's own, less version links to DOIs that don't exist, plus ours.
    const relations = ((before.relations as Json[] | undefined) ?? []).filter((r) => {
      const id = String(r.identifier ?? '').toLowerCase()
      if (id === d.doi) return false
      if (!VERSION_LINKS.has(String(r.relationshipType))) return !missing.has(id)
      return !id.startsWith(`${prefix}/`) || registered.has(id)
    })
    const unknown = ((before.relations as Json[] | undefined) ?? []).filter(
      (r) =>
        !VERSION_LINKS.has(String(r.relationshipType)) &&
        missing.has(String(r.identifier ?? '').toLowerCase()),
    ).length
    if (unknown) flags.push('journal_missing')
    const dropped =
      ((before.relations as Json[] | undefined) ?? []).length - relations.length - unknown
    const has = (type: string, id: string) =>
      relations.some(
        (r) => r.relationshipType === type && String(r.identifier).toLowerCase() === id,
      )
    let added = 0
    for (const l of links) {
      if (has(String(l.relationshipType), String(l.identifier))) continue
      relations.push(l)
      added++
    }
    const journals = relations
      .filter((r) => r.relationshipType === 'isPreprintOf' && r.identifierType === 'doi')
      .map((r) => String(r.identifier).toLowerCase())
    const journal = journalDoi(record.publicationDoi)
    let journalAdded = false
    if (journal === d.doi) {
      // PsyArXiv's journal field holding the preprint's own DOI: not a journal article.
    } else if (journal && missing.has(journal)) {
      if (!flags.includes('journal_missing')) flags.push('journal_missing')
    } else if (journal && !journals.includes(journal)) {
      if (journals.length) flags.push('journal_conflict')
      else {
        relations.push({
          relationshipType: 'isPreprintOf',
          identifierType: 'doi',
          identifier: journal,
        })
        journalAdded = true
      }
    }
    if (added || dropped || unknown || journalAdded) {
      after.relations = relations
      diff.relations = { before: before.relations, after: relations }
      if (added) changes.push('links_added')
      if (dropped) changes.push('links_dropped')
      if (journalAdded) changes.push('journal')
    }

    const people = ((before.contributors as Json[] | undefined) ?? []).filter(
      (c) => c.kind === 'person',
    )
    if (people.length !== record.authors.length) flags.push('author_count_differs')
    const merged = mergeOrcids((before.contributors as Json[] | undefined) ?? [], record.authors)
    flags.push(...merged.flags)
    if (merged.added.length) {
      after.contributors = merged.contributors
      diff.orcids = { before: null, after: merged.added }
      changes.push('orcid')
    }
    return { input: { ...after, doi: d.doi }, changes, flags, diff }
  }

  function fullRecord(
    doi: string,
    before: Json | null,
    record: VersionRecord,
    role: Role,
    links: Json[],
  ): Built {
    const own = depositInput(
      role.kind === 'base' ? { ...record, kind: 'base', versionDois: [] } : record,
      app,
    ) as unknown as Json
    const id = (r: Json) => String(r.identifier ?? '').toLowerCase()
    const others = ((own.relations as Json[] | undefined) ?? []).filter(
      (r) => !VERSION_LINKS.has(String(r.relationshipType)) && id(r) !== doi,
    )
    const journal = others.filter((r) => !missing.has(id(r)))
    // Version links COS had that still hold, beside ours.
    const kept = ((before?.relations as Json[] | undefined) ?? []).filter(
      (r) =>
        VERSION_LINKS.has(String(r.relationshipType)) &&
        id(r) !== doi &&
        registered.has(id(r)) &&
        !links.some((l) => l.relationshipType === r.relationshipType && id(l) === id(r)),
    )
    const relations = [...links, ...kept, ...journal]
    const input: Json = {
      ...own,
      doi,
      url: pageUrl(app, record.preprintId, role),
      itemNumber: osfItemNumber(record.preprintId, role),
      ...(relations.length ? { relations } : {}),
    }
    if (!relations.length) delete input.relations
    // Crossref's posted date stands, as in a patch.
    if (typeof before?.postedDate === 'string') {
      input.postedDate = before.postedDate
      const license = input.license as Json | undefined
      if (license?.startDate) input.license = { ...license, startDate: before.postedDate }
    }
    return {
      input,
      changes: before ? ['full_record'] : ['new_doi'],
      flags: journal.length < others.length ? ['journal_missing'] : [],
      diff: { record: { before, after: input } },
    }
  }
}

/**
 * Every string with only characters XML allows: U+FFFE stood in for a hyphen in some
 * abstracts ("self\uFFFEesteem"), so it becomes one; the rest are dropped.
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

interface Built {
  input: Json
  changes: Change[]
  flags: Flag[]
  diff: Record<string, { before: unknown; after: unknown }>
}

function pageUrl(app: string, preprintId: string, role: Role): string {
  const page = `${app}/preprint/${encodeURIComponent(preprintId)}`
  return role.kind === 'version' ? `${page}/v${role.version}` : page
}

/** The item number COS deposited: `osf.io/` and the end of the OSF address the DOI had. */
function osfItemNumber(preprintId: string, role: Role): string {
  return `osf.io/${preprintId}${role.kind === 'version' ? `_v${role.version}` : ''}`
}

function hasLicense(l: unknown): boolean {
  return Array.isArray(l) ? l.length > 0 : !!l
}

/** A journal article's DOI as PsyArXiv stores it, bare and lowercased; null when not a DOI. */
export function journalDoi(raw: string | null): string | null {
  const v = (raw ?? '')
    .trim()
    .replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:)/i, '')
    .toLowerCase()
  return DOI.test(v) ? v : null
}

/** Degrees and suffixes OSF profiles put in family names. */
const NOT_A_NAME = new Set([
  'phd',
  'md',
  'msc',
  'ms',
  'ma',
  'mphil',
  'bsc',
  'ba',
  'jr',
  'sr',
  'ii',
  'iii',
])

/** Family-name particles: matched only as the whole family name, never as a shared word. */
export const PARTICLES = new Set([
  'de',
  'da',
  'di',
  'do',
  'du',
  'del',
  'della',
  'der',
  'den',
  'des',
  'dos',
  'das',
  'van',
  'von',
  'la',
  'le',
  'ten',
  'ter',
  'y',
  'e',
  'al',
  'el',
  'bin',
  'ibn',
])

/** A name's words, lowercased without accents or punctuation, degrees left out. */
export function nameWords(s: unknown): string[] {
  return String(s ?? '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w && !NOT_A_NAME.has(w))
}

/**
 * PsyArXiv's verified ORCIDs, added to the author they belong to in Crossref's list: the one
 * whose family name shares a word with it (and given initial, when several do), or the one in
 * the same place when both lists are as long and the family name still shares a word. Crossref's ORCID is kept when
 * the two differ (`orcid_conflict`); one that matches nobody is left out (`orcid_unmatched`).
 */
export function mergeOrcids(
  contributors: Json[],
  authors: VersionRecord['authors'],
): { contributors: Json[]; added: { name: string; orcid: string }[]; flags: Flag[] } {
  const out = structuredClone(contributors)
  const people = out.filter((c) => c.kind === 'person' && (c.role ?? 'author') === 'author')
  const added: { name: string; orcid: string }[] = []
  const flags = new Set<Flag>()
  const held = () =>
    new Set(people.map((c) => bareOrcid((c.orcid as string | undefined) ?? null)).filter(Boolean))
  authors.forEach((a, i) => {
    const orcid = a.orcidVerified ? bareOrcid(a.orcid) : null
    if (!orcid || held().has(orcid)) return
    const { givenName, familyName } = nameParts(a)
    // Any word in common, so "Meier" matches "Meier-Ernst" and "Hopper PhD" matches "Hopper";
    // a particle ("de", "van") only when it is the whole family name.
    const words = nameWords(familyName).filter((w) => w.length > 1)
    if (!words.length) return
    const core = new Set(words.filter((w) => !PARTICLES.has(w)))
    const sameFamily = (c: Json) => {
      const theirs = nameWords(c.familyName)
      return core.size ? theirs.some((w) => core.has(w)) : theirs.join(' ') === words.join(' ')
    }
    // The given initial has to agree too, so one Vowels doesn't take another's ORCID.
    const initial = nameWords(givenName)[0]?.[0]
    const sameInitial = (c: Json) => {
      const theirs = nameWords(c.givenName)[0]?.[0]
      return !initial || !theirs || theirs === initial
    }
    const fits = (c: Json) => sameFamily(c) && sameInitial(c)
    const match = people.filter(fits)
    let target = match.length === 1 ? match[0] : undefined
    if (!target && people.length === authors.length && fits(people[i]!)) target = people[i]
    if (!target) {
      flags.add('orcid_unmatched')
      return
    }
    if (target.orcid) {
      flags.add('orcid_conflict')
      return
    }
    target.orcid = `https://orcid.org/${orcid}`
    target.orcidAuthenticated = true
    added.push({ name: a.name, orcid })
  })
  return { contributors: out, added, flags: [...flags] }
}
