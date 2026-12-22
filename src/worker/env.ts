import type { Context } from 'hono'

import type * as schema from '~/db/schema'

export type UserRow = typeof schema.users.$inferSelect

/**
 * `wrangler types` types every `vars` entry as the literal string in wrangler.jsonc, which is
 * wrong for local dev (`.dev.vars` overrides them). Widen them back to `string`.
 */
type Widen<T> = { [K in keyof T]: T[K] extends string ? string : T[K] }

/**
 * The bindings as the Worker sees them: the generated ones, widened, plus the secrets.
 * Secrets are absent from wrangler.jsonc — `.dev.vars` locally, the environment's sops file
 * when the console deploys — so this is the one list to check a deploy against.
 */
export type WorkerEnv = Widen<Env> & {
  /** OAuth client secret for `sips_psyarxiv` in the KF console. */
  OIDC_CLIENT_SECRET: string
  /** Signs this app's session cookies and magic-link tokens. */
  SESSION_SECRET: string
  /**
   * kf/doily@1: Doily with this environment's instance and secret in it, and what its deposit
   * events are signed with. Without the first, version DOIs wait (src/worker/dois/).
   */
  KF_DOILY_URL?: string
  KF_DOILY_WEBHOOK_SECRET?: string
  /** Cloudflare Turnstile on submit: both set, or neither. */
  TURNSTILE_SITE_KEY?: string
  TURNSTILE_SECRET_KEY?: string
  /** A `/read-public` token of KF's ORCID client (orcid-api.ts); without it, lookups are anonymous. */
  ORCID_READ_TOKEN?: string
  /**
   * The feedback relay (feedback.ts). Staging: production's address, where its Feedback button
   * files notes. Production: staging's address, the one place it collects relayed notes from.
   */
  FEEDBACK_RELAY_URL?: string
  FEEDBACK_RELAY_FROM?: string
  /** From the console (kf/storage@1): the file store. Unset under plain `pnpm dev`. */
  KF_STORAGE_URL?: string
  /** From the console (kf/gauge@1): signed server-side events, downloads among them. */
  KF_GAUGE_URL?: string
  /** From the console (kf/whistle@1): read by `whistle()` in index.ts. */
  KF_WHISTLE_URL?: string
  KF_WHISTLE_PROJECT?: string
  KF_WHISTLE_ENVIRONMENT?: string
}

/**
 * What the signed session cookie carries. Identity, not authorization, and nothing else: a
 * cookie past 4 KB is silently dropped (see completeLogin in auth.ts).
 */
export interface SessionUser {
  sub: string
  email: string
  name: string
  /** Avatar URL from KF's `picture` claim, when the account has one. */
  image?: string | null
  /**
   * KF Auth's `email_verified` claim. An ORCID sign-in can bring an address ORCID never
   * verified, so an existing row is adopted by email, and the bootstrap admin list honored,
   * only when this is true.
   */
  emailVerified?: boolean
  /**
   * KF Auth's `given_name` and `family_name`: the parts it stored, or null when it has none.
   * Absent in cookies from before they were read, which leave the row as
   * it is.
   */
  givenName?: string | null
  familyName?: string | null
}

/**
 * Hono environment for every route and helper.
 *
 * `session` is who the cookie says you are; `user` is the row we hold for them, and the only
 * place a role comes from. A claim in a token must never be able to make someone a moderator.
 */
export interface AppEnv {
  Bindings: WorkerEnv
  Variables: {
    session: SessionUser
    user: UserRow
    /** The admin viewing as `user`, read only (src/worker/view-as.ts). */
    viewer?: UserRow
  }
}

export type AppContext = Context<AppEnv>
