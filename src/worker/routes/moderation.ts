/** Moderator side: queue, decisions, flags, discussion, withdrawals. */
import { Hono } from 'hono'

import type { AppEnv } from '../env'

export const moderationRoutes = new Hono<AppEnv>()
