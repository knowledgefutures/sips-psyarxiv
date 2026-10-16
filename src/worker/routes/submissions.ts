/** Author side: drafts, files, submit, versions, withdrawal requests. */
import { Hono } from 'hono'

import type { AppEnv } from '../env'

export const submissionRoutes = new Hono<AppEnv>()
