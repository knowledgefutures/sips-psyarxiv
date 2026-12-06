/**
 * Every email an author can receive, when it goes, and where its words come from, for
 * Staff → Messages → Emails to authors. When code starts or stops sending an author an email,
 * change this list with it.
 *
 * `system`: one of the site's own emails, its text the template of that id.
 * `kind`: a decision message; the moderator picks one of that kind's templates and may edit it.
 * Neither: the moderator or admin writes the message each time.
 */
import type { TemplateKind } from '~/db/schema'

export interface AuthorEmail {
  key: string
  name: string
  /** When it goes, in a sentence. */
  when: string
  /** Who gets it. */
  to: string
  /** The subject line, `<title>` standing for the preprint's title. Omitted for `system` emails. */
  subject?: string
  system?: string
  kind?: Exclude<TemplateKind, 'system'>
  /** A line the site adds after the moderator's message and the link, whatever message is picked. */
  addendum?: string
}

/**
 * Added to every acceptance. The email goes at Accept, before Crossref has registered the DOI, and
 * no second email follows when it does.
 */
export const ACCEPT_DOI_NOTE =
  "The DOI is registered with Crossref shortly after acceptance and may take a few hours to resolve. It appears on the preprint's page once registered."

const EVERY_AUTHOR = 'The submitter and every listed author with an email.'
const PREPRINT_AUTHORS =
  'The authors of the version last accepted, and whoever asked (OSF-era preprints: only whoever asked).'

export const AUTHOR_EMAILS: AuthorEmail[] = [
  {
    key: 'submission-received',
    name: 'Submission received',
    when: 'An author submits a new preprint.',
    to: EVERY_AUTHOR,
    system: 'sys-submission-received',
  },
  {
    key: 'version-received',
    name: 'New version received',
    when: 'An author submits a new version of a posted preprint.',
    to: EVERY_AUTHOR,
    system: 'sys-version-received',
  },
  {
    key: 'resubmission-received',
    name: 'Resubmission received',
    when: 'An author resubmits after a request for revisions.',
    to: EVERY_AUTHOR,
    system: 'sys-resubmission-received',
  },
  {
    key: 'accept',
    name: 'Accepted',
    when: 'A moderator accepts a submission.',
    to: EVERY_AUTHOR,
    subject: 'Accepted on PsyArXiv: <title>',
    kind: 'accept',
    addendum: ACCEPT_DOI_NOTE,
  },
  {
    key: 'revise',
    name: 'Revisions requested',
    when: 'A moderator asks for changes.',
    to: EVERY_AUTHOR,
    subject: 'Revisions requested: <title>',
    kind: 'revise',
  },
  {
    key: 'reject',
    name: 'Rejected',
    when: 'A moderator rejects a submission (open to appeal).',
    to: EVERY_AUTHOR,
    subject: 'Not accepted on PsyArXiv: <title>',
    kind: 'reject',
  },
  {
    key: 'decline',
    name: 'Declined',
    when: 'A moderator declines a submission (not open to appeal).',
    to: EVERY_AUTHOR,
    subject: 'Not accepted on PsyArXiv: <title>',
    kind: 'decline',
  },
  {
    key: 'reopen',
    name: 'Reopened after an appeal',
    when: 'An admin reopens a rejected or declined submission after an appeal. The admin picks a saved message or writes one.',
    to: EVERY_AUTHOR,
    subject: 'Reopened after your appeal: <title>',
    kind: 'appeal_accept',
  },
  {
    key: 'decision-changed',
    name: 'Decision changed',
    when: 'A moderator changes a decision already sent. The new decision\'s message goes out, starting "This replaces our decision of <date>."',
    to: EVERY_AUTHOR,
    subject: "The new decision's subject, as above",
  },
  {
    key: 'appeal-denied',
    name: 'Appeal turned down',
    when: "An admin turns down an author's appeal of a rejection. The admin picks a saved message or writes one.",
    to: 'The authors, and whoever appealed.',
    subject: 'Your appeal: <title>',
    kind: 'appeal_reject',
  },
  {
    key: 'appeal-granted-osf',
    name: 'Appeal granted (OSF-era rejection)',
    when: 'An admin grants an appeal of a rejection made on OSF; a new submission is started from it for the author to finish.',
    to: 'Whoever appealed.',
    subject: 'Your appeal: <title>',
    kind: 'appeal_accept',
  },
  {
    key: 'withdrawal-received',
    name: 'Withdrawal request received',
    when: 'An author asks to withdraw a posted preprint.',
    to: PREPRINT_AUTHORS,
    system: 'sys-withdrawal-received',
  },
  {
    key: 'withdrawal-reply',
    name: 'Reply about a withdrawal request',
    when: 'A moderator replies to a pending withdrawal request. The moderator writes the message.',
    to: 'Whoever asked.',
    subject: 'About your withdrawal request: <title>',
  },
  {
    key: 'approve-withdrawal',
    name: 'Withdrawal approved',
    when: 'A moderator approves a withdrawal request.',
    to: PREPRINT_AUTHORS,
    subject: 'Withdrawal approved: <title>',
    kind: 'approve_withdrawal',
  },
  {
    key: 'decline-withdrawal',
    name: 'Withdrawal request declined',
    when: 'A moderator declines a withdrawal request; the preprint stays public.',
    to: PREPRINT_AUTHORS,
    subject: 'Withdrawal request declined: <title>',
    kind: 'decline_withdrawal',
  },
  {
    key: 'withdraw',
    name: 'Withdrawn by a moderator',
    when: 'A moderator withdraws a posted preprint without a request, and writes a message.',
    to: 'The authors of the version last accepted.',
    subject: 'Withdrawn from PsyArXiv: <title>',
    kind: 'withdraw',
  },
]
