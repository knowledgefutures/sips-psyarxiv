/**
 * Step 4: subjects from PsyArXiv's own taxonomy, shown as the tree it is, most
 * used first at each level. Search narrows the tree to matches and their ancestors. Choosing
 * saves immediately.
 */
import { ChevronDown, ChevronRight, X } from 'lucide-react'
import { useMemo, useState } from 'react'

import { Loading } from '~/components/ui'
import { useSubjects, type SubjectNode as Node } from '~/lib/catalog'
import { MAX_SUBJECTS, type SubmissionDetail } from '~/shared/submission'

import { StepIntro } from './fields'

export function SubjectsStep({
  sub,
  editable,
  save,
  error,
}: {
  sub: SubmissionDetail
  editable: boolean
  save: (subjects: SubmissionDetail['subjects']) => void
  error: string | null
}) {
  // Shared with the catalog pages: one ['subjects'] cache entry, one shape.
  const { data } = useSubjects()
  const [filter, setFilter] = useState('')
  const [open, setOpen] = useState<Set<string>>(new Set())
  const chosen = useMemo(() => new Set(sub.subjects.map((s) => s.id)), [sub.subjects])

  const { children, roots, byId } = useMemo(() => {
    const nodes = (data ?? []).filter((n) => n.active)
    const byId = new Map(nodes.map((n) => [n.id, n]))
    const children = new Map<string | null, Node[]>()
    for (const n of nodes) {
      const k = n.parentId && byId.has(n.parentId) ? n.parentId : null
      children.set(k, [...(children.get(k) ?? []), n])
    }
    for (const list of children.values()) {
      list.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    }
    return { children, roots: children.get(null) ?? [], byId }
  }, [data])

  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase()
    if (!q) return null
    const keep = new Set<string>()
    for (const n of byId.values()) {
      if (n.name.toLowerCase().includes(q)) {
        let cur: Node | undefined = n
        while (cur) {
          keep.add(cur.id)
          cur = cur.parentId ? byId.get(cur.parentId) : undefined
        }
      }
    }
    return keep
  }, [filter, byId])

  const toggle = (id: string) => {
    if (!editable) return
    if (chosen.has(id)) save(sub.subjects.filter((s) => s.id !== id))
    else if (chosen.size < MAX_SUBJECTS) {
      save([...sub.subjects, { id, name: byId.get(id)?.name ?? '' }])
    }
  }

  const renderNode = (n: Node) => {
    if (visible && !visible.has(n.id)) return null
    const kids = children.get(n.id) ?? []
    const expanded = !!visible || open.has(n.id)
    const checked = chosen.has(n.id)
    const full = !checked && chosen.size >= MAX_SUBJECTS
    return (
      <li key={n.id}>
        <div className="flex items-center gap-1 py-0.5">
          {kids.length ? (
            <button
              type="button"
              className="icon-btn p-0.5"
              aria-label={`${expanded ? 'Collapse' : 'Expand'} ${n.name}`}
              aria-expanded={expanded}
              onClick={() =>
                setOpen((s) => {
                  const next = new Set(s)
                  if (next.has(n.id)) next.delete(n.id)
                  else next.add(n.id)
                  return next
                })
              }
            >
              {expanded ? (
                <ChevronDown className="h-4 w-4" />
              ) : (
                <ChevronRight className="h-4 w-4" />
              )}
            </button>
          ) : (
            <span className="w-5" />
          )}
          <label
            className={`flex items-center gap-2 text-sm ${full || !editable ? 'opacity-60' : 'cursor-pointer'}`}
          >
            <input
              type="checkbox"
              checked={checked}
              disabled={full || !editable}
              onChange={() => toggle(n.id)}
              className="accent-[var(--brand)]"
            />
            <span className={checked ? 'text-ink font-medium' : 'text-ink-soft'}>{n.name}</span>
            <span className="text-muted text-xs">{n.count.toLocaleString()}</span>
          </label>
        </div>
        {kids.length && expanded ? (
          <ul className="border-line ml-5 border-l pl-2">{kids.map(renderNode)}</ul>
        ) : null}
      </li>
    )
  }

  return (
    <div>
      <StepIntro title="Subjects">
        Choose at least one. Select the most specific terms that apply; the preprint also appears
        under the broader subjects that contain them.
      </StepIntro>

      <div className="mb-3 flex min-h-8 flex-wrap gap-2" aria-live="polite">
        {sub.subjects.length ? (
          sub.subjects.map((s) => (
            <span key={s.id} className="badge border-brand-200 bg-brand-50 text-brand-700">
              {s.name}
              {editable ? (
                <button
                  type="button"
                  onClick={() => toggle(s.id)}
                  aria-label={`Remove ${s.name}`}
                  className="hover:bg-brand-100 rounded-full"
                >
                  <X className="h-3 w-3" />
                </button>
              ) : null}
            </span>
          ))
        ) : (
          <span className="text-muted text-sm">No subjects selected.</span>
        )}
      </div>
      {/* The limit is said only when it matters: at it, or over it (a new version of a preprint
          from OSF, which listed every parent of the subjects chosen). */}
      {chosen.size > MAX_SUBJECTS ? (
        <p className="text-accent-700 mb-2 text-sm">
          A preprint can have at most {MAX_SUBJECTS} subjects. Remove {chosen.size - MAX_SUBJECTS}{' '}
          to submit.
        </p>
      ) : chosen.size === MAX_SUBJECTS ? (
        <p className="text-muted mb-2 text-sm">
          {MAX_SUBJECTS} subjects is the most a preprint can have. Remove one to choose another.
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-accent-700 mb-2 text-sm">
          {error}
        </p>
      ) : null}

      <label htmlFor="subject-filter" className="sr-only">
        Find a subject
      </label>
      <input
        id="subject-filter"
        className="input mb-3"
        placeholder="Find a subject, e.g. memory"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      />
      <div className="card max-h-[28rem] overflow-y-auto p-3">
        {data ? <ul>{roots.map(renderNode)}</ul> : <Loading label="Loading subjects" rows={6} />}
      </div>
    </div>
  )
}
