/**
 * The moderators' message set (crum M13): the canned messages offered with each decision,
 * replacing the external document they copy and paste from today. Ordered by how often each
 * is used; editable, reorderable, and retire-able without losing its history.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, Plus } from 'lucide-react'
import { useState } from 'react'

import { AdminFrame } from '~/components/admin/AdminNav'
import { ErrorNote, Loading } from '~/components/ui'
import { api, apiGet, apiPost } from '~/lib/api-client'

interface Template {
  id: string
  kind: string
  title: string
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
  const [title, setTitle] = useState(initial?.title ?? '')
  const [reason, setReason] = useState(initial?.publicReason ?? '')
  const [body, setBody] = useState(initial?.body ?? '')
  const [err, setErr] = useState<string | null>(null)
  const prefix = initial?.id ?? `new-${kind}`
  const save = async () => {
    try {
      const payload = { kind, title, body, publicReason: publicReason ? reason || null : null }
      if (initial) await api(`/api/admin/templates/${initial.id}`, { method: 'PUT', body: payload })
      else await apiPost('/api/admin/templates', payload)
      onDone()
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    }
  }
  return (
    <div className="border-brand-200 bg-brand-50/40 space-y-3 rounded-md border p-4">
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
        <p className="hint">
          Placeholders: <code>{'{{title}}'}</code> the preprint's title,{' '}
          <code>{'{{authorName}}'}</code> the first author, <code>{'{{url}}'}</code> its address on
          PsyArXiv. Moderators can edit the message before sending.
        </p>
      </div>
      {err ? (
        <p role="alert" className="text-accent-700 text-sm">
          {err}
        </p>
      ) : null}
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
      title="Message set"
      subtitle="The canned messages moderators choose from with each decision. Keep the most-used first."
    >
      <p className="card border-brand-200 bg-brand-50 text-brand-900 mb-6 border-dashed p-4 text-sm">
        Messages marked <strong>From PsyArXiv’s OSF history</strong> are the ones moderators
        actually sent on OSF, with how often. OSF had a single “reject”; it is split here as the
        team asked: fixable problems (contact email, author mismatch, title page) are under{' '}
        <strong>Request revisions</strong>, and final grounds (scope, integrity) under{' '}
        <strong>Reject</strong>. The earlier hand-written defaults are retired where history has
        real messages.
      </p>
      {isLoading ? (
        <Loading />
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
                              className="text-muted hover:bg-brand-50 hover:text-ink rounded p-0.5 disabled:opacity-30"
                              disabled={i === 0}
                              onClick={() => move(list, i, -1)}
                              aria-label={`Move ${t.title} up`}
                            >
                              <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              className="text-muted hover:bg-brand-50 hover:text-ink rounded p-0.5 disabled:opacity-30"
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
                              {!t.active ? (
                                <span className="badge border-line text-muted">retired</span>
                              ) : null}
                              {t.id.startsWith('osf-tpl-') ? (
                                <span className="badge border-brand-200 bg-brand-50 text-brand-700">
                                  From PsyArXiv’s OSF history
                                </span>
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
        </div>
      )}
    </AdminFrame>
  )
}
