/**
 * What a submission needs before it can go to the moderators. The Worker refuses a submit
 * that misses any of these; the editor's review step shows the same list, each item linking
 * to the step that fixes it. One function, so the two can't drift.
 */
import type { SupplementLink } from './supplements'

export const EDITOR_STEPS = [
  { key: 'file', label: 'File' },
  { key: 'details', label: 'Details' },
  { key: 'authors', label: 'Authors' },
  { key: 'subjects', label: 'Subjects' },
  { key: 'statements', label: 'Statements' },
  { key: 'review', label: 'Review' },
  { key: 'declarations', label: 'Declarations' },
] as const
export type EditorStep = (typeof EDITOR_STEPS)[number]['key']

export const MAX_SUBJECTS = 15

/**
 * Why a save of a submission's subjects is refused, or null. A new version of a preprint
 * imported from OSF starts with OSF's subjects, which include every parent of the one chosen
 * (eight is common), so a list over the limit may always shrink: the editor saves each change,
 * and refusing 7 of 8 left no way down to 5. Submitting still needs at most MAX_SUBJECTS
 * (`checklist`). Only subjects being added must still be offered; one already on the list stays
 * until it is removed.
 */
export function subjectSaveProblem(
  current: readonly string[],
  next: readonly string[],
  offered: ReadonlySet<string>,
): string | null {
  if (next.length > MAX_SUBJECTS && next.length >= current.length) {
    return `Choose at most ${MAX_SUBJECTS} subjects`
  }
  const had = new Set(current)
  if (next.some((id) => !had.has(id) && !offered.has(id))) {
    return 'One of those subjects is not offered any more.'
  }
  return null
}
export const MAX_ABSTRACT = 5000
/** SIPS asked for at least 200 characters; ideally 100 to 250 words. */
export const MIN_ABSTRACT = 200

/**
 * Licenses only get more permissive across versions: CC BY may become CC0, never the reverse.
 * The id is OSF's, kept in the licenses table.
 */
export const CC0_LICENSE_ID = '563c1cf88c5e4a3877f9e96c'
export function licenseAllowedAfter(previous: string | null | undefined, next: string): boolean {
  return previous !== CC0_LICENSE_ID || next === CC0_LICENSE_ID
}

export interface SubmissionDraft {
  title: string
  abstract: string
  fileHash: string | null
  licenseId: string | null
  hasCoi: boolean | null
  coiStatement: string | null
  dataStatus: string | null
  dataLinks: string[]
  preregStatus: string | null
  preregLinks: string[]
  materialsStatus: string | null
  materialsLinks: string[]
  authorCount: number
  /**
   * Authors with no email address. Every author's is required.
   */
  authorsWithoutEmail: number
  subjectCount: number
  /**
   * Whether the submitter's account has a verified ORCID iD, one they signed in to ORCID with.
   * A typed one doesn't count.
   */
  submitterHasOrcid: boolean
  /** For a new version, the preprint's current license. */
  previousLicenseId?: string | null | undefined
}

export interface Requirement {
  key: string
  label: string
  step: EditorStep
}

export function missingRequirements(s: SubmissionDraft): Requirement[] {
  const out: Requirement[] = []
  if (!s.submitterHasOrcid) {
    out.push({ key: 'orcid', label: 'Connect your ORCID iD to your account', step: 'authors' })
  }
  if (!s.fileHash) out.push({ key: 'file', label: 'Upload the manuscript file', step: 'file' })
  if (!s.title.trim()) out.push({ key: 'title', label: 'Add a title', step: 'details' })
  if (!s.abstract.trim()) out.push({ key: 'abstract', label: 'Add an abstract', step: 'details' })
  else if (s.abstract.trim().length < MIN_ABSTRACT) {
    out.push({
      key: 'abstract_short',
      label: `Lengthen the abstract to at least ${MIN_ABSTRACT} characters`,
      step: 'details',
    })
  }
  if (s.abstract.length > MAX_ABSTRACT) {
    out.push({
      key: 'abstract_length',
      label: `Shorten the abstract to ${MAX_ABSTRACT} characters`,
      step: 'details',
    })
  }
  if (s.authorCount < 1)
    out.push({ key: 'authors', label: 'List at least one author', step: 'authors' })
  if (s.authorCount > 0 && s.authorsWithoutEmail > 0) {
    out.push({
      key: 'author_emails',
      label:
        s.authorsWithoutEmail === 1
          ? 'Add the missing author email address'
          : `Add the ${s.authorsWithoutEmail} missing author email addresses`,
      step: 'authors',
    })
  }
  if (s.subjectCount < 1) {
    out.push({ key: 'subjects', label: 'Choose at least one subject', step: 'subjects' })
  }
  if (s.subjectCount > MAX_SUBJECTS) {
    out.push({
      key: 'subjects_max',
      label: `Choose at most ${MAX_SUBJECTS} subjects`,
      step: 'subjects',
    })
  }
  if (s.hasCoi == null) {
    out.push({ key: 'coi', label: 'Answer the conflict-of-interest question', step: 'statements' })
  } else if (s.hasCoi && !s.coiStatement?.trim()) {
    out.push({
      key: 'coi_statement',
      label: 'Describe the conflict of interest',
      step: 'statements',
    })
  }
  if (!s.dataStatus) {
    out.push({ key: 'data', label: 'State whether data are available', step: 'statements' })
  } else if (s.dataStatus === 'available' && !s.dataLinks.length) {
    out.push({ key: 'data_links', label: 'Link to the data', step: 'statements' })
  }
  if (!s.preregStatus) {
    out.push({
      key: 'prereg',
      label: 'State whether the study was preregistered',
      step: 'statements',
    })
  } else if (s.preregStatus === 'available' && !s.preregLinks.length) {
    out.push({ key: 'prereg_links', label: 'Link to the preregistration', step: 'statements' })
  }
  if (!s.materialsStatus) {
    out.push({
      key: 'materials',
      label: 'State whether materials or code are available',
      step: 'statements',
    })
  } else if (s.materialsStatus === 'available' && !s.materialsLinks.length) {
    out.push({ key: 'materials_links', label: 'Link to the materials', step: 'statements' })
  }
  if (!s.licenseId) out.push({ key: 'license', label: 'Choose a license', step: 'statements' })
  else if (!licenseAllowedAfter(s.previousLicenseId, s.licenseId)) {
    out.push({
      key: 'license_narrower',
      label: 'Keep the CC0 license of the earlier versions',
      step: 'statements',
    })
  }
  return out
}

// --- Shapes the author API returns (src/worker/routes/submissions.ts) -------------------

export interface SubmissionAuthor {
  /** Written from the two parts when saved; the only name on rows saved before them. */
  name: string
  givenName?: string | null
  familyName?: string | null
  /** The full name the parts were split from, when the author has not given them yet. */
  splitFrom?: string | null
  /** Null for a co-author with an account, whose address only they and staff see. */
  email: string | null
  /** The co-author's own address is kept, though `email` is null here. */
  emailOnFile?: boolean
  orcid: string | null
  affiliation: string | null
  /** The affiliation's ROR id, when picked from ROR or matched. */
  affiliationRor?: string | null
  /** The corresponding author, who handles correspondence; the first author by default. */
  corresponding?: boolean
  /**
   * What a co-author may do with the submission and the preprint: `edit`,
   * what the submitter may; `view`, see it with no actions. Ignored on the submitter's row.
   */
  access?: 'edit' | 'view'
  userId?: string | null
  personId?: string | null
}

/**
 * Which author is the corresponding one: the one marked, else the first (rows saved before the
 * form asked, and new lists).
 */
export function correspondingIndex(
  authors: { corresponding?: boolean | null | undefined }[],
): number {
  const i = authors.findIndex((a) => a.corresponding)
  return i === -1 ? 0 : i
}

/** A person to add as an author: from an ORCID record or from the catalog. Never an email. */
export interface AuthorSuggestion {
  name: string | null
  /** Stored or published parts; null where only the full name is known. */
  givenName?: string | null
  familyName?: string | null
  orcid: string | null
  affiliation: string | null
}

/** A person from ORCID's public search. Never authenticated: nobody signed in to confirm it. */
export interface OrcidPerson {
  orcid: string
  givenName: string | null
  /** Null when the record keeps its name private. */
  familyName: string | null
  /** Institutions the record names, current or past, for telling namesakes apart. */
  institutions: string[]
}

export interface SubmissionFile {
  hash: string
  name: string
  size: number
  mime: string
  url: string
}

export interface PublicDecision {
  kind: string
  toState: string | null
  message: string | null
  at: string
}

export interface SubmissionDetail {
  id: string
  state: import('~/db/schema').SubmissionState
  /** The viewer's part in it: its submitter, or a co-author who may edit or only view. */
  myRole?: 'submitter' | 'edit' | 'view'
  submitterId?: string
  version: number | null
  preprintId: string | null
  /** For a new version: the preprint it versions. */
  preprint: { id: string; title: string; currentVersion: number; licenseId: string | null } | null
  title: string
  abstract: string
  licenseId: string | null
  hasCoi: boolean | null
  coiStatement: string | null
  dataStatus: string | null
  dataLinks: string[]
  preregStatus: string | null
  preregLinks: string[]
  materialsStatus: string | null
  materialsLinks: string[]
  /** Typed links to supplementary material. */
  supplementLinks: SupplementLink[]
  tags: string[]
  language: string
  publicationDoi: string | null
  changeNote: string | null
  file: SubmissionFile | null
  authors: SubmissionAuthor[]
  subjects: { id: string; name: string }[]
  missing: Requirement[]
  /** The most recent moderator decision with a message, e.g. what to revise. */
  lastDecision: PublicDecision | null
  submittedAt: string | null
  /** When the declarations were last confirmed, at the latest submit. */
  declaredAt?: string | null
  decidedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface TimelineEntry {
  kind: string
  at: string
  /** `you` for the author's own actions; `a moderator` otherwise. */
  actor: 'you' | 'a moderator' | null
  toState: string | null
  message: string | null
  /** A decision a moderator replaced later with another. */
  replaced?: boolean
}

export interface MySubmissionRow {
  id: string
  state: import('~/db/schema').SubmissionState
  title: string
  version: number | null
  preprintId: string | null
  createdAt: string
  updatedAt: string
  submittedAt: string | null
  decidedAt: string | null
  lastMessage: PublicDecision | null
  /** `osf`: from OSF's history, through the OSF account linked here. Read-only. */
  source?: 'native' | 'osf'
  /** The viewer's part in it: its submitter, or a co-author who may edit or only view. */
  role?: 'submitter' | 'edit' | 'view'
}

/** The last OSF claim on this account (src/worker/osf-claim.ts), for My preprints' notice. */
export interface OsfClaimNotice {
  id: string
  preprints: number
  at: string
}

export interface MyPreprintRow {
  id: string
  title: string
  state: 'published' | 'withdrawn'
  /** `osf`: posted on OSF and copied here, labeled From OSF. */
  source: 'native' | 'osf'
  currentVersion: number
  firstPostedAt: string | null
  versionPostedAt: string | null
  doi: string | null
  /** The journal article it became, which the submitter can add or change at any time. */
  publicationDoi: string | null
  /** Its keywords, which those who may update it change without a new version. */
  tags: string[]
  /** An open submission for a new version, if any, and whether this user may edit it. */
  openSubmissionId: string | null
  openSubmissionMine?: boolean
  /** Who started it. */
  openSubmissionBy?: string | null
  /** The latest withdrawal request; `mine` when this user made it (only they see its thread). */
  withdrawal: { id: string; state: string; createdAt: string; mine?: boolean } | null
  /**
   * How this user is on it: its submitter, their OSF permission, or their access as
   * a co-author of its latest version (`write` may edit, `read` only view). `read` has no actions.
   */
  role?: 'submitter' | 'admin' | 'write' | 'read'
  /** Whether this user can change anyone's access to it (Manage co-author access). */
  managesAccess: boolean
}

/**
 * The signed-in viewer as an author of one posted preprint, for the bar on its public page:
 * their role (null when they are not one), and what stands in the way of a new version or a
 * withdrawal request.
 */
export interface PreprintAuthorView {
  role: NonNullable<MyPreprintRow['role']> | null
  state?: MyPreprintRow['state']
  openSubmissionId?: string | null
  openSubmissionMine?: boolean
  withdrawal?: MyPreprintRow['withdrawal']
}

/** One author of a posted preprint's latest version and their access, for the people panel. */
export interface PreprintPerson {
  id: string
  name: string
  /** As in `SubmissionAuthor`: null with `emailOnFile` for someone else's account. */
  email: string | null
  emailOnFile?: boolean
  access: 'edit' | 'view'
  submitter: boolean
  /** An admin of an OSF-era preprint: full access, not changed here. */
  admin?: boolean
  signedIn: boolean
}

/**
 * Who has access to a posted preprint, for Manage co-author access. `native`: the authors of
 * its latest version made here, by the access the submitter gave them or the better one they had
 * on OSF, then the other OSF contributors (their catalog person as `id`). `osf`: a preprint with no
 * version made here, by its contributors' OSF permissions, which only its admins change.
 */
export interface PreprintPeopleList {
  source: 'native' | 'osf'
  canChange: boolean
  people: PreprintPerson[]
}

export interface WithdrawalThread {
  id: string
  state: 'pending' | 'approved' | 'declined'
  reason: string
  createdAt: string
  decidedAt: string | null
  preprint: { id: string; title: string; state: string }
  thread: TimelineEntry[]
}

/** Languages offered for submissions and for moderators' "languages I read". ISO 639-1. */
export const LANGUAGES: { code: string; name: string }[] = [
  { code: 'en', name: 'English' },
  { code: 'es', name: 'Spanish' },
  { code: 'pt', name: 'Portuguese' },
  { code: 'fr', name: 'French' },
  { code: 'de', name: 'German' },
  { code: 'it', name: 'Italian' },
  { code: 'nl', name: 'Dutch' },
  { code: 'pl', name: 'Polish' },
  { code: 'tr', name: 'Turkish' },
  { code: 'ru', name: 'Russian' },
  { code: 'uk', name: 'Ukrainian' },
  { code: 'zh', name: 'Chinese' },
  { code: 'ja', name: 'Japanese' },
  { code: 'ko', name: 'Korean' },
  { code: 'id', name: 'Indonesian' },
  { code: 'ar', name: 'Arabic' },
  { code: 'fa', name: 'Persian' },
  { code: 'he', name: 'Hebrew' },
  { code: 'hi', name: 'Hindi' },
  { code: 'sv', name: 'Swedish' },
  { code: 'no', name: 'Norwegian' },
  { code: 'da', name: 'Danish' },
  { code: 'fi', name: 'Finnish' },
  { code: 'cs', name: 'Czech' },
  { code: 'hu', name: 'Hungarian' },
  { code: 'el', name: 'Greek' },
]
export const LANGUAGE_CODES = LANGUAGES.map((l) => l.code)
export const languageName = (code: string) =>
  LANGUAGES.find((l) => l.code === code)?.name ?? code.toUpperCase()
