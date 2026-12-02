/**
 * The roles, here rather than in src/db/schema.ts (which re-exports them) so the SPA can import
 * them without pulling in the schema and Drizzle (#200).
 */
export const ROLES = ['author', 'moderator', 'admin'] as const
export type Role = (typeof ROLES)[number]
