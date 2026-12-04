/**
 * The runtime's refusal to settle a promise for a request other than the one that made it
 * ("created by a request that has since ended"), met by work shared across requests in an
 * isolate: the cache's shared computations (cache.ts) and the storage client's credential
 * refresh (storage.ts).
 */
export function endedRequest(err: unknown): boolean {
  return err instanceof Error && /request that has since ended|can never settle/i.test(err.message)
}
