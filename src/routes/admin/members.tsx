/**
 * SIPS's member institutions, listed on /about. Admins add, rename, reorder, and remove them
 * here as members join or leave, so the list never waits on a code change.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, Plus } from 'lucide-react'
import { useState } from 'react'

import { AdminFrame } from '~/components/admin/AdminNav'
import { ErrorNote, Loading } from '~/components/ui'
import { api, apiGet, apiPost } from '~/lib/api-client'

interface Member {
  id: string
  name: string
  url: string | null
  position: number
}

const KEY = ['admin-members']

function MemberForm({
  initial,
  idPrefix,
  submitLabel,
  onSave,
  onCancel,
}: {
  initial: { name: string; url: string }
  idPrefix: string
  submitLabel: string
  onSave: (v: { name: string; url: string }) => Promise<void>
  onCancel: () => void
}) {
  const [name, setName] = useState(initial.name)
  const [url, setUrl] = useState(initial.url)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        setError(null)
        try {
          await onSave({ name: name.trim(), url: url.trim() })
        } catch (err) {
          setError(err)
        } finally {
          setBusy(false)
        }
      }}
    >
      <div className="min-w-56 flex-1">
        <label className="label" htmlFor={`${idPrefix}-name`}>
          Name
        </label>
        <input
          id={`${idPrefix}-name`}
          autoFocus
          className="input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
        />
      </div>
      <div className="min-w-56 flex-1">
        <label className="label" htmlFor={`${idPrefix}-url`}>
          Website (optional)
        </label>
        <input
          id={`${idPrefix}-url`}
          type="url"
          className="input"
          placeholder="https://"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
      </div>
      <div className="flex gap-2">
        <button className="btn btn-primary" disabled={busy || !name.trim()}>
          {busy ? 'Saving…' : submitLabel}
        </button>
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          Cancel
        </button>
      </div>
      {error ? (
        <div className="w-full">
          <ErrorNote error={error} />
        </div>
      ) : null}
    </form>
  )
}

export default function Members() {
  const qc = useQueryClient()
  const { data, isLoading, error } = useQuery({
    queryKey: KEY,
    queryFn: () => apiGet<{ members: Member[] }>('/api/admin/members'),
  })
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)
  const refresh = () => void qc.invalidateQueries({ queryKey: KEY })
  const list = data?.members ?? []

  const move = async (i: number, dir: -1 | 1) => {
    const j = i + dir
    if (j < 0 || j >= list.length) return
    const next = [...list]
    ;[next[i], next[j]] = [next[j]!, next[i]!]
    await apiPost('/api/admin/members/reorder', { ids: next.map((m) => m.id) })
    refresh()
  }

  return (
    <AdminFrame
      title="Member institutions"
      subtitle="Listed on the About page, in this order. Changes show there right away."
      actions={
        <button type="button" className="btn btn-secondary" onClick={() => setAdding(true)}>
          <Plus className="h-4 w-4" aria-hidden="true" /> Add an institution
        </button>
      }
    >
      {adding ? (
        <div className="card mb-4 p-4">
          <h2 className="mb-3 text-lg">New member institution</h2>
          <MemberForm
            idPrefix="new-member"
            initial={{ name: '', url: '' }}
            submitLabel="Add"
            onCancel={() => setAdding(false)}
            onSave={async (v) => {
              await apiPost('/api/admin/members', v)
              setAdding(false)
              refresh()
            }}
          />
        </div>
      ) : null}
      {isLoading ? (
        <Loading />
      ) : error ? (
        <ErrorNote error={error} />
      ) : !list.length ? (
        <p className="text-muted">
          No member institutions yet. The About page leaves the section out.
        </p>
      ) : (
        <ol className="card divide-line divide-y">
          {list.map((m, i) => (
            <li key={m.id} className="px-4 py-2.5">
              {editing === m.id ? (
                <MemberForm
                  idPrefix={`member-${m.id}`}
                  initial={{ name: m.name, url: m.url ?? '' }}
                  submitLabel="Save"
                  onCancel={() => setEditing(null)}
                  onSave={async (v) => {
                    await api(`/api/admin/members/${m.id}`, { method: 'PATCH', body: v })
                    setEditing(null)
                    refresh()
                  }}
                />
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="text-ink font-medium">{m.name}</div>
                    {m.url ? <div className="text-muted truncate text-xs">{m.url}</div> : null}
                  </div>
                  <button
                    type="button"
                    className="icon-btn"
                    disabled={i === 0}
                    onClick={() => move(i, -1)}
                    aria-label={`Move ${m.name} up`}
                  >
                    <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    disabled={i === list.length - 1}
                    onClick={() => move(i, 1)}
                    aria-label={`Move ${m.name} down`}
                  >
                    <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setEditing(m.id)}
                  >
                    Edit<span className="sr-only"> {m.name}</span>
                  </button>
                  {removing === m.id ? (
                    <>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={async () => {
                          await api(`/api/admin/members/${m.id}`, { method: 'DELETE' })
                          setRemoving(null)
                          refresh()
                        }}
                      >
                        Remove {m.name}
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => setRemoving(null)}
                      >
                        Keep
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setRemoving(m.id)}
                    >
                      Remove<span className="sr-only"> {m.name}</span>
                    </button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
    </AdminFrame>
  )
}
