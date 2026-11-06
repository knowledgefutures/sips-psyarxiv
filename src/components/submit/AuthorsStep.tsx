/**
 * Step 3: the author list, in order. Add, remove and move with buttons (keyboard-accessible,
 * no drag-only control), or paste a long list at once (crum S11).
 */
import { ArrowDown, ArrowUp, Plus, Trash2, Users } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { Notice } from '~/components/ui'
import { normalizeOrcid } from '~/shared/orcid'
import type { SubmissionAuthor, SubmissionDetail } from '~/shared/submission'

import { StepIntro } from './fields'

const blank = (): SubmissionAuthor => ({ name: '', email: '', orcid: '', affiliation: '' })

/** "Name, email, ORCID, affiliation" per line; commas or tabs; header row ignored. */
export function parseAuthorLines(text: string): SubmissionAuthor[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => (line.includes('\t') ? line.split('\t') : splitCsv(line)).map((c) => c.trim()))
    .filter((cells) => !/^name$/i.test(cells[0] ?? ''))
    .map((cells) => {
      const [name = '', ...rest] = cells
      const email = rest.find((c) => /@/.test(c)) ?? ''
      const orcid = rest.map((c) => normalizeOrcid(c)).find(Boolean) ?? ''
      const affiliation = rest.find((c) => c && c !== email && !normalizeOrcid(c)) ?? ''
      return { name, email, orcid, affiliation }
    })
    .filter((a) => a.name)
}

function splitCsv(line: string): string[] {
  const out: string[] = []
  let cur = ''
  let quoted = false
  for (const ch of line) {
    if (ch === '"') quoted = !quoted
    else if (ch === ',' && !quoted) {
      out.push(cur)
      cur = ''
    } else cur += ch
  }
  out.push(cur)
  return out
}

export function AuthorsStep({
  sub,
  editable,
  save,
  saving,
  error,
}: {
  sub: SubmissionDetail
  editable: boolean
  save: (list: SubmissionAuthor[]) => void
  saving: boolean
  error: string | null
}) {
  const [list, setList] = useState<SubmissionAuthor[]>(sub.authors)
  const [dirty, setDirty] = useState(false)
  const [bulk, setBulk] = useState<string | null>(null)
  const [seen, setSeen] = useState(sub.authors)
  if (sub.authors !== seen) {
    setSeen(sub.authors)
    setList(sub.authors)
    setDirty(false)
  }

  const update = (next: SubmissionAuthor[]) => {
    setList(next)
    setDirty(true)
  }
  const edit = (i: number, field: keyof SubmissionAuthor, v: string) =>
    update(list.map((a, j) => (j === i ? { ...a, [field]: v } : a)))
  const move = (i: number, by: number) => {
    const j = i + by
    if (j < 0 || j >= list.length) return
    const next = [...list]
    ;[next[i], next[j]] = [next[j]!, next[i]!]
    update(next)
  }
  const preview = bulk ? parseAuthorLines(bulk) : []
  const orcidBad = (v: string | null | undefined) => !!v?.trim() && !normalizeOrcid(v)

  return (
    <div>
      <StepIntro title="Authors">
        List all authors in the order they appear in the manuscript. Authors with an email address
        are notified of the submission and of each decision on it.
      </StepIntro>

      {sub.missing.some((m) => m.key === 'orcid') ? (
        <Notice
          tone="warning"
          title="Your ORCID iD is required"
          className="mb-4"
          action={
            <Link
              to={`/account?return=${encodeURIComponent(location.pathname + location.search)}`}
              className="btn btn-secondary btn-sm"
            >
              Add it to your account
            </Link>
          }
        >
          The submitting author must have an ORCID iD on their account before the submission can be
          sent to the moderators.
        </Notice>
      ) : null}

      <ol className="space-y-3">
        {list.map((a, i) => (
          <li key={i} className="card p-4">
            <div className="mb-3 flex items-center gap-2">
              <span className="text-ink text-sm font-semibold">Author {i + 1}</span>
              {a.userId ? (
                <span className="badge border-brand-200 bg-brand-50 text-brand-700">You</span>
              ) : null}
              {editable ? (
                <div className="ml-auto flex gap-1">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => move(i, -1)}
                    disabled={i === 0}
                    aria-label={`Move author ${i + 1} up`}
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => move(i, 1)}
                    disabled={i === list.length - 1}
                    aria-label={`Move author ${i + 1} down`}
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => update(list.filter((_, j) => j !== i))}
                    disabled={list.length === 1}
                    aria-label={`Remove author ${i + 1}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : null}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {(
                [
                  ['name', 'Full name', 'As it appears in the manuscript'],
                  ['email', 'Email', 'For notifications'],
                  ['orcid', 'ORCID iD', '0000-0000-0000-0000'],
                  ['affiliation', 'Affiliation', 'Institution'],
                ] as const
              ).map(([field, label, ph]) => {
                const id = `author-${i}-${field}`
                const bad = field === 'orcid' && orcidBad(a.orcid)
                return (
                  <div key={field}>
                    <label htmlFor={id} className="label text-xs">
                      {label}
                      {field === 'name' ? (
                        <span className="text-accent-600 ml-1" aria-hidden="true">
                          *
                        </span>
                      ) : null}
                    </label>
                    <input
                      id={id}
                      className="input"
                      type={field === 'email' ? 'email' : 'text'}
                      value={a[field] ?? ''}
                      placeholder={ph}
                      disabled={!editable}
                      aria-invalid={bad}
                      onChange={(e) => edit(i, field, e.target.value)}
                    />
                    {bad ? (
                      <p className="hint text-accent-700">This ORCID iD is not valid.</p>
                    ) : null}
                  </div>
                )
              })}
            </div>
          </li>
        ))}
      </ol>

      {editable ? (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => update([...list, blank()])}
          >
            <Plus className="h-4 w-4" /> Add an author
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => setBulk(bulk == null ? '' : null)}
          >
            <Users className="h-4 w-4" /> Paste a list
          </button>
          <button
            type="button"
            className="btn btn-primary ml-auto"
            disabled={!dirty || saving || list.some((a) => !a.name.trim() || orcidBad(a.orcid))}
            onClick={() => save(list)}
          >
            {saving ? 'Saving…' : dirty ? 'Save authors' : 'Saved'}
          </button>
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="text-accent-700 mt-2 text-sm">
          {error}
        </p>
      ) : null}

      {bulk != null ? (
        <div className="card mt-4 p-4">
          <label htmlFor="bulk-authors" className="label">
            Paste authors, one per line
          </label>
          <p className="hint mb-2">
            Name, email, ORCID, and affiliation, separated by commas or tabs (rows copied from a
            spreadsheet also work). Only the name is required.
          </p>
          <textarea
            id="bulk-authors"
            rows={6}
            className="input font-mono text-sm"
            value={bulk}
            placeholder={
              'Jane Smith, jane@uni.edu, 0000-0002-1825-0097, University of Somewhere\nRaj Patel, raj@inst.org'
            }
            onChange={(e) => setBulk(e.target.value)}
          />
          {preview.length ? (
            <div className="mt-3">
              <div className="text-ink text-sm font-medium">
                {preview.length} author{preview.length === 1 ? '' : 's'} to add
              </div>
              <table className="mt-2 w-full text-left text-xs">
                <thead className="text-muted">
                  <tr>
                    <th className="py-1 pr-2 font-medium">Name</th>
                    <th className="py-1 pr-2 font-medium">Email</th>
                    <th className="py-1 pr-2 font-medium">ORCID</th>
                    <th className="py-1 font-medium">Affiliation</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.slice(0, 50).map((a, i) => (
                    <tr key={i} className="border-line border-t">
                      <td className="py-1 pr-2">{a.name}</td>
                      <td className="py-1 pr-2">{a.email || '–'}</td>
                      <td className="py-1 pr-2">{a.orcid || '–'}</td>
                      <td className="py-1">{a.affiliation || '–'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    const keep = list.filter((a) => a.name.trim())
                    update([...keep, ...preview])
                    setBulk(null)
                  }}
                >
                  Add to the list
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setBulk(null)}
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
