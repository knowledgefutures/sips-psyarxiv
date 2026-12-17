/**
 * D1 schema — the working store for the catalog, submissions and moderation.
 *
 * Two halves:
 *
 *  - **The catalog** (`preprints`, `preprint_versions`, `people`, `subjects`, `licenses`): what
 *    the public site and the API read. Seeded from the OSF scrape (tools/import/), and added to
 *    by accepted submissions. A preprint is the work; each accepted version is a
 *    `preprint_versions` row with its own DOI.
 *  - **The workflow** (`submissions`, `events`, `withdrawal_requests`, `message_templates`):
 *    what authors and moderators write. A submission becomes a preprint version on accept.
 *
 * Full-text search is the FTS5 table `preprints_fts`, keyed by `preprints.seq`. It is a virtual
 * table, so Drizzle can't declare it: it lives in a custom migration and is written through
 * `src/worker/catalog/fts.ts`.
 *
 * Conventions: text ids, `YYYY-MM-DD HH:MM:SS` UTC timestamps, enum-like text columns typed
 * with a union, JSON arrays in text columns (`mode: 'json'`).
 */
import { sql } from 'drizzle-orm'
import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'

import type { FeedbackLabelColor } from '../shared/feedback'
import type { SupplementLink } from '../shared/supplements'

const uuid = () =>
  text('id')
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID())

const timestamps = {
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
  updatedAt: text('updated_at')
    .notNull()
    .default(sql`(datetime('now'))`),
}

// =====================================================================
// Accounts
// =====================================================================

/**
 * A ladder: each role can do everything the ones below it can. See src/shared/roles.ts.
 * `author` is anyone signed in — reading needs no account, and every account may submit.
 */
// Kept in src/shared/role-names.ts, which imports nothing, so the SPA can use them without
// bundling this file and Drizzle.
import { ROLES, type Role } from '../shared/role-names'

export { ROLES, type Role }

export const USER_STATUSES = ['active', 'blocked'] as const
export type UserStatus = (typeof USER_STATUSES)[number]

/**
 * Accounts. `id` is the OIDC `sub` for anyone who has signed in; a row an admin adds by email
 * before that gets a uuid and is adopted on first sign-in (middleware.ts, `loadUser`).
 *
 * `createdAt` is when the account first reached this site — the "how old is this profile"
 * signal moderators use.
 */
export const users = sqliteTable('users', {
  id: uuid(),
  email: text('email').notNull().unique(),
  name: text('name').notNull(),
  /**
   * The parts of the name KF Auth stored (from an ORCID or OSF sign-up, or the KF profile), kept
   * in step at each sign-in like `name`; null when KF Auth has none.
   */
  givenName: text('given_name'),
  familyName: text('family_name'),
  role: text('role').notNull().$type<Role>().default('author'),
  status: text('status').notNull().$type<UserStatus>().default('active'),
  /** ORCID iD, `0000-0000-0000-000X`. Required before submitting. */
  orcid: text('orcid'),
  /**
   * The ORCID came from the person's ORCID login on KF (the identities claim), not from the
   * profile form. Only a verified one claims OSF records (src/worker/osf-claim.ts), and the
   * profile can't change it.
   */
  orcidVerified: integer('orcid_verified', { mode: 'boolean' }).notNull().default(false),
  /**
   * The OSF GUID of the OSF account linked on KF (the identities claim): imported records
   * by `osf:<guid>` belong to this account. One account per GUID.
   */
  osfGuid: text('osf_guid').unique(),
  affiliation: text('affiliation'),
  /** Languages this moderator reads, ISO 639-1, for routing non-English submissions. */
  languages: text('languages', { mode: 'json' }).$type<string[]>().notNull().default([]),
  /** Sees the feedback button. Admins add testers by email, like other people. */
  betaTester: integer('beta_tester', { mode: 'boolean' }).notNull().default(false),
  lastSeenAt: text('last_seen_at'),
  /**
   * The KF Auth `sub` signed in to this row when it isn't the row's own id: a row an admin added
   * by email, taken over at its first sign-in. Unique.
   */
  kfSub: text('kf_sub').unique('users_kf_sub_idx'),
  ...timestamps,
})

// =====================================================================
// Vocabularies
// =====================================================================

export const licenses = sqliteTable('licenses', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  shortName: text('short_name'),
  url: text('url'),
  /** Offered on the submission form. "No license" stays in the catalog but is not offered. */
  selectable: integer('selectable', { mode: 'boolean' }).notNull().default(true),
})

/** The hierarchical subject taxonomy, editable by admins. Ids are OSF's for imported terms. */
export const subjects = sqliteTable(
  'subjects',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    parentId: text('parent_id'),
    depth: integer('depth').notNull().default(0),
    position: integer('position').notNull().default(0),
    /** Retired terms stay on old preprints but are not offered for new ones. */
    active: integer('active', { mode: 'boolean' }).notNull().default(true),
  },
  (t) => [index('subjects_parent_idx').on(t.parentId)],
)

// =====================================================================
// Catalog
// =====================================================================

/**
 * A contributor as the catalog knows them. Imported OSF contributors are `osf:<guid>`; authors
 * of new submissions get a uuid, linked to their account when they have one.
 */
export const people = sqliteTable(
  'people',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    /** From the person's last accepted submission, or OSF's names for its users; often null. */
    givenName: text('given_name'),
    familyName: text('family_name'),
    orcid: text('orcid'),
    userId: text('user_id'),
    /** When the OSF account was created, from the scrape. Null until then. */
    osfCreatedAt: text('osf_created_at'),
    /** OSF marks an ORCID verified when the user signed in with it (tools/osf). */
    orcidVerified: integer('orcid_verified', { mode: 'boolean' }).notNull().default(false),
    /** Current institution, from the OSF profile's employment history. */
    affiliation: text('affiliation'),
    /** The OSF profile as imported: employment, education, social links. */
    profile: text('profile', { mode: 'json' }).$type<Record<string, unknown>>(),
  },
  (t) => [index('people_orcid_idx').on(t.orcid), index('people_user_idx').on(t.userId)],
)

/**
 * `withdrawn`: the authors or an admin took it back; the page stays with a banner and the public
 * statement, and its title reads "Withdrawn: …" in the metadata. Whether its files stay is part
 * of the withdrawal (`preprints.removed_at`), not another state: removals are withdrawals whose
 * files were removed (after openRxiv's model; was a separate
 * `removed` state until migration 0047).
 */
export const PREPRINT_STATES = ['published', 'withdrawn'] as const
export type PreprintState = (typeof PREPRINT_STATES)[number]

/**
 * Why a withdrawn preprint's files were removed, for staff only: a risk to a person, a risk to the
 * public, copyright or legal, other; `osf` for a withdrawal made on OSF, which took the files down.
 */
export const REMOVAL_CATEGORIES = ['person', 'public', 'legal', 'other', 'osf'] as const
export type RemovalCategory = (typeof REMOVAL_CATEGORIES)[number]

export const ASSERTION_STATES = ['available', 'no', 'not_applicable'] as const
export type AssertionState = (typeof ASSERTION_STATES)[number]

/**
 * A preprint: the work, carrying its current version's metadata, a copy for search, facets and
 * lists. Each version's own is on its `preprint_versions` row, `version_authors` and
 * `version_subjects`.
 *
 * Dates: `firstPostedAt` is when version 1 went public and never moves, so a 2024
 * paper versioned in 2026 still counts as 2024; `versionPostedAt` is the current version's.
 * Year facets use the first.
 */
export const preprints = sqliteTable(
  'preprints',
  {
    /** OSF guid for imported preprints (`28j7s`); new ones get the same 5-character shape. */
    id: text('id').primaryKey(),
    /** Integer key for the FTS5 table. Assigned on insert, never reused. */
    seq: integer('seq').notNull().unique(),
    title: text('title').notNull(),
    abstract: text('abstract'),
    state: text('state').notNull().$type<PreprintState>().default('published'),
    currentVersion: integer('current_version').notNull().default(1),
    firstPostedAt: text('first_posted_at'),
    versionPostedAt: text('version_posted_at'),
    modifiedAt: text('modified_at'),
    withdrawnAt: text('withdrawn_at'),
    /** Shown on the tombstone. The specific explanation goes to the authors only. */
    withdrawalReason: text('withdrawal_reason'),
    /**
     * A withdrawal whose files were removed: when, why (staff only), and when an admin purged the
     * content. Null while the files are kept. `removalReason` is the old removal's public reason,
     * no longer used: the public statement is `withdrawalReason` (migration 0047).
     */
    removedAt: text('removed_at'),
    removalCategory: text('removal_category').$type<RemovalCategory>(),
    removalReason: text('removal_reason'),
    purgedAt: text('purged_at'),
    licenseId: text('license_id'),
    /** DOI of the journal article this became, when known. */
    publicationDoi: text('publication_doi'),
    /**
     * The base DOI, for every version (dois/scheme.ts): set once Doily registers it in `live`
     * mode, as `preprint_versions.doi` is for a version. Null for most imported preprints.
     */
    baseDoi: text('base_doi'),
    hasCoi: integer('has_coi', { mode: 'boolean' }),
    coiStatement: text('coi_statement'),
    dataStatus: text('data_status').$type<AssertionState>(),
    dataLinks: text('data_links', { mode: 'json' }).$type<string[]>().notNull().default([]),
    preregStatus: text('prereg_status').$type<AssertionState>(),
    preregLinks: text('prereg_links', { mode: 'json' }).$type<string[]>().notNull().default([]),
    materialsStatus: text('materials_status').$type<AssertionState>(),
    materialsLinks: text('materials_links', { mode: 'json' })
      .$type<string[]>()
      .notNull()
      .default([]),
    tags: text('tags', { mode: 'json' }).$type<string[]>().notNull().default([]),
    /** ISO 639-1. */
    language: text('language').notNull().default('en'),
    authorCount: integer('author_count').notNull().default(0),
    /** First author's name, for sorting and compact listings. */
    firstAuthor: text('first_author'),
    /** `osf` — imported; `native` — submitted here. */
    source: text('source').notNull().$type<'osf' | 'native'>().default('native'),
    osfUrl: text('osf_url'),
    /** For imported preprints: the OSF download link until the files are migrated. */
    osfDownloadUrl: text('osf_download_url'),
    /** Submitter's account, for native preprints. */
    submitterId: text('submitter_id'),
    /** The OSF user who submitted it (`osf:<guid>`, a `people` id), for imported preprints. */
    osfSubmitterId: text('osf_submitter_id'),
    /** The OSF project linked as supplements, and whether it is `public`, `private` or `deleted`. */
    osfNodeId: text('osf_node_id'),
    osfNodeStatus: text('osf_node_status'),
    ...timestamps,
  },
  (t) => [
    index('preprints_osf_submitter_idx').on(t.osfSubmitterId),
    index('preprints_first_posted_idx').on(t.firstPostedAt),
    index('preprints_state_idx').on(t.state),
    index('preprints_license_idx').on(t.licenseId),
    index('preprints_submitter_idx').on(t.submitterId),
    // The default sort (newest): walked in order instead of sorting every published row.
    index('preprints_state_posted_idx').on(t.state, t.versionPostedAt, t.seq),
    // Staff → Preprints: every state, newest version first (migration 0027).
    index('preprints_posted_idx').on(t.versionPostedAt, t.seq),
    // What a search reads past the full-text match, without the large rows (migration 0052).
    index('preprints_search_cover_idx').on(
      t.seq,
      t.state,
      t.versionPostedAt,
      t.firstPostedAt,
      t.licenseId,
      t.dataStatus,
      t.preregStatus,
      t.id,
    ),
  ],
)

/**
 * One row per public version. Each has its own DOI; numbering is contiguous.
 *
 * A version's metadata is its own and never changes once public: a change is a new version.
 * Keywords are the exception: they sit around the paper, so they change in place on the
 * current version (PUT /api/submissions/preprints/:id/keywords).
 * Accept copies it here from the submission (moderation/publish.ts), and the OSF import writes
 * it from the scrape: title, abstract, license, statements, keywords and language on this row,
 * the authors as printed in `version_authors`, the subjects in `version_subjects`. Only a
 * purge blanks it. The `preprints` row carries a copy of the latest version's.
 */
export const preprintVersions = sqliteTable(
  'preprint_versions',
  {
    id: uuid(),
    preprintId: text('preprint_id').notNull(),
    version: integer('version').notNull(),
    title: text('title').notNull(),
    /** Null on an OSF version imported before versions kept their own: the preprint's, if current. */
    abstract: text('abstract'),
    licenseId: text('license_id'),
    hasCoi: integer('has_coi', { mode: 'boolean' }),
    coiStatement: text('coi_statement'),
    dataStatus: text('data_status').$type<AssertionState>(),
    dataLinks: text('data_links', { mode: 'json' }).$type<string[]>().notNull().default([]),
    preregStatus: text('prereg_status').$type<AssertionState>(),
    preregLinks: text('prereg_links', { mode: 'json' }).$type<string[]>().notNull().default([]),
    materialsStatus: text('materials_status').$type<AssertionState>(),
    materialsLinks: text('materials_links', { mode: 'json' })
      .$type<string[]>()
      .notNull()
      .default([]),
    /** Typed links to supplementary material, each with a label. */
    supplementLinks: text('supplement_links', { mode: 'json' })
      .$type<SupplementLink[]>()
      .notNull()
      .default([]),
    tags: text('tags', { mode: 'json' }).$type<string[]>().notNull().default([]),
    /** ISO 639-1. */
    language: text('language').notNull().default('en'),
    /**
     * The registered DOI, the one pages show: OSF's `10.31234/osf.io/<id>_v<n>` for imported
     * versions; Doily's for new ones, once registered (`version_dois`).
     */
    doi: text('doi'),
    postedAt: text('posted_at'),
    state: text('state').notNull().$type<PreprintState>().default('published'),
    withdrawnAt: text('withdrawn_at'),
    /** The manuscript, for native versions: `files.hash`. */
    fileHash: text('file_hash'),
    fileName: text('file_name'),
    /** The submission it was accepted from; null for a version imported from OSF. */
    submissionId: text('submission_id'),
    /** For imported versions: OSF's version id (`abc12_v2`), its file, and the download link. */
    osfId: text('osf_id'),
    osfFileId: text('osf_file_id'),
    osfDownloadUrl: text('osf_download_url'),
    /** Revisions of the file on OSF (legacy versions kept them here); null until scraped. */
    fileRevisions: integer('file_revisions'),
    /**
     * Those revisions, oldest first, as JSON `[{ n, at, size, url, mfr? }]`: shown as
     * sub-versions (1.1, 1.2…). See `src/shared/osf-files.ts`.
     */
    fileHistory: text('file_history'),
    /** The public reason shown on this version's tombstone. */
    withdrawalReason: text('withdrawal_reason'),
    ...timestamps,
  },
  (t) => [
    index('preprint_versions_preprint_idx').on(t.preprintId, t.version),
    // `/files/<hash>`: is this file part of a published version?
    index('preprint_versions_file_idx').on(t.fileHash),
  ],
)

export const DOI_STATUSES = ['pending', 'registered', 'failed'] as const
export type DoiStatus = (typeof DOI_STATUSES)[number]
/** Doily's modes: `test` deposits to Crossref's test system, `simulated` reaches nothing. */
export const DOI_MODES = ['simulated', 'test', 'live'] as const
export type DoiMode = (typeof DOI_MODES)[number]
export type DepositStatus = 'draft' | 'queued' | 'registered' | 'failed'

export type DoiKind = 'version' | 'base'

/**
 * A DOI deposited through Doily, KF's DOI service (src/worker/dois/): one row per version accepted
 * here, and one per preprint for its base DOI (`kind` `base`, `version_id` `base:<preprint id>`,
 * version 0). PsyArXiv names the DOI (dois/scheme.ts); a version's goes into
 * `preprint_versions.doi` (a base's into `preprints.base_doi`), and so onto the public page, the
 * API, the exports and the citation tags, only once Crossref has registered it in `live` mode. A test or simulated DOI
 * stays here. Imported versions keep OSF's DOIs and have no row, until their preprint gets a base
 * and a version lacks its `_v<n>` DOI.
 *
 * `status` is the DOI's own: once registered it stays so, whatever later updates do. `stale`
 * says the metadata changed since it was last sent; the sweep sends it.
 */
export const versionDois = sqliteTable(
  'version_dois',
  {
    versionId: text('version_id').primaryKey(),
    preprintId: text('preprint_id').notNull(),
    /** 0 for a base. */
    version: integer('version').notNull(),
    kind: text('kind').notNull().$type<DoiKind>().default('version'),
    /** Null until Doily has taken its first create. */
    doi: text('doi'),
    depositId: text('deposit_id'),
    /**
     * The first create, kept until it is answered: a retry sends the same request with the
     * same idempotency key, so Doily answers the deposit it already made instead of another.
     */
    mintKey: text('mint_key'),
    mintRequest: text('mint_request', { mode: 'json' }).$type<Record<string, unknown>>(),
    status: text('status').notNull().$type<DoiStatus>().default('pending'),
    stale: integer('stale', { mode: 'boolean' }).notNull().default(true),
    /** When the metadata last changed: a send that read an older one leaves it stale. */
    changedAt: text('changed_at'),
    /** A sweep is sending it; another leaves it alone for a few minutes. */
    claimedAt: text('claimed_at'),
    /** Doily's `updatedAt` on the last deposit state applied, so a late or repeated event is a no-op. */
    depositAt: text('deposit_at'),
    /** Why the last attempt did not go through: Doily's message. */
    error: text('error'),
    /** Doily's code for that error (or ours), and when it happened; null once something goes. */
    errorCode: text('error_code'),
    errorAt: text('error_at'),
    /**
     * JSON: the DOIs the last record sent named: a version's `isVersionOf` (the base and the
     * version before), a base's `hasVersion`.
     */
    versionOf: text('version_of'),
    sentAt: text('sent_at'),
    registeredAt: text('registered_at'),
    /** The deposit's mode, from Doily; null until first created. Only a `live` DOI resolves. */
    mode: text('mode').$type<DoiMode>(),
    /** Doily's status for the deposit as last seen: `queued` while Crossref has it. */
    depositStatus: text('deposit_status').$type<DepositStatus>(),
    /** When Doily was last asked for the deposit, by the cron or for a reader. */
    checkedAt: text('checked_at'),
    /**
     * Why the sweep must not send it: `crossref_move` (an OSF-era DOI Crossref files under another
     * owner prefix until it is moved), `lossy` (Doily could not import COS's record whole),
     * `journal_doi` (its journal DOI is one doi.org doesn't know; a corrected one releases it),
     * `withdrawn` (an OSF-era withdrawn record, waiting for the bulk withdrawal update).
     */
    hold: text('hold'),
    ...timestamps,
  },
  (t) => [
    index('version_dois_preprint_idx').on(t.preprintId),
    index('version_dois_stale_idx').on(t.stale),
    index('version_dois_status_idx').on(t.status),
    index('version_dois_deposit_status_idx').on(t.depositStatus),
    uniqueIndex('version_dois_deposit_idx').on(t.depositId),
    uniqueIndex('version_dois_doi_idx').on(t.doi),
  ],
)

export const OSF_PERMISSIONS = ['admin', 'write', 'read'] as const
export type OsfPermission = (typeof OSF_PERMISSIONS)[number]

/**
 * Who could edit an imported preprint on OSF: each contributor with an
 * OSF account, as a catalog person, and their permission there. `admin` and `write` may do what
 * the submitter may here; `read` lists it under My preprints. Loaded by tools/osf/permissions.mjs.
 */
export const preprintPermissions = sqliteTable(
  'preprint_permissions',
  {
    preprintId: text('preprint_id').notNull(),
    personId: text('person_id').notNull(),
    permission: text('permission').notNull().$type<OsfPermission>(),
  },
  (t) => [
    primaryKey({ columns: [t.preprintId, t.personId] }),
    index('preprint_permissions_person_idx').on(t.personId),
  ],
)

export const preprintAuthors = sqliteTable(
  'preprint_authors',
  {
    preprintId: text('preprint_id').notNull(),
    personId: text('person_id').notNull(),
    position: integer('position').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.preprintId, t.position] }),
    index('preprint_authors_person_idx').on(t.personId),
  ],
)

export const preprintSubjects = sqliteTable(
  'preprint_subjects',
  {
    preprintId: text('preprint_id').notNull(),
    subjectId: text('subject_id').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.preprintId, t.subjectId] }),
    index('preprint_subjects_subject_idx').on(t.subjectId),
  ],
)

/**
 * A version's authors as printed on it, in order (`preprint_versions`): the name, its parts and
 * the ORCID iD and affiliation given for that version (for a version imported from OSF, the
 * institution on the author's OSF profile at the import). `person_id` is the catalog person, for
 * author pages and claims; whether the ORCID iD is verified is read from the person and their
 * account. No account ids or emails: those stay on the submission.
 */
export const versionAuthors = sqliteTable(
  'version_authors',
  {
    versionId: text('version_id').notNull(),
    position: integer('position').notNull(),
    personId: text('person_id').notNull(),
    name: text('name').notNull(),
    givenName: text('given_name'),
    familyName: text('family_name'),
    orcid: text('orcid'),
    affiliation: text('affiliation'),
    /** The affiliation's ROR id (`https://ror.org/…`). */
    affiliationRor: text('affiliation_ror'),
    /** After the family name, as Crossref has it for OSF-era DOIs ("Jr.", "PhD"); not shown. */
    suffix: text('suffix'),
    /** Crossref has the ORCID iD as authenticated (an OSF sign-in with it), so it stays so. */
    orcidAuthenticated: integer('orcid_authenticated', { mode: 'boolean' })
      .notNull()
      .default(false),
    /** JSON `[{ name, ror? }]`: affiliations after the first, as Crossref has them. */
    moreAffiliations: text('more_affiliations'),
  },
  (t) => [
    primaryKey({ columns: [t.versionId, t.position] }),
    index('version_authors_person_idx').on(t.personId),
  ],
)

/** A version's subjects. */
export const versionSubjects = sqliteTable(
  'version_subjects',
  {
    versionId: text('version_id').notNull(),
    subjectId: text('subject_id').notNull(),
  },
  (t) => [primaryKey({ columns: [t.versionId, t.subjectId] })],
)

// =====================================================================
// Files
// =====================================================================

/** Uploaded bytes, keyed by SHA-256, stored in R2 at `files/<hash>`. */
export const files = sqliteTable('files', {
  hash: text('hash').primaryKey(),
  size: integer('size').notNull(),
  mimeType: text('mime_type').notNull(),
  uploadedBy: text('uploaded_by'),
  ...timestamps,
})

// =====================================================================
// Submissions
// =====================================================================

/**
 * The submission state machine lives in src/shared/workflow.ts — states, actions and who may
 * take them, one table both the Worker and the SPA read.
 */
export const SUBMISSION_STATES = [
  'draft',
  'pending',
  'revisions_requested',
  'accepted',
  'rejected',
  'declined',
  'canceled',
] as const
export type SubmissionState = (typeof SUBMISSION_STATES)[number]

export const APPEAL_STATES = ['requested', 'denied', 'granted'] as const
export type AppealState = (typeof APPEAL_STATES)[number]

export const submissions = sqliteTable(
  'submissions',
  {
    id: uuid(),
    /** Set for a new version of an existing preprint, and on accept for a new one. */
    preprintId: text('preprint_id'),
    /** The version number this becomes, fixed when submitted. */
    version: integer('version'),
    submitterId: text('submitter_id').notNull(),
    state: text('state').notNull().$type<SubmissionState>().default('draft'),
    title: text('title').notNull().default(''),
    abstract: text('abstract').notNull().default(''),
    licenseId: text('license_id'),
    /** Null means unanswered: there is no default. */
    hasCoi: integer('has_coi', { mode: 'boolean' }),
    coiStatement: text('coi_statement'),
    dataStatus: text('data_status').$type<AssertionState>(),
    dataLinks: text('data_links', { mode: 'json' }).$type<string[]>().notNull().default([]),
    preregStatus: text('prereg_status').$type<AssertionState>(),
    preregLinks: text('prereg_links', { mode: 'json' }).$type<string[]>().notNull().default([]),
    materialsStatus: text('materials_status').$type<AssertionState>(),
    materialsLinks: text('materials_links', { mode: 'json' })
      .$type<string[]>()
      .notNull()
      .default([]),
    /** Typed links to supplementary material, each with a label. */
    supplementLinks: text('supplement_links', { mode: 'json' })
      .$type<SupplementLink[]>()
      .notNull()
      .default([]),
    tags: text('tags', { mode: 'json' }).$type<string[]>().notNull().default([]),
    language: text('language').notNull().default('en'),
    publicationDoi: text('publication_doi'),
    fileHash: text('file_hash'),
    fileName: text('file_name'),
    fileSize: integer('file_size'),
    fileMime: text('file_mime'),
    /** What changed, for a new version or a resubmission. Shown to moderators. */
    changeNote: text('change_note'),
    submittedAt: text('submitted_at'),
    /**
     * The declarations confirmed at the latest submit or resubmit: the wording's version
     * (`declaration_sets`), when, and who. Asked again on every submit; never remembered.
     */
    declarationSetId: text('declaration_set_id'),
    declaredAt: text('declared_at'),
    declaredBy: text('declared_by'),
    decidedAt: text('decided_at'),
    decidedBy: text('decided_by'),
    /** Soft lock: who has it open, and since when. Advisory only. */
    claimedBy: text('claimed_by'),
    claimedAt: text('claimed_at'),
    /**
     * `osf` — a submission imported from OSF's history (a rejected or pending version). Its
     * `submitter_id` is the OSF user's `people` id (`osf:<guid>`), not an account here, and it
     * is never in this site's queue: OSF's moderators decide those until cutover.
     */
    source: text('source').notNull().$type<'native' | 'osf'>().default('native'),
    osfId: text('osf_id'),
    /**
     * An author's appeal of this rejection: requested, then denied or granted; cleared by
     * the next decision. `appeal_at` is when it was asked (migration 0045).
     */
    appealState: text('appeal_state').$type<AppealState>(),
    appealAt: text('appeal_at'),
    ...timestamps,
  },
  (t) => [
    index('submissions_source_idx').on(t.source, t.state),
    index('submissions_state_idx').on(t.state, t.submittedAt),
    index('submissions_submitter_idx').on(t.submitterId),
    index('submissions_preprint_idx').on(t.preprintId),
    index('submissions_file_idx').on(t.fileHash),
  ],
)

export const submissionAuthors = sqliteTable(
  'submission_authors',
  {
    id: uuid(),
    submissionId: text('submission_id').notNull(),
    position: integer('position').notNull(),
    /** As the site shows it, written from the two parts below (`joinName`). */
    name: text('name').notNull(),
    /** Optional, as in Crossref; sent to Crossref as stored. */
    givenName: text('given_name'),
    /** Required by the form; null on rows saved before it asked, which the DOI record splits. */
    familyName: text('family_name'),
    /**
     * Required for every author. Never public: not on the site, in the API or in DOI records.
     */
    email: text('email'),
    orcid: text('orcid'),
    affiliation: text('affiliation'),
    /** The affiliation's ROR id (`https://ror.org/…`), when picked or matched. */
    affiliationRor: text('affiliation_ror'),
    /**
     * The corresponding author. One per submission, saved with the list; when no row has
     * it (rows saved before), the first author is.
     */
    corresponding: integer('corresponding', { mode: 'boolean' }).notNull().default(false),
    /**
     * The account this author is, when known: the submitter always; a co-author once they sign
     * in with a verified email matching `email` (submissions/coauthors.ts).
     */
    userId: text('user_id'),
    /** The catalog person, once accepted. */
    personId: text('person_id'),
    /**
     * What this co-author may do: `edit`, what the submitter may, on the
     * submission and the preprint it becomes; `view`, listed under My preprints with no
     * actions. Ignored on the submitter's own row. On a posted preprint the latest accepted
     * submission's rows count (submissions/access.ts).
     */
    access: text('access').notNull().$type<AuthorAccess>().default('view'),
  },
  (t) => [
    index('submission_authors_submission_idx').on(t.submissionId, t.position),
    index('submission_authors_user_idx').on(t.userId),
    index('submission_authors_email_idx').on(t.email),
    index('submission_authors_person_idx').on(t.personId),
  ],
)

export const AUTHOR_ACCESS = ['edit', 'view'] as const
export type AuthorAccess = (typeof AUTHOR_ACCESS)[number]

export const submissionSubjects = sqliteTable(
  'submission_subjects',
  {
    submissionId: text('submission_id').notNull(),
    subjectId: text('subject_id').notNull(),
  },
  (t) => [primaryKey({ columns: [t.submissionId, t.subjectId] })],
)

/** Triage flags on a submission in the queue. */
/** `appeal`: an author appealed a rejection or decline; set when an admin reopens it. */
/** `training`: a case to keep for training and calibrating moderators. */
export const FLAG_KINDS = [
  'tricky',
  'language',
  'second_opinion',
  'spam',
  'appeal',
  'training',
] as const
export type FlagKind = (typeof FLAG_KINDS)[number]

export const submissionFlags = sqliteTable(
  'submission_flags',
  {
    id: uuid(),
    submissionId: text('submission_id').notNull(),
    kind: text('kind').notNull().$type<FlagKind>(),
    /** For `language`: the ISO 639-1 code. */
    value: text('value'),
    note: text('note'),
    createdBy: text('created_by').notNull(),
    resolvedAt: text('resolved_at'),
    ...timestamps,
  },
  (t) => [index('submission_flags_submission_idx').on(t.submissionId)],
)

// =====================================================================
// Withdrawal
// =====================================================================

export const WITHDRAWAL_STATES = ['pending', 'approved', 'declined'] as const
export type WithdrawalState = (typeof WITHDRAWAL_STATES)[number]

/**
 * An author's request to withdraw a published preprint. The reason is kept whatever the
 * outcome, and the exchange that follows is in `events`.
 */
export const withdrawalRequests = sqliteTable(
  'withdrawal_requests',
  {
    id: uuid(),
    preprintId: text('preprint_id').notNull(),
    requesterId: text('requester_id').notNull(),
    reason: text('reason').notNull(),
    state: text('state').notNull().$type<WithdrawalState>().default('pending'),
    decidedBy: text('decided_by'),
    decidedAt: text('decided_at'),
    /** `osf` — imported; the requester is then an OSF `people` id. */
    source: text('source').notNull().$type<'native' | 'osf'>().default('native'),
    ...timestamps,
  },
  (t) => [
    index('withdrawal_requests_state_idx').on(t.state),
    index('withdrawal_requests_preprint_idx').on(t.preprintId),
  ],
)

// =====================================================================
// The log
// =====================================================================

/**
 * Everything that happened to a submission, a preprint or a withdrawal request, append-only:
 * decisions, flags, moderator discussion, author replies. The enduring record and the
 * timeline on every moderation screen.
 *
 * `publicMessage` went to the authors; `privateNote` is moderators-only. A decision's
 * `data.checklist` records what the moderator verified, so a re-check can start from the one
 * thing that was wrong.
 */
/** `user`: things done to an account, such as an invitation sent through KF Auth. */
export const EVENT_ENTITIES = ['submission', 'preprint', 'withdrawal', 'user', 'news'] as const
export type EventEntity = (typeof EVENT_ENTITIES)[number]

export const events = sqliteTable(
  'events',
  {
    id: uuid(),
    entityType: text('entity_type').notNull().$type<EventEntity>(),
    entityId: text('entity_id').notNull(),
    actorId: text('actor_id'),
    kind: text('kind').notNull(),
    fromState: text('from_state'),
    toState: text('to_state'),
    publicMessage: text('public_message'),
    privateNote: text('private_note'),
    data: text('data', { mode: 'json' }).$type<Record<string, unknown>>(),
    /**
     * A decision that was changed later: the `decision_changed` event that replaced it. Counts
     * and charts skip these; the record shows them struck through (migration 0044).
     */
    supersededBy: text('superseded_by'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [index('events_entity_idx').on(t.entityType, t.entityId, t.createdAt)],
)

// =====================================================================
// Messages
// =====================================================================

/** What a canned message is for. Each moderator decision offers the templates of its kind. */
export const TEMPLATE_KINDS = [
  'accept',
  'revise',
  'reject',
  'decline',
  'withdraw',
  'approve_withdrawal',
  'decline_withdrawal',
  /** An admin's answer to an author's appeal of a rejection. */
  'appeal_accept',
  'appeal_reject',
  /** Emails the site sends by itself (received, new in the queue…), keyed by fixed `sys-` ids. */
  'system',
] as const
export type TemplateKind = (typeof TEMPLATE_KINDS)[number]

/**
 * The moderators' message templates, editable by admins. `body` is plain text with
 * `{{title}}`, `{{authorName}}`, `{{url}}` placeholders; moderators may edit before sending.
 */
export const messageTemplates = sqliteTable('message_templates', {
  id: uuid(),
  kind: text('kind').notNull().$type<TemplateKind>(),
  title: text('title').notNull(),
  /** The subject line, for `system` emails; decision emails take theirs from the action. */
  subject: text('subject'),
  /** A vague, public-safe reason, for withdrawal templates. */
  publicReason: text('public_reason'),
  body: text('body').notNull(),
  position: integer('position').notNull().default(0),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
  usageCount: integer('usage_count').notNull().default(0),
  ...timestamps,
})

/**
 * What moderators check on each submission, editable by admins (Staff, Moderation checks). A check
 * marked failed adds its `message` to the decision message, so a request for revisions says
 * what to fix. Keys are stable: a decision's `data.checklist` records results by key, so
 * retiring a check sets `active` false rather than deleting it.
 */
export const moderationChecks = sqliteTable('moderation_checks', {
  key: text('key').primaryKey(),
  label: text('label').notNull(),
  /** Added to the message to the authors when this check fails. Plain text. */
  message: text('message').notNull().default(''),
  position: integer('position').notNull().default(0),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
  ...timestamps,
})

/**
 * The declarations a submitter confirms before submitting, as versions of their wording:
 * the newest is the one asked. Admins edit them under Staff, Declarations, which adds a version;
 * old ones stay, since submissions name the version they confirmed. Statements are plain text.
 */
export const declarationSets = sqliteTable(
  'declaration_sets',
  {
    id: uuid(),
    version: integer('version').notNull(),
    statements: text('statements', { mode: 'json' }).$type<string[]>().notNull(),
    createdBy: text('created_by'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [uniqueIndex('declaration_sets_version_idx').on(t.version)],
)

/** SIPS's member institutions, listed on /about. Admins keep the list (Staff, Member institutions). */
export const memberInstitutions = sqliteTable('member_institutions', {
  id: uuid(),
  name: text('name').notNull(),
  url: text('url'),
  position: integer('position').notNull().default(0),
  ...timestamps,
})

/**
 * News posts (/news), written under Staff → News. `body` is Markdown as the editor writes it.
 * A null `publishedAt` is a draft; a later one is scheduled. `revision` counts saves, so an
 * autosave can't overwrite an edit it hasn't seen.
 */
export const newsPosts = sqliteTable(
  'news_posts',
  {
    id: uuid(),
    slug: text('slug').notNull(),
    title: text('title').notNull().default(''),
    body: text('body').notNull().default(''),
    authorName: text('author_name'),
    tags: text('tags', { mode: 'json' })
      .notNull()
      .$type<string[]>()
      .default(sql`'[]'`),
    publishedAt: text('published_at'),
    revision: integer('revision').notNull().default(1),
    updatedBy: text('updated_by'),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('news_posts_slug_idx').on(t.slug),
    index('news_posts_published_idx').on(t.publishedAt),
  ],
)

export const emailLog = sqliteTable(
  'email_log',
  {
    id: uuid(),
    toAddress: text('to_address').notNull(),
    fromAddress: text('from_address').notNull(),
    subject: text('subject').notNull(),
    body: text('body').notNull(),
    templateName: text('template_name'),
    entityType: text('entity_type'),
    entityId: text('entity_id'),
    status: text('status').notNull(),
    error: text('error'),
    sentAt: text('sent_at').notNull(),
  },
  (t) => [
    index('email_log_sent_idx').on(t.sentAt),
    index('email_log_entity_idx').on(t.entityType, t.entityId),
  ],
)

// =====================================================================
// Caches
// =====================================================================

/** Public ORCID records, for the trust panel. Refetched after a day. */
export const orcidCache = sqliteTable('orcid_cache', {
  orcid: text('orcid').primaryKey(),
  name: text('name'),
  worksCount: integer('works_count'),
  /** Up to ten recent work titles with years. */
  works: text('works', { mode: 'json' }).$type<{ title: string; year: number | null }[]>(),
  error: text('error'),
  fetchedAt: text('fetched_at').notNull(),
})

// =====================================================================
// Imported reference data
// =====================================================================

/**
 * Whole documents from the OSF import that have no table of their own yet: the provider record
 * and settings, the moderator roster, the import's own summary. Read by the admin pages.
 */
export const osfRecords = sqliteTable('osf_records', {
  key: text('key').primaryKey(),
  value: text('value', { mode: 'json' }).$type<unknown>().notNull(),
  ...timestamps,
})

// =====================================================================
// Copies of OSF manuscripts
// =====================================================================

export const OSF_FILE_STATUSES = ['pending', 'done', 'failed', 'gone'] as const
export type OsfFileStatus = (typeof OSF_FILE_STATUSES)[number]

/**
 * The queue for copying imported manuscripts off OSF into R2 (`osf/<version id>/r<n>`): one row
 * per file revision of a public version, filled from `preprint_versions.file_history`. The copy
 * job that worked through it ended in 2026 (docs/osf-migration.md); the rows now list the copies.
 */
export const osfFiles = sqliteTable(
  'osf_files',
  {
    /** `<OSF version id>/<revision>`, e.g. `qup53_v1/2`. */
    id: text('id').primaryKey(),
    preprintId: text('preprint_id').notNull(),
    osfVersionId: text('osf_version_id').notNull(),
    revision: integer('revision').notNull(),
    /** The version's current file: copied first. */
    latest: integer('latest', { mode: 'boolean' }).notNull().default(false),
    url: text('url').notNull(),
    postedAt: text('posted_at'),
    status: text('status').notNull().$type<OsfFileStatus>().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    r2Key: text('r2_key'),
    fileName: text('file_name'),
    contentType: text('content_type'),
    size: integer('size'),
    error: text('error'),
    copiedAt: text('copied_at'),
    ...timestamps,
  },
  (t) => [index('osf_files_queue_idx').on(t.status, t.latest, t.postedAt)],
)

/**
 * One row per run of the copy job (removed 2026-12-16) that did anything: what it copied, what
 * failed, and whether OSF throttled it. Kept as its record; the copies are `osf_files`.
 */
export const mirrorRuns = sqliteTable(
  'mirror_runs',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    startedAt: text('started_at').notNull(),
    finishedAt: text('finished_at').notNull(),
    copied: integer('copied').notNull().default(0),
    bytes: integer('bytes').notNull().default(0),
    retried: integer('retried').notNull().default(0),
    gone: integer('gone').notNull().default(0),
    throttled: integer('throttled', { mode: 'boolean' }).notNull().default(false),
    /** The last file the run copied, for reading the log against the queue. */
    lastFileId: text('last_file_id'),
    note: text('note'),
  },
  (t) => [index('mirror_runs_started_idx').on(t.startedAt)],
)

// =====================================================================
// Beta feedback
// =====================================================================

export const FEEDBACK_STATUSES = ['new', 'reviewed', 'resolved'] as const
export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number]

/**
 * A beta tester's note on a page: where they were, the element they picked (if any), and what
 * they said. Admins review them under Staff, Feedback.
 */
export const feedback = sqliteTable(
  'feedback',
  {
    id: uuid(),
    /** #1, #2, … in the order notes arrive, like issue numbers, for referring to one in conversation. */
    number: integer('number'),
    userId: text('user_id').notNull(),
    path: text('path').notNull(),
    /** A CSS selector for the element they picked, and its visible text. */
    selector: text('selector'),
    elementText: text('element_text'),
    note: text('note').notNull(),
    /** Window size and layout look, for reproducing what they saw. */
    viewport: text('viewport'),
    look: text('look'),
    /**
     * R2 key of a screenshot of what the tester saw, with the element outlined. It stays true
     * after the page changes, when the selector may no longer find the element.
     */
    screenshotKey: text('screenshot_key'),
    /**
     * The site the note was left on when another one relayed it here (staging's origin,
     * src/worker/feedback.ts); null for a note left on this site.
     */
    site: text('site'),
    status: text('status').notNull().$type<FeedbackStatus>().default('new'),
    ...timestamps,
  },
  (t) => [
    index('feedback_status_idx').on(t.status, t.createdAt),
    uniqueIndex('feedback_number_idx').on(t.number),
  ],
)

/**
 * Staging only: a note waiting for production to collect it (src/worker/feedback.ts), under the
 * SHA-256 of its one-time token, for two minutes at most.
 */
export const feedbackOutbox = sqliteTable('feedback_outbox', {
  tokenHash: text('token_hash').primaryKey(),
  userId: text('user_id').notNull(),
  email: text('email').notNull(),
  /** The note's fields as JSON, without the screenshot (in the file store). */
  body: text('body').notNull(),
  hasScreenshot: integer('has_screenshot', { mode: 'boolean' }).notNull().default(false),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
})

/**
 * Admins' planning comments on a note. Never shown to testers. The author's profile picture
 * is kept from their session when they write, since users rows don't hold one.
 */
export const feedbackComments = sqliteTable(
  'feedback_comments',
  {
    id: uuid(),
    feedbackId: text('feedback_id').notNull(),
    userId: text('user_id').notNull(),
    authorImage: text('author_image'),
    body: text('body').notNull(),
    ...timestamps,
  },
  (t) => [index('feedback_comments_feedback_idx').on(t.feedbackId, t.createdAt)],
)

/**
 * Admins' labels for sorting notes ("Tabled", "Aspirational"), beside the status. Any number per
 * note; notes link by id, so a rename reaches every note. Never shown to testers.
 */
export const feedbackLabels = sqliteTable(
  'feedback_labels',
  {
    id: uuid(),
    name: text('name').notNull(),
    color: text('color').notNull().$type<FeedbackLabelColor>().default('gray'),
    /** Order in the label list and of groups on the Feedback page. */
    position: integer('position').notNull().default(0),
    ...timestamps,
  },
  (t) => [uniqueIndex('feedback_labels_name_idx').on(t.name)],
)

export const feedbackLabelLinks = sqliteTable(
  'feedback_label_links',
  {
    feedbackId: text('feedback_id').notNull(),
    labelId: text('label_id').notNull(),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [
    primaryKey({ columns: [t.feedbackId, t.labelId] }),
    index('feedback_label_links_label_idx').on(t.labelId),
  ],
)

export const BETA_UPDATE_KINDS = ['fix', 'answer'] as const
export type BetaUpdateKind = (typeof BETA_UPDATE_KINDS)[number]

/**
 * What changed in answer to beta feedback, for the Beta testing updates page: a fix, or an
 * answer to a question when nothing needed changing. Testers see the entry and who flagged it
 * (the authors of the linked notes), never the notes themselves.
 */
export const betaUpdates = sqliteTable(
  'beta_updates',
  {
    id: uuid(),
    /**
     * When it shipped or was answered, an ISO UTC timestamp; the page groups by the reader's
     * local day.
     */
    date: text('date').notNull(),
    kind: text('kind').notNull().$type<BetaUpdateKind>().default('fix'),
    title: text('title').notNull(),
    body: text('body'),
    /** Where on the site it applies, in words ("Submission form, Statements step"). */
    place: text('place'),
    /** A link to that place, a path on this site. */
    path: text('path'),
    /** The feedback notes it answers; their authors are credited. */
    feedbackIds: text('feedback_ids', { mode: 'json' }).$type<string[]>().notNull().default([]),
    createdBy: text('created_by'),
    ...timestamps,
  },
  (t) => [index('beta_updates_date_idx').on(t.date)],
)

// =====================================================================
// Precomputed catalog aggregates
// =====================================================================

/**
 * Counts over the whole catalog (`/stats`, unfiltered facets, subject counts, keywords), each
 * a JSON value under a key. Computing them reads every published preprint, about a second of
 * D1 each, so the cron computes them once and readers take the stored row
 * (`src/worker/catalog/aggregates.ts`). The `changed` row records the last catalog change.
 */
export const catalogAggregates = sqliteTable('catalog_aggregates', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  computedAt: text('computed_at')
    .notNull()
    .default(sql`(datetime('now'))`),
})

// =====================================================================
// Views and downloads
// =====================================================================

/**
 * OSF's counts for imported versions: all-time totals per version (not rolled up), from the
 * newest metrics snapshot (`tools/osf/scrape.mjs metrics`, loaded by `tools/osf/metrics.mjs`).
 * Replaced whole on each load; the final load comes from a scrape after the switchover, once
 * OSF stops counting. Public totals are these plus `usage_daily` (src/worker/usage.ts).
 */
export const osfMetrics = sqliteTable(
  'osf_metrics',
  {
    /** OSF's version id, `sd5z7_v3`. */
    osfId: text('osf_id').primaryKey(),
    preprintId: text('preprint_id').notNull(),
    version: integer('version').notNull(),
    views: integer('views').notNull(),
    downloads: integer('downloads').notNull(),
    /** When OSF was asked, for this version. */
    capturedAt: text('captured_at').notNull(),
  },
  (t) => [index('osf_metrics_preprint_idx').on(t.preprintId, t.version)],
)

export const USAGE_KINDS = ['view', 'read', 'download'] as const
export type UsageKind = (typeof USAGE_KINDS)[number]

/**
 * Each counted request on this site: a preprint page shown (`view`), its manuscript loaded in
 * the page (`read`), or fetched as a file (`download`). Kept 40 days, so the daily counts can
 * be recomputed if the rules for what counts change. `visitor` is a hash of IP and user agent
 * that changes daily; no IP is stored. Bots and staff are flagged, not dropped.
 */
export const usageEvents = sqliteTable(
  'usage_events',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    at: text('at').notNull(),
    day: text('day').notNull(),
    preprintId: text('preprint_id').notNull(),
    version: integer('version').notNull(),
    kind: text('kind').notNull().$type<UsageKind>(),
    visitor: text('visitor').notNull(),
    /** The day's pseudonym for the IP alone, for the per-address cap (usage.ts). */
    source: text('source'),
    host: text('host'),
    country: text('country'),
    /** The referring site's host, not the full address. */
    referrer: text('referrer'),
    bot: integer('bot', { mode: 'boolean' }).notNull().default(false),
    /** Signed in as a moderator or admin. */
    staff: integer('staff', { mode: 'boolean' }).notNull().default(false),
  },
  (t) => [index('usage_events_day_idx').on(t.day)],
)

/** Counts per version, kind and day, rolled up from `usage_events` by the cron. */
export const usageDaily = sqliteTable(
  'usage_daily',
  {
    preprintId: text('preprint_id').notNull(),
    version: integer('version').notNull(),
    kind: text('kind').notNull().$type<UsageKind>(),
    day: text('day').notNull(),
    /** Requests, a repeat by the same visitor within 30 seconds counted once. */
    total: integer('total').notNull(),
    /** Distinct visitors that day. */
    uniq: integer('uniq').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.preprintId, t.version, t.kind, t.day] }),
    index('usage_daily_day_idx').on(t.day),
  ],
)
