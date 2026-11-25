/** Beta feedback rules both sides import. */

/**
 * Label colors: names, not hex; the admin page maps each to a fill. None of them is a status
 * color (amber, sky, emerald, red), so a label never reads as a status.
 */
export const FEEDBACK_LABEL_COLORS = ['gray', 'indigo', 'teal', 'violet', 'rose', 'orange'] as const
export type FeedbackLabelColor = (typeof FEEDBACK_LABEL_COLORS)[number]
