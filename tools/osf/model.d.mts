/**
 * Types for the parts of model.mjs that TypeScript reads (tests, and once the Worker's rolling
 * sync, removed 2026-12-16). The records are OSF's JSON:API resources, loosely typed: the functions read what they need.
 */

/** An OSF JSON:API resource. */
export interface OsfResource {
  id: string
  type?: string
  attributes: Record<string, any>
  relationships?: Record<string, any>
  embeds?: Record<string, any>
  links?: Record<string, any>
}

export interface OsfPerson {
  id: string
  name: string
  givenName: string | null
  familyName: string | null
  orcid: string | null
  orcidVerified: boolean
  createdAt: string | null
  affiliation: string | null
  profile: Record<string, unknown> | null
  unregistered: boolean
}

export interface OsfAuthor {
  personId: string
  name: string
  bibliographic: boolean
}

export interface OsfWork {
  id: string
  versions: OsfResource[]
  current: OsfResource
}

export interface VersionMetadata {
  abstract: string | null
  licenseId: string | null
  hasCoi: boolean | null
  coiStatement: string | null
  dataStatus: string | null
  dataLinks: unknown[]
  preregStatus: string | null
  preregLinks: unknown[]
  tags: string[]
}

export interface VersionAuthor {
  versionId: string
  position: number
  name: string
  givenName: string | null
  familyName: string | null
  orcid: string | null
  affiliation: string | null
  personId: string
}

export function ts(v: unknown): string | null
export function base(versionId: string): string
export function assertion(v: unknown): string | null
export function clean<T>(s: T): T
export function unescapeHtml(s: string): string
export function unescapeOsf<T>(v: T): T
export function isPublic(v: OsfResource): boolean

export function peopleRegistry(): {
  people: Map<string, OsfPerson>
  personName: Map<string, string>
  contributor: (c: OsfResource) => OsfAuthor
  authorsOf: (v: OsfResource, extra?: Map<string, OsfResource[]>) => OsfAuthor[]
}

export function groupWorks(versions: Iterable<OsfResource>): {
  works: Map<string, OsfResource[]>
  catalog: OsfWork[]
  history: { v: OsfResource; workIsPublic: boolean }[]
}

export function versionRecord(
  v: OsfResource,
  o: { authors: OsfAuthor[]; subjects: string[]; people: Map<string, OsfPerson> },
): {
  metadata: VersionMetadata
  authors: VersionAuthor[]
  subjects: { versionId: string; subjectId: string }[]
}

export function permissionRows(
  catalog: OsfWork[],
  extraContributors?: Map<string, OsfResource[]>,
): { preprintId: string; personId: string; permission: string }[]
