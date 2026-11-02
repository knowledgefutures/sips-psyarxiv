/** Beta feedback rules both sides import. */

/** Label colours: names, not hex; the admin page maps each to badge classes. */
export const FEEDBACK_LABEL_COLORS = ['gray', 'blue', 'green', 'amber', 'red', 'violet'] as const
export type FeedbackLabelColor = (typeof FEEDBACK_LABEL_COLORS)[number]
