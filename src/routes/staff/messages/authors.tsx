/**
 * Emails to authors: each email an author can receive, when it goes, who gets it, and its
 * current words, on one printable page, so the moderation messages can be written to fit them.
 * The list is src/shared/author-emails.ts; the words are the live templates.
 */
import { useQuery } from '@tanstack/react-query'
import { Printer } from 'lucide-react'
import { Link } from 'react-router'

import { AdminFrame } from '~/components/admin/AdminNav'
import { ErrorNote, Loading } from '~/components/ui'
import { apiGet } from '~/lib/api-client'
import { AUTHOR_EMAILS, type AuthorEmail } from '~/shared/author-emails'

interface Template {
  id: string
  kind: string
  title: string
  subject: string | null
  publicReason: string | null
  body: string
  position: number
  active: boolean
}

function Words({ e, templates }: { e: AuthorEmail; templates: Template[] }) {
  if (e.system) {
    const t = templates.find((x) => x.id === e.system)
    if (!t) return <p className="text-muted text-sm">No template with this id.</p>
    return (
      <div className="text-sm">
        <div>
          <span className="text-muted">Subject:</span> {t.subject}
        </div>
        {!t.active ? (
          <p className="text-muted">Retired: the built-in wording is sent instead.</p>
        ) : null}
        <p className="mt-1 whitespace-pre-wrap">{t.body}</p>
      </div>
    )
  }
  const subject = (
    <div className="text-sm">
      <span className="text-muted">Subject:</span> {e.subject}
    </div>
  )
  if (!e.kind) {
    return (
      <>
        {subject}
        <p className="text-muted text-sm">Written by the moderator each time.</p>
      </>
    )
  }
  const options = templates
    .filter((t) => t.kind === e.kind && t.active)
    .sort((a, b) => a.position - b.position)
  return (
    <>
      {subject}
      <p className="text-muted text-sm">
        The moderator picks one of these {options.length} messages and may edit it before sending.
      </p>
      <ol className="mt-2 space-y-3 text-sm">
        {options.map((t) => (
          <li key={t.id} className="border-line border-l-2 pl-3">
            <div className="font-medium">{t.title}</div>
            {t.publicReason ? (
              <div className="text-muted">Public reason: “{t.publicReason}”</div>
            ) : null}
            <p className="mt-1 whitespace-pre-wrap">{t.body}</p>
          </li>
        ))}
      </ol>
      {e.addendum ? (
        <p className="mt-3 text-sm">
          <span className="text-muted">Added after the message and the link, always:</span>{' '}
          {e.addendum}
        </p>
      ) : null}
    </>
  )
}

export default function EmailsToAuthors() {
  const { data, isLoading, error } = useQuery({
    queryKey: ['admin-templates'],
    queryFn: () => apiGet<{ templates: Template[] }>('/api/admin/templates'),
  })
  return (
    <AdminFrame
      title="Emails to authors"
      actions={
        <div className="flex gap-2 print:hidden">
          <Link to="/staff/messages" className="btn btn-ghost btn-sm">
            Message templates
          </Link>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => window.print()}>
            <Printer className="h-3.5 w-3.5" aria-hidden="true" /> Print
          </button>
        </div>
      }
    >
      {isLoading ? (
        <Loading label="Loading the emails" rows={5} />
      ) : error || !data ? (
        <ErrorNote error={error ?? 'No data'} />
      ) : (
        <ol className="space-y-4">
          {AUTHOR_EMAILS.map((e, i) => (
            <li key={e.key} className="card break-inside-avoid p-4">
              <h2 className="text-lg">
                {i + 1}. {e.name}
              </h2>
              <dl className="mt-1 mb-3 grid grid-cols-[auto_1fr] gap-x-3 text-sm">
                <dt className="text-muted">When</dt>
                <dd>{e.when}</dd>
                <dt className="text-muted">To</dt>
                <dd>{e.to}</dd>
              </dl>
              <Words e={e} templates={data.templates} />
            </li>
          ))}
        </ol>
      )}
    </AdminFrame>
  )
}
