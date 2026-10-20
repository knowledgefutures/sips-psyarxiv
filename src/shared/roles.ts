/**
 * Roles as a ladder. Shared by the Worker and the SPA so a button and the endpoint behind it
 * can never disagree about who may press it.
 *
 * `author` is anyone signed in: reading needs no account, and every account may submit.
 * `moderator` works the queue and withdrawals. `admin` adds people, the message templates, the
 * subject taxonomy, data and the style tool.
 */
import { type Role, ROLES } from '~/db/schema'

export type { Role }
export { ROLES }

const RANK: Record<Role, number> = {
  author: 0,
  moderator: 1,
  admin: 2,
}

export function rank(role: Role): number {
  return RANK[role] ?? 0
}

/** `atLeast(user.role, 'moderator')` — always this, never `role === 'moderator'`. */
export function atLeast(role: Role | undefined, min: Role): boolean {
  return role != null && rank(role) >= rank(min)
}

export const isModerator = (role: Role | undefined) => atLeast(role, 'moderator')
export const isAdmin = (role: Role | undefined) => atLeast(role, 'admin')

export const ROLE_LABELS: Record<Role, string> = {
  author: 'Author',
  moderator: 'Moderator',
  admin: 'Admin',
}
