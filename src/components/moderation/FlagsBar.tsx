/**
 * Triage flags on a submission (crum M1, M7, M11): mark it tricky, route it to someone who
 * reads its language, ask for a second opinion, or mark possible spam. Flags are visible in the
 * queue and filterable there.
 */
import { Flag as FlagIcon, Plus, X } from 'lucide-react'
import { useState } from 'react'

import { api, apiPost } from '~/lib/api-client'

import { FLAG_STYLE } from './flags'
import { LANGUAGES, languageName } from './languages'
import type { Flag, Review } from './types'

export function FlagsBar({ r, onChange }: { r: Review; onChange: () => void }) {
  const [adding, setAdding] = useState(false)
  const [kind, setKind] = useState<Flag['kind']>('tricky')
  const [value, setValue] = useState(r.submission.language !== 'en' ? r.submission.language : '')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const readers = (code: string) => r.moderators.filter((m) => m.languages.includes(code))

  const add = async () => {
    setBusy(true)
    setErr(null)
    try {
      await apiPost(`/api/moderation/submissions/${r.submission.id}/flags`, {
        kind,
        ...(kind === 'language' && value ? { value } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
      })
      setAdding(false)
      setNote('')
      onChange()
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const resolve = async (id: string) => {
    await api(`/api/moderation/flags/${id}`, { method: 'DELETE' })
    onChange()
  }

  // `contents`: the flags and the button sit in the moderation toolbar's own row, and the form
  // (basis-full) opens on a line of its own below it.
  return (
    <div className="contents">
      {r.flags.map((f) => {
        const who = f.kind === 'language' && f.value ? readers(f.value) : []
        return (
          <span
            key={f.id}
            className={`badge ${FLAG_STYLE[f.kind].tone} py-1`}
            title={f.note ?? undefined}
          >
            <FlagIcon className="h-3 w-3" aria-hidden="true" />
            {FLAG_STYLE[f.kind].label}
            {f.value ? ` · ${languageName(f.value)}` : ''}
            {f.createdByName ? (
              <span className="font-normal opacity-75"> by {f.createdByName}</span>
            ) : null}
            {who.length ? (
              <span className="font-normal"> · reads it: {who.map((m) => m.name).join(', ')}</span>
            ) : null}
            <button
              type="button"
              onClick={() => resolve(f.id)}
              aria-label={`Resolve ${FLAG_STYLE[f.kind].label} flag`}
              className="ml-1 rounded-full p-0.5 hover:bg-black/10"
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          </span>
        )
      })}
      {adding ? (
        <div className="border-line bg-paper flex basis-full flex-wrap items-end gap-2 rounded-md border p-3">
          <div>
            <label htmlFor="flag-kind" className="label text-xs">
              Flag
            </label>
            <select
              id="flag-kind"
              className="input py-1 text-sm"
              value={kind}
              onChange={(e) => setKind(e.target.value as Flag['kind'])}
            >
              {(Object.keys(FLAG_STYLE) as Flag['kind'][]).map((k) => (
                <option key={k} value={k}>
                  {FLAG_STYLE[k].label}
                </option>
              ))}
            </select>
          </div>
          {kind === 'language' ? (
            <div>
              <label htmlFor="flag-lang" className="label text-xs">
                Language
              </label>
              <select
                id="flag-lang"
                className="input py-1 text-sm"
                value={value}
                onChange={(e) => setValue(e.target.value)}
              >
                <option value="">Choose…</option>
                {LANGUAGES.map(([c, n]) => (
                  <option key={c} value={c}>
                    {n}
                    {readers(c).length
                      ? ` (${readers(c).length} moderator${readers(c).length === 1 ? '' : 's'})`
                      : ''}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          <div className="min-w-48 flex-1">
            <label htmlFor="flag-note" className="label text-xs">
              Why <span className="text-muted font-normal">(optional)</span>
            </label>
            <input
              id="flag-note"
              className="input py-1 text-sm"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={add}
            disabled={busy || (kind === 'language' && !value)}
          >
            Add flag
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAdding(false)}>
            Cancel
          </button>
          {err ? (
            <p role="alert" className="text-accent-700 w-full text-xs">
              {err}
            </p>
          ) : null}
        </div>
      ) : (
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAdding(true)}>
          <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Flag
        </button>
      )}
    </div>
  )
}
