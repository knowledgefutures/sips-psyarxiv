/**
 * How a version's DOI is formed. Not settled with SIPS yet, so it is one switch:
 *
 *  - `sibling` (the default): each version gets its own opaque DOI under KF's prefix,
 *    `10.21428/<random>`, and lists every earlier version's DOI as `isVersionOf`. What OSF did
 *    with `_v<n>`, without the pattern in the DOI.
 *  - `child`: the work has a DOI, and each version is minted under it, `<work DOI>/<random>`,
 *    with `isVersionOf` the work. Needs the work's own deposit (one per preprint, carrying the
 *    latest version), which is not built: `loadVersionRecord` returns no `workDoi` yet.
 */
import { KF_PREFIX, type MintTarget } from './doily'

export type VersionDoiScheme = 'sibling' | 'child'

export const VERSION_DOIS: VersionDoiScheme = 'sibling'

export function mintTarget(scheme: VersionDoiScheme, workDoi: string | null): MintTarget {
  if (scheme === 'sibling') return { prefix: KF_PREFIX }
  if (!workDoi) throw new Error('A version DOI under its work needs the work DOI first')
  return { mintUnder: workDoi }
}
