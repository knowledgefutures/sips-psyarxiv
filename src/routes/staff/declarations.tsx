/**
 * The declarations submitters confirm before submitting (beta feedback #195). Saving adds a
 * version of the wording, which is then the one asked; earlier versions stay listed, since each
 * submission records the version it confirmed.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'

import { AdminFrame } from '~/components/admin/AdminNav'
import { ErrorNote, formatDate, Loading, Notice } from '~/components/ui'
import { apiGet, apiPost } from '~/lib/api-client'
import { MAX_STATEMENTS, type DeclarationSet } from '~/shared/declarations'

function Editor({ initial, onDone }: { initial: string[]; onDone: () => void }) {
  const [list, setList] = useState(initial)
  const [err, setErr] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const set = (i: number, v: string) => setList(list.map((s, j) => (j === i ? v : s)))
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir
    if (j < 0 || j >= list.length) return
    const next = [...list]
    ;[next[i], next[j]] = [next[j]!, next[i]!]
    setList(next)
  }
  const save = async () => {
    setSaving(true)
    try {
      await apiPost('/api/admin/declarations', { statements: list })
      onDone()
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }
  const filled = list.filter((s) => s.trim())
  return (
    <div className="border-brand-200 bg-brand-50/40 space-y-3 rounded-md border p-4">
      <ol className="space-y-3">
        {list.map((s, i) => (
          <li key={i} className="flex items-start gap-2">
            <div className="flex w-6 flex-col pt-6">
              <button
                type="button"
                className="icon-btn"
                disabled={i === 0}
                onClick={() => move(i, -1)}
                aria-label={`Move statement ${i + 1} up`}
              >
                <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                className="icon-btn"
                disabled={i === list.length - 1}
                onClick={() => move(i, 1)}
                aria-label={`Move statement ${i + 1} down`}
              >
                <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
            <div className="min-w-0 flex-1">
              <label htmlFor={`declaration-${i}`} className="label">
                Statement {i + 1}
              </label>
              <textarea
                id={`declaration-${i}`}
                className="input min-h-16 text-sm leading-relaxed"
                value={s}
                onChange={(e) => set(i, e.target.value)}
              />
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm mt-6"
              disabled={list.length === 1}
              onClick={() => setList(list.filter((_, j) => j !== i))}
              aria-label={`Remove statement ${i + 1}`}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ol>
      {list.length < MAX_STATEMENTS ? (
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => setList([...list, ''])}
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add a statement
        </button>
      ) : null}
      <p className="hint">
        Saving makes a new version, asked of every submission from then on. Submissions already sent
        keep the version they confirmed.
      </p>
      {err ? <Notice tone="error">{err}</Notice> : null}
      <div className="flex gap-2">
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={save}
          disabled={!filled.length || saving}
        >
          {saving ? 'Saving…' : 'Save as a new version'}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onDone}>
          Cancel
        </button>
      </div>
    </div>
  )
}

export default function Declarations() {
  const qc = useQueryClient()
  const { data, isLoading, error } = useQuery({
    queryKey: ['admin-declarations'],
    queryFn: () => apiGet<{ versions: DeclarationSet[] }>('/api/admin/declarations'),
  })
  const [editing, setEditing] = useState(false)
  const current = data?.versions[0]
  const done = () => {
    setEditing(false)
    void qc.invalidateQueries({ queryKey: ['admin-declarations'] })
    void qc.invalidateQueries({ queryKey: ['declarations'] })
  }

  return (
    <AdminFrame
      title="Declarations"
      actions={
        current && !editing ? (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setEditing(true)}
          >
            Edit the wording
          </button>
        ) : null
      }
    >
      {isLoading ? (
        <Loading label="Loading the declarations" rows={5} />
      ) : error || !data ? (
        <ErrorNote error={error ?? 'No data'} />
      ) : (
        <div className="space-y-6">
          {editing && current ? <Editor initial={current.statements} onDone={done} /> : null}
          {data.versions.map((v, i) => (
            <section key={v.id} className={`card p-4 ${i ? 'opacity-70' : ''}`}>
              <h2 className="text-ink text-base font-semibold">
                Version {v.version}
                {i === 0 ? ' (asked now)' : ''}
              </h2>
              <p className="text-muted text-xs">
                {formatDate(v.createdAt, true)}
                {v.createdByName ? ` · ${v.createdByName}` : ''}
              </p>
              <ol className="text-ink-soft mt-2 list-decimal space-y-1 pl-5 text-sm">
                {v.statements.map((s, j) => (
                  <li key={j}>{s}</li>
                ))}
              </ol>
            </section>
          ))}
        </div>
      )}
    </AdminFrame>
  )
}
