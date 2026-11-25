/** The cite box and share links on a preprint page (crum E1). */
import { Check, Copy, Link2, Mail, Quote, Share2 } from 'lucide-react'
import { useState } from 'react'

import { apaAuthors, doiUrl, type PreprintRecord } from '~/lib/catalog'
import { citationDoi } from '~/shared/dois'
import { preprintPath } from '~/shared/preprint-urls'

import { SideCard } from './bits'

function useCopy() {
  const [copied, setCopied] = useState<string | null>(null)
  return {
    copied,
    copy: async (key: string, text: string) => {
      await navigator.clipboard.writeText(text)
      setCopied(key)
      setTimeout(() => setCopied(null), 2000)
    },
  }
}

/** `latest`: the preprint's latest version; an older one exports its own record. */
export function CiteBox({ p, latest }: { p: PreprintRecord; latest?: number }) {
  const { copied, copy } = useCopy()
  const record =
    latest != null && p.version !== latest
      ? `/api/v1/preprints/${p.id}/versions/${p.version}`
      : `/api/v1/preprints/${p.id}`
  const year = p.firstPostedAt?.slice(0, 4) ?? 'n.d.'
  // The latest version cites the base once it is real, an older one its own DOI, or else its page.
  const doi = citationDoi(latest == null || p.version === latest, p.baseDoi, p.doi)
  const link = doi ? doiUrl(doi) : `${window.location.origin}${preprintPath(p.id, p.version)}`
  const apa = `${apaAuthors(p.authors)} (${year}). ${p.title}${/[.?!]$/.test(p.title) ? '' : '.'} PsyArXiv. ${link}`
  return (
    <SideCard title="Cite" icon={<Quote className="text-brand-500 h-4 w-4" aria-hidden="true" />}>
      <p className="text-ink-soft text-xs leading-relaxed">{apa}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => copy('apa', apa)}>
          {copied === 'apa' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          {copied === 'apa' ? 'Copied' : 'Copy APA'}
        </button>
        <a className="btn btn-secondary btn-sm" href={`${record}?format=ris`} download>
          RIS
        </a>
        <a className="btn btn-secondary btn-sm" href={`${record}?format=bibtex`} download>
          BibTeX
        </a>
      </div>
      <a
        className="link text-muted mt-3 inline-block text-xs"
        href={record}
        target="_blank"
        rel="noreferrer"
      >
        API record (JSON)<span className="sr-only"> (opens in a new tab)</span>
      </a>
    </SideCard>
  )
}

/**
 * The link every share button sends (beta feedback #87): the DOI whenever there is one, since it
 * outlives any change of host. The base DOI first, which resolves to the latest version like the
 * work's page; then the shown version's DOI; then the work's page. Only registered, live DOIs
 * reach the record, so a pending or test DOI never goes out.
 */
export function shareUrl(p: Pick<PreprintRecord, 'id' | 'doi' | 'baseDoi'>, origin: string) {
  if (p.baseDoi) return doiUrl(p.baseDoi)
  if (p.doi) return doiUrl(p.doi)
  return `${origin}${preprintPath(p.id)}`
}

export function ShareLinks({ p }: { p: PreprintRecord }) {
  const { copied, copy } = useCopy()
  const url = shareUrl(p, window.location.origin)
  const text = `${p.title}`
  const enc = encodeURIComponent
  const links: [string, string][] = [
    ['Bluesky', `https://bsky.app/intent/compose?text=${enc(`${text} ${url}`)}`],
    ['Mastodon', `https://mastodonshare.com/?text=${enc(text)}&url=${enc(url)}`],
    ['LinkedIn', `https://www.linkedin.com/sharing/share-offsite/?url=${enc(url)}`],
  ]
  return (
    <SideCard title="Share" icon={<Share2 className="text-brand-500 h-4 w-4" aria-hidden="true" />}>
      <div className="flex flex-wrap gap-2">
        {links.map(([name, href]) => (
          <a
            key={name}
            href={href}
            target="_blank"
            rel="noreferrer"
            className="btn btn-secondary btn-sm"
          >
            {name}
          </a>
        ))}
        <a
          className="btn btn-secondary btn-sm"
          href={`mailto:?subject=${enc(text)}&body=${enc(url)}`}
        >
          <Mail className="h-3.5 w-3.5" aria-hidden="true" /> Email
        </a>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => copy('link', url)}
        >
          {copied === 'link' ? (
            <Check className="h-3.5 w-3.5" />
          ) : (
            <Link2 className="h-3.5 w-3.5" />
          )}
          {copied === 'link' ? 'Copied' : 'Copy link'}
        </button>
      </div>
    </SideCard>
  )
}
