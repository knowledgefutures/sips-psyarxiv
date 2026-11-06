/** What a moderator checks on a submission: rows of `moderation_checks`, kept by admins. */
export interface ModerationCheck {
  key: string
  label: string
  /** Added to the message to the authors when the check fails. */
  message: string
  position: number
  active: boolean
}

export type ChecklistValue = 'pass' | 'fail' | 'na'

/** Where a template puts the failed checks' messages. */
export const CHECKS_PLACEHOLDER = '{{checks}}'

/** The failed checks' messages, one paragraph each, in the checks' order. */
export function checkNotes(
  checks: ModerationCheck[],
  checklist: Record<string, ChecklistValue>,
): string {
  return checks
    .filter((c) => checklist[c.key] === 'fail' && c.message.trim())
    .map((c) => c.message.trim())
    .join('\n\n')
}

/**
 * Put the check notes into a message: at `{{checks}}` if the template has it, otherwise after
 * the greeting (the first paragraph), or alone if the message is empty.
 */
export function insertNotes(message: string, notes: string): string {
  if (message.includes(CHECKS_PLACEHOLDER)) {
    return message.replace(CHECKS_PLACEHOLDER, notes).replace(/\n{3,}/g, '\n\n')
  }
  if (!notes) return message
  if (!message.trim()) return notes
  const i = message.indexOf('\n\n')
  if (i < 0) return `${message}\n\n${notes}`
  return `${message.slice(0, i)}\n\n${notes}${message.slice(i)}`
}

/**
 * Swap the notes a message carries for new ones when the checks change after they went in.
 * Returns null when the old notes are no longer in the message as written (the moderator
 * edited them), so their text is left alone.
 */
export function replaceNotes(message: string, before: string, after: string): string | null {
  if (before === after) return message
  if (!before) return insertNotes(message, after)
  if (!message.includes(before)) return null
  if (after) return message.replace(before, after)
  return message
    .replace(before, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
