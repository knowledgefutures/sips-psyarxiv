/**
 * The declarations a submitter confirms before submitting (beta feedback #195). The wording is
 * versioned (`declaration_sets`): admins edit it and the newest version is the one asked. Each
 * statement is answered Yes or No, nothing preselected, and submitting needs every one Yes.
 */
export interface DeclarationSet {
  id: string
  version: number
  statements: string[]
  createdAt: string
  createdByName?: string | null
}

/** What the submit and resubmit requests carry: the version answered, and each answer. */
export interface DeclarationAnswers {
  setId: string
  answers: boolean[]
}

/** The declarations recorded on a submission, for moderators (review page). */
export interface DeclarationRecord {
  at: string
  version: number
  statements: string[]
  /** Whether the wording has changed since. */
  current: boolean
}

export const MAX_STATEMENTS = 20
export const MAX_STATEMENT_LENGTH = 1000

/** Every statement answered Yes, for the version shown. */
export function allConfirmed(set: { statements: string[] }, answers: (boolean | null)[]): boolean {
  return set.statements.length > 0 && set.statements.every((_, i) => answers[i] === true)
}
