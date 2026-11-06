/**
 * The moderators' message templates (crum M13): the canned messages offered with each decision,
 * replacing the external document they copy and paste from today. Ordered by how often each
 * is used; editable, reorderable, and retire-able without losing its history.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, Plus } from 'lucide-react'
import { useState } from 'react'

import { AdminFrame } from '~/components/admin/AdminNav'
import { Badge } from '~/components/moderation/frame'
import { ErrorNote, Loading, Notice } from '~/components/ui'
import { api, apiGet, apiPost } from '~/lib/api-client'

interface Template {
  id: string
  kind: string
  title: string
  subject: string | null
  publicReason: string | null
  body: string
  position: number
  active: boolean
  usageCount: number
}

const KINDS: { kind: string; label: string; hint: string; publicReason?: boolean }[] = [
  { kind: 'accept', label: 'Accept', hint: 'Sent when a submission is accepted.' },
  { kind: 'revise', label: 'Request revisions', hint: 'The author fixes and resubmits.' },
  { kind: 'reject', label: 'Reject', hint: 'Not in this form; the author may submit again.' },
  { kind: 'decline', label: 'Decline', hint: 'Final; no resubmission.' },
  {
    kind: 'withdraw',
    label: 'Withdraw (moderator)',
    hint: 'A moderator withdraws a published preprint.',
    publicReason: true,
  },
  {
    kind: 'approve_withdrawal',
    label: 'Approve a withdrawal request',
    hint: 'The preprint becomes a tombstone.',
    publicReason: true,
  },
  {
    kind: 'decline_withdrawal',
    label: 'Decline a withdrawal request',
    hint: 'The preprint stays public.',
  },
]

function Editor({
  initial,
  kind,
  publicReason,
  onDone,
}: {
  initial: Template | null
  kind: string
  publicReason: boolean
  onDone: () => void
}) {
  const system = kind === 'system'
  const [title, setTitle] = useState(initial?.title ?? '')
  const [subject, setSubject] = useState(initial?.subject ?? '')
  const [reason, setReason] = useState(initial?.publicReason ?? '')
  const [body, setBody] = useState(initial?.body ?? '')
  const [err, setErr] = useState<string | null>(null)
  const prefix = initial?.id ?? `new-${kind}`
  const save = async () => {
    try {
      const payload = {
        kind,
        title,
        body,
        publicReason: publicReason ? reason || null : null,
        ...(system ? { subject: subject || null } : {}),
      }
      if (initial) await api(`/api/admin/templates/${initial.id}`, { method: 'PUT', body: payload })
      else await apiPost('/api/admin/templates', payload)
      onDone()
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    }
  }
  return (
    <div className="border-brand-200 bg-brand-50/40 space-y-3 rounded-md border p-4">
      {system ? (
        <div>
          <label htmlFor={`${prefix}-subject`} className="label">
            Subject line
          </label>
          <input
            id={`${prefix}-subject`}
            className="input"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
          />
        </div>
      ) : (
        <div>
          <label htmlFor={`${prefix}-title`} className="label">
            Name <span className="text-muted font-normal">(what moderators pick from)</span>
          </label>
          <input
            id={`${prefix}-title`}
            className="input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>
      )}
      {publicReason ? (
        <div>
          <label htmlFor={`${prefix}-reason`} className="label">
            Public reason <span className="text-muted font-normal">(on the tombstone)</span>
          </label>
          <input
            id={`${prefix}-reason`}
            className="input"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>
      ) : null}
      <div>
        <label htmlFor={`${prefix}-body`} className="label">
          Message
        </label>
        <textarea
          id={`${prefix}-body`}
          className="input min-h-48 text-sm leading-relaxed"
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />
        {system ? (
          <p className="hint">
            Placeholders: <code>{'{{title}}'}</code> the preprint&apos;s title,{' '}
            <code>{'{{submitterName}}'}</code> the submitting author,{' '}
            <code>{'{{recipientName}}'}</code> the person receiving it, <code>{'{{email}}'}</code>{' '}
            their address (invitations), <code>{'{{version}}'}</code> the version number,{' '}
            <code>{'{{reason}}'}</code> the withdrawal reason. A link to the relevant page is added
            below the message. The two invitations (beta tester, moderator) are sent by KF Auth with
            a one-click sign-in link: put <code>{'{{invitation_url}}'}</code> on a line of its own
            where the link should go, or leave it out and KF adds an &ldquo;Accept invitation&rdquo;
            button at the end. The other messages are recorded in the Email log until real email is
            switched on.
          </p>
        ) : (
          <p className="hint">
            Placeholders: <code>{'{{title}}'}</code> the preprint&apos;s title,{' '}
            <code>{'{{authorName}}'}</code> the first author, <code>{'{{url}}'}</code> its address
            on PsyArXiv, <code>{'{{checks}}'}</code> the messages of the checks the moderator marked
            as problems (without it, they go after the greeting; edit them under Moderation checks).
            Moderators can edit the message before sending.
          </p>
        )}
      </div>
      {err ? <Notice tone="error">{err}</Notice> : null}
      <div className="flex gap-2">
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={save}
          disabled={!title.trim() || !body.trim()}
        >
          Save
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onDone}>
          Cancel
        </button>
      </div>
    </div>
  )
}

/**
 * The emails the site sends by itself. A fixed set (the code sends each by id), so they can be
 * edited and retired but not added or reordered; a retired one falls back to built-in text.
 */
function SystemEmails({
  list,
  editing,
  setEditing,
  refresh,
}: {
  list: Template[]
  editing: string | null
  setEditing: (id: string | null) => void
  refresh: () => void
}) {
  return (
    <section aria-labelledby="kind-system">
      <h2 id="kind-system" className="text-xl">
        Sent automatically
      </h2>
      <p className="text-muted mb-2 text-sm">
        Confirmations and notices the site sends without a moderator. The set follows OSF&apos;s
        preprint notifications, reworded for PsyArXiv. Retiring one restores the built-in wording.
      </p>
      <ul className="space-y-2">
        {list.map((t) => (
          <li key={t.id}>
            {editing === t.id ? (
              <Editor initial={t} kind="system" publicReason={false} onDone={refresh} />
            ) : (
              <div className={`card flex items-start gap-3 p-3 ${t.active ? '' : 'opacity-60'}`}>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span className="text-ink font-medium">{t.title}</span>
                    {!t.active ? <Badge>Built-in wording</Badge> : null}
                  </div>
                  {t.subject ? (
                    <div className="text-ink-soft text-xs">Subject: {t.subject}</div>
                  ) : null}
                  <p className="text-ink-soft mt-1 line-clamp-2 text-sm">{t.body}</p>
                </div>
                <div className="flex shrink-0 gap-1">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setEditing(t.id)}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={async () => {
                      await api(`/api/admin/templates/${t.id}`, {
                        method: 'PUT',
                        body: { active: !t.active },
                      })
                      refresh()
                    }}
                  >
                    {t.active ? 'Retire' : 'Restore'}
                  </button>
                </div>
              </div>
            )}
          </li>
        ))}
        {!list.length ? (
          <li className="text-muted text-sm">
            None yet. Apply the latest database migration to add them.
          </li>
        ) : null}
      </ul>
    </section>
  )
}

export default function Messages() {
  const qc = useQueryClient()
  const { data, isLoading, error } = useQuery({
    queryKey: ['admin-templates'],
    queryFn: () => apiGet<{ templates: Template[] }>('/api/admin/templates'),
  })
  const [editing, setEditing] = useState<string | null>(null)
  const refresh = () => {
    setEditing(null)
    void qc.invalidateQueries({ queryKey: ['admin-templates'] })
    void qc.invalidateQueries({ queryKey: ['templates'] })
  }

  const move = async (list: Template[], i: number, dir: -1 | 1) => {
    const next = [...list]
    const j = i + dir
    if (j < 0 || j >= next.length) return
    ;[next[i], next[j]] = [next[j]!, next[i]!]
    await apiPost('/api/admin/templates/reorder', { ids: next.map((t) => t.id) })
    refresh()
  }

  return (
    <AdminFrame
      title="Message templates"
      subtitle="The messages moderators choose from with each decision, and the emails the site sends automatically."
    >
      <Notice tone="info" className="mb-6" title="From PsyArXiv’s OSF history">
        These are the messages moderators sent on OSF, with the number of times each was used. OSF
        had a single “reject” outcome; at the team’s request it is divided here. Fixable problems
        (contact email, author mismatch, title page) are under <strong>Request revisions</strong>,
        and final grounds (scope, integrity) are under <strong>Reject</strong>. The earlier default
        messages are retired where the OSF history provides equivalents.
      </Notice>
      {isLoading ? (
        <Loading label="Loading the message templates" rows={5} />
      ) : error || !data ? (
        <ErrorNote error={error ?? 'No data'} />
      ) : (
        <div className="space-y-8">
          {KINDS.map((k) => {
            const list = data.templates
              .filter((t) => t.kind === k.kind)
              .sort((a, b) => Number(b.active) - Number(a.active) || a.position - b.position)
            return (
              <section key={k.kind} aria-labelledby={`kind-${k.kind}`}>
                <div className="mb-2 flex items-end justify-between gap-3">
                  <div>
                    <h2 id={`kind-${k.kind}`} className="text-xl">
                      {k.label}
                    </h2>
                    <p className="text-muted text-sm">{k.hint}</p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setEditing(`new-${k.kind}`)}
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add
                  </button>
                </div>
                <ul className="space-y-2">
                  {editing === `new-${k.kind}` ? (
                    <li>
                      <Editor
                        initial={null}
                        kind={k.kind}
                        publicReason={!!k.publicReason}
                        onDone={refresh}
                      />
                    </li>
                  ) : null}
                  {list.map((t, i) => (
                    <li key={t.id}>
                      {editing === t.id ? (
                        <Editor
                          initial={t}
                          kind={k.kind}
                          publicReason={!!k.publicReason}
                          onDone={refresh}
                        />
                      ) : (
                        <div
                          className={`card flex items-start gap-3 p-3 ${t.active ? '' : 'opacity-60'}`}
                        >
                          <div className="flex flex-col">
                            <button
                              type="button"
                              className="icon-btn"
                              disabled={i === 0}
                              onClick={() => move(list, i, -1)}
                              aria-label={`Move ${t.title} up`}
                            >
                              <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              className="icon-btn"
                              disabled={i === list.length - 1}
                              onClick={() => move(list, i, 1)}
                              aria-label={`Move ${t.title} down`}
                            >
                              <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-baseline gap-2">
                              <span className="text-ink font-medium">{t.title}</span>
                              {!t.active ? <Badge>Retired</Badge> : null}
                              {t.id.startsWith('osf-tpl-') ? (
                                <Badge tone="brand">From PsyArXiv’s OSF history</Badge>
                              ) : null}
                              <span className="text-muted text-xs">
                                used {t.usageCount.toLocaleString('en')}×
                                {t.id.startsWith('osf-tpl-') ? ' on OSF' : ''}
                              </span>
                            </div>
                            {t.publicReason ? (
                              <div className="text-ink-soft text-xs">
                                Public: “{t.publicReason}”
                              </div>
                            ) : null}
                            <p className="text-ink-soft mt-1 line-clamp-2 text-sm">{t.body}</p>
                          </div>
                          <div className="flex shrink-0 gap-1">
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => setEditing(t.id)}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={async () => {
                                await api(`/api/admin/templates/${t.id}`, {
                                  method: 'PUT',
                                  body: { active: !t.active },
                                })
                                refresh()
                              }}
                            >
                              {t.active ? 'Retire' : 'Restore'}
                            </button>
                          </div>
                        </div>
                      )}
                    </li>
                  ))}
                  {!list.length && editing !== `new-${k.kind}` ? (
                    <li className="text-muted text-sm">No messages yet.</li>
                  ) : null}
                </ul>
              </section>
            )
          })}
          <SystemEmails
            list={data.templates
              .filter((t) => t.kind === 'system')
              .sort((a, b) => a.position - b.position)}
            editing={editing}
            setEditing={setEditing}
            refresh={refresh}
          />
        </div>
      )}
    </AdminFrame>
  )
}
