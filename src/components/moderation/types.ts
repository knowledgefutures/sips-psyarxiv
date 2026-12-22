/** Shapes returned by /api/moderation (src/worker/routes/moderation.ts, moderation/review.ts). */
import type { AppealState } from '~/db/schema'
import type { ChangeRule } from '~/shared/decision-change'
import type { DeclarationRecord } from '~/shared/declarations'
import type { SupplementLink } from '~/shared/supplements'
import type { ChecklistValue } from '~/shared/workflow'

export interface Flag {
  id: string
  kind: 'tricky' | 'language' | 'second_opinion' | 'spam' | 'appeal' | 'training'
  value: string | null
  note?: string | null
  createdAt?: string
  createdByName?: string | null
}

export interface QueueRow {
  id: string
  title: string
  language: string
  version: number | null
  preprintId: string | null
  submittedAt: string | null
  submitterId: string
  submitterName: string | null
  submitterSince: string | null
  submitterOrcid: string | null
  claimedBy: string | null
  claimedByName: string | null
  claimedAt: string | null
  claimLive: boolean
  changeNote: string | null
  authorCount: number
  authorNames: string[]
  /** No author entry is the submitter's account: they submitted for the authors. */
  submitterNotAuthor?: boolean
  otherPending: number
  /** The submitter's earlier submissions declined with no resubmission. */
  priorDeclines: number
  flags: Flag[]
  /** In the Appeal requests view: where it was decided, and when the author appealed. */
  source?: 'native' | 'osf'
  appealAt?: string | null
}

export interface QueueResponse {
  results: QueueRow[]
  counts: {
    all: number
    versions: number
    nonEnglish: number
    flagged: number
    withAuthors: number
    withdrawals: number
    /** OSF history submissions (read-only), for the link to /moderation/history. */
    osfHistory?: number
    /** Rejections the authors have appealed, waiting for an admin. */
    appealRequests?: number
    flags: Partial<Record<Flag['kind'], number>>
  }
}

/** A person's PsyArXiv history on OSF (src/worker/moderation/osf.ts). */
export interface OsfHistory {
  personId: string
  name: string
  profileUrl: string
  matchedBy: 'osf-submitter' | 'linked' | 'orcid'
  accountCreatedAt: string | null
  orcid: string | null
  orcidVerified: boolean
  affiliation: string | null
  submitted: { published: number; withdrawn: number }
  authored: number
  rejected: number
  pendingOnOsf: number
  withdrawalRequests: { approved: number; declined: number; pending: number }
  recent: {
    kind: 'rejected' | 'pending' | 'withdrawn' | 'published'
    id: string
    title: string
    date: string | null
    link: string
    message: string | null
  }[]
}

export interface TimelineEvent {
  id: string
  kind: string
  actorId?: string | null
  actorName: string | null
  actorRole?: string | null
  fromState: string | null
  toState: string | null
  publicMessage: string | null
  privateNote: string | null
  data: Record<string, unknown> | string | null
  createdAt: string
  /** A decision changed later: the `decision_changed` event that replaced it. */
  supersededBy?: string | null
}

/** An author's appeal of a rejection, and the admin's answer (worker/submissions/appeal.ts). */
export interface AppealInfo {
  state: AppealState
  at: string | null
  reason: string | null
  answer: { message: string | null; at: string } | null
}

export interface OrcidRecord {
  orcid: string
  name: string | null
  worksCount: number | null
  works: { title: string; year: number | null }[]
  error: string | null
  fetchedAt: string
}

export interface Review {
  /** `osf` — imported OSF history: read-only, decided on OSF. */
  source: 'native' | 'osf'
  /** Identifies the content shown; sent back with the decision. */
  contentKey: string
  osfUrl: string | null
  /** OSF didn't record who submitted it; `submitter` is the first author. */
  submitterInferred: boolean
  submission: {
    id: string
    state: string
    preprintId: string | null
    version: number | null
    title: string
    abstract: string
    language: string
    tags: string[]
    hasCoi: boolean | null
    coiStatement: string | null
    dataStatus: string | null
    dataLinks: string[]
    preregStatus: string | null
    preregLinks: string[]
    materialsStatus: string | null
    materialsLinks: string[]
    supplementLinks?: SupplementLink[]
    publicationDoi: string | null
    changeNote: string | null
    submittedAt: string | null
    declarations?: DeclarationRecord | null
    decidedAt: string | null
    createdAt: string
  }
  file: { url: string; name: string | null; size: number | null; mime: string | null } | null
  license: { id: string; name: string; shortName: string | null; url: string | null } | null
  authors: {
    id: string
    position: number
    name: string
    email: string | null
    orcid: string | null
    affiliation: string | null
    userId: string | null
    catalogPreprints: number
    /** The claiming account's name, when it differs from the name given here. */
    accountName: string | null
  }[]
  subjects: { id: string; name: string; parentId: string | null; parentName: string | null }[]
  submitter: {
    id: string
    name: string
    email: string | null
    orcid: string | null
    affiliation: string | null
    createdAt: string
    status: string
  } | null
  trust: {
    accountCreatedAt: string | null
    submitterOrcid: string | null
    orcid: OrcidRecord | null
    soloAuthor: boolean
    /** No author entry is the submitter's account: they submitted for the authors. */
    submitterNotAuthor?: boolean
    authorsWithOrcid: number
    history: Record<string, number>
    priorWithdrawals: number
    otherPending: { id: string; title: string; submittedAt: string | null }[]
    /** Declined earlier, no resubmission: the moderator judges whether this is the same work. */
    priorDeclines: { id: string; title: string; decidedAt: string | null }[]
    submitterBlocked: boolean
    osf: OsfHistory | null
    /** The submitter has linked an OSF account here (native submissions). */
    osfLinked?: boolean
  }
  version: null | {
    preprintId: string
    currentVersion: number
    title: string
    abstract: string | null
    authors: string[]
    state: string
    changes: { title: boolean; abstract: boolean; authors: boolean }
  }
  events: TimelineEvent[]
  /** Decisions on the preprint's other versions, here and on OSF, oldest first. */
  earlierDecisions: {
    id: string
    version: number | null
    outcome: string
    at: string
    message: string | null
    moderatorName: string | null
    fromOsf: boolean
    /** Replaced by a later decision. */
    replaced: boolean
    link: string
  }[]
  lastChecklist: Record<string, ChecklistValue> | null
  lastDecision: { kind: string; actorName: string | null; createdAt: string } | null
  flags: Flag[]
  claim: { userId: string; name: string; at: string | null; mine: boolean } | null
  moderators: { id: string; name: string; languages: string[] }[]
  queue: { position: number | null; total: number; prevId: string | null; nextId: string | null }
  /** For a decided submission: whether this staff member may change it, and to what. */
  change: ChangeRule | null
  appeal: AppealInfo | null
}

export interface Template {
  id: string
  kind: string
  title: string
  publicReason: string | null
  body: string
  usageCount?: number
}
