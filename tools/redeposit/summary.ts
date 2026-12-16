/** The plan in figures, as Markdown: what would be sent, what waits and why, what changes. */
import type { PlanItem, PlanResult } from './plan'

const HOLD_LABELS: Record<string, string> = {
  crossref_move: 'Crossref has to move them to SIPS first',
  never_send: "another service's work, never sent from here",
  withdrawn: 'withdrawn here (open with Travis)',
  no_page: 'no page on PsyArXiv (open)',
  unknown_url: 'URL is not a page of its own preprint',
  url_mismatch: 'a `_v<n>` DOI pointing at another version',
  not_registered: 'never registered at Crossref',
  lossy: "the import couldn't map all of COS's record",
  already_registered: 'planned as new, but doi.org already knows it',
  not_osf_era: 'not an OSF-era DOI',
  psyarxiv_sends_it: "PsyArXiv's own sweep sends it",
}

const CHANGE_LABELS: Record<string, string> = {
  new_doi: "never registered: PsyArXiv's full record, registered now",
  url: 'URL to psyarxiv.org',
  version: 'version number',
  item_number: "COS's item number (missing from Crossref's JSON)",
  title: 'title',
  abstract: 'abstract',
  license: 'license added',
  links_added: 'links to other versions added',
  links_dropped: "version links dropped (target doesn't exist)",
  journal: 'journal article added',
  orcid: 'ORCIDs added',
  full_record: "PsyArXiv's full record (stripped by mistake)",
}

const FLAG_LABELS: Record<string, string> = {
  journal_missing:
    "journal article DOI doesn't exist at Crossref (link left out; fix it on PsyArXiv)",
  orcid_conflict: 'an author has a different ORCID at Crossref (Crossref kept)',
  orcid_unmatched: "a verified ORCID matched no author in Crossref's list (left out)",
  journal_conflict: 'journal article differs (Crossref kept)',
  abstract_kept: "no abstract here, Crossref's kept",
  base_without_versions: 'a base with no version DOI to list',
  author_count_differs:
    "Crossref and PsyArXiv list a different number of authors (Crossref's kept)",
}

export function summarize(r: PlanResult): string {
  const n = (x: number) => x.toLocaleString('en-US')
  const count = (items: PlanItem[], key: (i: PlanItem) => string[]) => {
    const c = new Map<string, { n: number; examples: string[] }>()
    for (const i of items) {
      for (const k of key(i)) {
        const e = c.get(k) ?? { n: 0, examples: [] }
        e.n++
        if (e.examples.length < 3) e.examples.push(i.doi)
        c.set(k, e)
      }
    }
    return [...c].sort((a, b) => b[1].n - a[1].n)
  }
  const table = (
    title: string,
    rows: [string, { n: number; examples: string[] }][],
    labels: Record<string, string>,
  ) => [
    `| ${title} | DOIs | For example |`,
    '|---|--:|---|',
    ...rows.map(
      ([k, v]) =>
        `| ${labels[k] ?? k} | ${n(v.n)} | ${v.examples.map((d) => `\`${d}\``).join(', ')} |`,
    ),
  ]
  const send = r.items.filter((i) => i.outcome === 'send')
  const hold = r.items.filter((i) => i.outcome === 'hold')
  const skip = r.items.filter((i) => i.outcome === 'skip')
  const roles = count(send, (i) => [i.role === 'base' ? 'base' : i.role === 'v1' ? 'v1' : 'v2+'])
  const fixStates = new Map<string, number>()
  for (const f of r.versionDoiFixes) fixStates.set(f.state, (fixStates.get(f.state) ?? 0) + 1)
  return [
    `**${n(send.length)}** to send, **${n(hold.length)}** held, ${n(skip.length)} skipped, of ${n(r.items.length)}.`,
    '',
    `Sent as: ${roles.map(([k, v]) => `${k} ${n(v.n)}`).join(', ')}. No new bases or \`_v1\`s are minted.`,
    '',
    ...table(
      'What changes',
      count(send, (i) => i.changes),
      CHANGE_LABELS,
    ),
    '',
    ...table(
      'To look at (sent anyway)',
      count(send, (i) => i.flags),
      FLAG_LABELS,
    ),
    '',
    ...table(
      'Held',
      count(hold, (i) => [i.reason ?? '']),
      HOLD_LABELS,
    ),
    '',
    ...table(
      'Skipped',
      count(skip, (i) => [i.reason ?? '']),
      HOLD_LABELS,
    ),
    '',
    `**Version pages showing another DOI than their own \`_v<n>\`:** ${n(r.versionDoiFixes.length)} (${[...fixStates].map(([k, v]) => `${k} ${n(v)}`).join(', ')}).`,
    '',
  ].join('\n')
}
