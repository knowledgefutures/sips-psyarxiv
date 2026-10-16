/** Admin: people, message set, taxonomy, email log, data. */
import { Hono } from 'hono'

import type { AppEnv } from '../env'

export const adminRoutes = new Hono<AppEnv>()
