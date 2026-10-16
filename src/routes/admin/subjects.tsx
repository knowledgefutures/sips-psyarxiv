/**
 * The subject taxonomy, under PsyArXiv's own control (crum S7: today it's bepress-derived and
 * fixed). Rename, add, reorder and retire terms. A retired term stays on the preprints that use
 * it but is no longer offered to authors. Renaming re-indexes search for affected preprints.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, ChevronRight, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'

import { AdminFrame } from '~/components/admin/AdminNav'
import { ErrorNote, Loading } from '~/components/ui'
import { api, apiGet, apiPost } from '~/lib/api-client'

interface Subject {
  id: string
  name: string
  parentId: string | null
  depth: number
  position: number
  active: boolean
  count: number
}

function NameForm({
  initial,
  label,
  onSave,
  onCancel,
}: {
  initial: string
  label: string
  onSave: (name: string) => Promise<void>
  onCancel: () => void
}) {
  const [name, setName] = useState(initial)
  const [busy, setBusy] = useState(false)
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        try {
          await onSave(name.trim())
        } finally {
          setBusy(false)
        }
      }}
    >
      <label className="sr-only" htmlFor={`name-${label}`}>
        {label}
      </label>
      <input
        id={`name-${label}`}
        autoFocus
        className="input py-1 text-sm"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <button className="btn btn-primary btn-sm" disabled={busy || !name.trim()}>
        Save
      </button>
      <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>
        Cancel
      </button>
    </form>
  )
}

export default function Subjects() {
  const qc = useQueryClient()
  const { data, isLoading, error } = useQuery({
    queryKey: ['admin-subjects'],
    queryFn: () => apiGet<{ subjects: Subject[] }>('/api/admin/subjects'),
  })
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [editing, setEditing] = useState<string | null>(null)
  const [adding, setAdding] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)

  const children = useMemo(() => {
    const m = new Map<string | null, Subject[]>()
    for (const s of data?.subjects ?? []) {
      const list = m.get(s.parentId) ?? []
      list.push(s)
      m.set(s.parentId, list)
    }
    for (const list of m.values())
      list.sort((a, b) => a.position - b.position || a.name.localeCompare(b.name))
    return m
  }, [data])

  const refresh = () => void qc.invalidateQueries({ queryKey: ['admin-subjects'] })

  const move = async (siblings: Subject[], i: number, dir: -1 | 1) => {
    const next = [...siblings]
    const j = i + dir
    if (j < 0 || j >= next.length) return
    ;[next[i], next[j]] = [next[j]!, next[i]!]
    await apiPost('/api/admin/subjects/reorder', { ids: next.map((s) => s.id) })
    refresh()
  }

  const renderLevel = (parentId: string | null, depth: number) => {
    const list = children.get(parentId) ?? []
    return (
      <ul className={depth ? 'border-line ml-6 border-l pl-3' : ''}>
        {list.map((s, i) => {
          const kids = children.get(s.id) ?? []
          const isOpen = open.has(s.id)
          return (
            <li key={s.id} className="py-0.5">
              <div
                className={`group hover:bg-brand-50 flex flex-wrap items-center gap-2 rounded-md px-2 py-1 ${s.active ? '' : 'opacity-60'}`}
              >
                <button
                  type="button"
                  aria-expanded={kids.length ? isOpen : undefined}
                  aria-label={
                    kids.length ? `${isOpen ? 'Collapse' : 'Expand'} ${s.name}` : undefined
                  }
                  disabled={!kids.length}
                  onClick={() => {
                    const n = new Set(open)
                    if (isOpen) n.delete(s.id)
                    else n.add(s.id)
                    setOpen(n)
                  }}
                  className="text-muted w-4 disabled:invisible"
                >
                  <ChevronRight
                    className={`h-4 w-4 transition ${isOpen ? 'rotate-90' : ''}`}
                    aria-hidden="true"
                  />
                </button>
                {editing === s.id ? (
                  <NameForm
                    initial={s.name}
                    label={`Rename ${s.name}`}
                    onCancel={() => setEditing(null)}
                    onSave={async (name) => {
                      const r = await api<{ reindexed: number }>(`/api/admin/subjects/${s.id}`, {
                        method: 'PATCH',
                        body: { name },
                      })
                      setMsg(
                        `Renamed to “${name}”. ${r.reindexed} preprint${r.reindexed === 1 ? '' : 's'} re-indexed for search.`,
                      )
                      setEditing(null)
                      refresh()
                    }}
                  />
                ) : (
                  <>
                    <span className="text-ink font-medium">{s.name}</span>
                    <span className="text-muted text-xs tabular-nums">
                      {s.count.toLocaleString()}
                    </span>
                    {!s.active ? (
                      <span className="badge border-line text-muted">retired</span>
                    ) : null}
                    <span className="ml-auto flex gap-1 opacity-70 group-focus-within:opacity-100 group-hover:opacity-100">
                      <button
                        type="button"
                        className="text-muted hover:text-ink rounded p-1 disabled:opacity-30"
                        disabled={i === 0}
                        onClick={() => move(list, i, -1)}
                        aria-label={`Move ${s.name} up`}
                      >
                        <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="text-muted hover:text-ink rounded p-1 disabled:opacity-30"
                        disabled={i === list.length - 1}
                        onClick={() => move(list, i, 1)}
                        aria-label={`Move ${s.name} down`}
                      >
                        <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => setEditing(s.id)}
                      >
                        Rename
                      </button>
                      {depth < 2 ? (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => {
                            setAdding(s.id)
                            setOpen(new Set(open).add(s.id))
                          }}
                        >
                          Add child
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={async () => {
                          await api(`/api/admin/subjects/${s.id}`, {
                            method: 'PATCH',
                            body: { active: !s.active },
                          })
                          refresh()
                        }}
                      >
                        {s.active ? 'Retire' : 'Restore'}
                      </button>
                    </span>
                  </>
                )}
              </div>
              {adding === s.id ? (
                <div className="ml-12 py-1">
                  <NameForm
                    initial=""
                    label={`New subject under ${s.name}`}
                    onCancel={() => setAdding(null)}
                    onSave={async (name) => {
                      await apiPost('/api/admin/subjects', { name, parentId: s.id })
                      setAdding(null)
                      refresh()
                    }}
                  />
                </div>
              ) : null}
              {isOpen && kids.length ? renderLevel(s.id, depth + 1) : null}
            </li>
          )
        })}
      </ul>
    )
  }

  return (
    <AdminFrame
      title="Subjects"
      subtitle="The taxonomy authors choose from and readers browse by. Retired subjects stay on existing preprints."
      actions={
        <button type="button" className="btn btn-secondary" onClick={() => setAdding('root')}>
          <Plus className="h-4 w-4" aria-hidden="true" /> Add top-level subject
        </button>
      }
    >
      {msg ? (
        <p role="status" className="mb-4 text-sm text-emerald-800">
          {msg}
        </p>
      ) : null}
      {adding === 'root' ? (
        <div className="mb-4">
          <NameForm
            initial=""
            label="New top-level subject"
            onCancel={() => setAdding(null)}
            onSave={async (name) => {
              await apiPost('/api/admin/subjects', { name, parentId: null })
              setAdding(null)
              refresh()
            }}
          />
        </div>
      ) : null}
      {isLoading ? (
        <Loading />
      ) : error ? (
        <ErrorNote error={error} />
      ) : (
        <div className="card p-3">{renderLevel(null, 0)}</div>
      )}
    </AdminFrame>
  )
}
