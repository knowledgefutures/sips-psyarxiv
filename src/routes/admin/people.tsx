/**
 * People and roles. An admin adds a moderator or admin by email; the account takes the role the
 * first time that person signs in with KF. Moderators' languages route non-English submissions
 * to someone who reads them (crum M7).
 */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'

import { AdminFrame, Table, TBODY, TD, TH, THEAD_ROW } from '~/components/admin/AdminNav'
import { Badge, Field, FilterBar } from '~/components/moderation/frame'
import { LANGUAGES, languageName } from '~/components/moderation/languages'
import { ErrorNote, Loading, Notice, timeAgo } from '~/components/ui'
import { api, apiGet, apiPost } from '~/lib/api-client'
import { useAppContext } from '~/lib/context'
import { ROLE_LABELS, ROLES, type Role } from '~/shared/roles'

interface User {
  id: string
  email: string
  name: string
  role: Role
  status: 'active' | 'blocked'
  orcid: string | null
  languages: string[]
  lastSeenAt: string | null
  createdAt: string
  submissions: number
  decisions: number
  invited: boolean
  betaTester: boolean
}

/**
 * The languages a moderator reads: a checklist in a popover under the button, so the row keeps
 * its height. Each tick saves at once. The popover is fixed to the window (the table scrolls
 * sideways, which would clip it) and closes on a click outside, Escape, scroll, or resize.
 */
function LanguagesEditor({ user, onSave }: { user: User; onSave: (langs: string[]) => void }) {
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
  const [sel, setSel] = useState<string[]>(user.languages)
  const button = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const open = pos != null
  const id = `langs-${user.id}`

  useEffect(() => {
    if (!open) return
    const close = () => setPos(null)
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node
      if (!panel.current?.contains(t) && !button.current?.contains(t)) close()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        close()
        button.current?.focus()
      }
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
    }
  }, [open])

  const toggle = (code: string) => {
    const next = sel.includes(code) ? sel.filter((x) => x !== code) : [...sel, code]
    setSel(next)
    onSave(next)
  }

  return (
    <>
      <button
        ref={button}
        type="button"
        className="btn-link text-left text-xs"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          if (open) return setPos(null)
          const r = button.current!.getBoundingClientRect()
          // Below the button, kept inside the window on the right.
          setPos({ top: r.bottom + 4, left: Math.min(r.left, window.innerWidth - 232) })
          setSel(user.languages)
        }}
      >
        {(open ? sel : user.languages).length ? (
          (open ? sel : user.languages).map(languageName).join(', ')
        ) : (
          <span className="text-muted">Add languages</span>
        )}
      </button>
      {open ? (
        <div
          ref={panel}
          id={id}
          role="group"
          aria-label={`Languages ${user.name} reads`}
          className="border-line bg-surface fixed z-30 w-56 rounded-md border p-1 shadow-lg"
          style={{ top: pos.top, left: pos.left }}
        >
          <div className="max-h-72 overflow-y-auto">
            {LANGUAGES.map(([c, n]) => (
              <label
                key={c}
                className="hover:bg-paper flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm"
              >
                <input type="checkbox" checked={sel.includes(c)} onChange={() => toggle(c)} />
                {n}
              </label>
            ))}
          </div>
        </div>
      ) : null}
    </>
  )
}

/** A row's save state, announced politely. The live region stays in place so changes are read. */
function RowStatus({
  state,
}: {
  state: { kind: 'saving' | 'saved' | 'error'; text?: string } | undefined
}) {
  return (
    <span role="status" aria-live="polite" className="text-xs">
      {state?.kind === 'saving' ? (
        <span className="text-muted">Saving…</span>
      ) : state?.kind === 'saved' ? (
        <span className="inline-flex items-center gap-1 text-emerald-700">
          <Check className="h-3 w-3" aria-hidden="true" /> Saved
          {state.text ? `, ${state.text}` : ''}
        </span>
      ) : state?.kind === 'error' ? (
        <span className="text-accent-700">Not saved: {state.text}</span>
      ) : null}
    </span>
  )
}

export default function People() {
  const qc = useQueryClient()
  const { data: ctx } = useAppContext()
  const [q, setQ] = useState('')
  const [role, setRole] = useState('')
  const { data, isLoading, error } = useQuery({
    queryKey: ['admin-users', q, role],
    queryFn: () =>
      apiGet<{ users: User[] }>(`/api/admin/users?q=${encodeURIComponent(q)}&role=${role}`),
  })
  // Arriving from Admin → OSF import's roster: the name is known, the email isn't (OSF doesn't
  // expose emails).
  const [params] = useSearchParams()
  const [name, setName] = useState(params.get('name') ?? '')
  const [email, setEmail] = useState('')
  const [newRole, setNewRole] = useState<Role>(
    params.get('role') === 'admin' ? 'admin' : 'moderator',
  )
  const [newBeta, setNewBeta] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const refresh = () => void qc.invalidateQueries({ queryKey: ['admin-users'] })

  // Each row says what happened to its last change: Saving…, then Saved (for a few seconds), or
  // the error, so a toggle in the table always gets an answer where it was made.
  const [rowState, setRowState] = useState<
    Record<string, { kind: 'saving' | 'saved' | 'error'; text?: string }>
  >({})
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({})
  const setRow = (id: string, s: { kind: 'saving' | 'saved' | 'error'; text?: string } | null) =>
    setRowState((prev) => {
      const next = { ...prev }
      if (s) next[id] = s
      else delete next[id]
      return next
    })

  const patch = async (
    id: string,
    body: Partial<Pick<User, 'role' | 'status' | 'languages' | 'betaTester'>>,
  ) => {
    clearTimeout(timers.current[id])
    setRow(id, { kind: 'saving' })
    try {
      const res = await api<{ invited?: boolean }>(`/api/admin/users/${id}`, {
        method: 'PATCH',
        body,
      })
      setMsg(null)
      refresh()
      setRow(id, { kind: 'saved', ...(res.invited ? { text: 'invitation sent' } : {}) })
      timers.current[id] = setTimeout(() => setRow(id, null), res.invited ? 5000 : 2500)
    } catch (e) {
      setRow(id, { kind: 'error', text: e instanceof Error ? e.message : String(e) })
    }
  }

  const add = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      const res = await apiPost<{ created?: boolean; updated?: boolean; invited?: boolean }>(
        '/api/admin/users',
        {
          email,
          role: newRole,
          betaTester: newBeta,
          ...(name.trim() ? { name: name.trim() } : {}),
        },
      )
      const emailed = res.invited || (res.created && newRole !== 'author')
      setMsg({
        ok: true,
        text: `${
          res.created
            ? `${email} will be ${ROLE_LABELS[newRole].toLowerCase()} the first time they sign in with this address.`
            : `${email} is now ${ROLE_LABELS[newRole].toLowerCase()}.`
        }${emailed ? ' An invitation email has been sent to them (see Email log).' : ''}`,
      })
      setEmail('')
      setName('')
      setNewBeta(false)
      refresh()
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : String(err) })
    }
  }

  return (
    <AdminFrame
      title="People"
      subtitle="Who can moderate and administer PsyArXiv, and who is testing it. Other users can read and submit."
    >
      {params.get('name') ? (
        <Notice tone="info" className="mb-3">
          Adding <strong>{params.get('name')}</strong> from the OSF moderator roster. OSF does not
          share email addresses, so enter the address they will sign in with.
        </Notice>
      ) : null}
      <form onSubmit={add} className="card mb-6 p-4">
        <h2 className="mb-3 text-lg">Add someone</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_1fr_auto_auto] sm:items-end [&_.btn]:h-[2.625rem] [&_.input]:h-[2.625rem]">
          <div>
            <label htmlFor="add-name" className="label">
              Name <span className="text-muted font-normal">(optional)</span>
            </label>
            <input
              id="add-name"
              className="input"
              placeholder="Until they sign in"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="add-email" className="label">
              Email
            </label>
            <input
              id="add-email"
              type="email"
              required
              autoFocus={!!params.get('name')}
              className="input"
              placeholder="name@university.edu"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="add-role" className="label">
              Role
            </label>
            <select
              id="add-role"
              className="input"
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as Role)}
            >
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </select>
          </div>
          <button className="btn btn-primary">Add</button>
        </div>
        <label className="mt-3 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={newBeta} onChange={(e) => setNewBeta(e.target.checked)} />
          Beta tester <span className="text-muted">(sees the Beta testing feedback control)</span>
        </label>
        <p className="hint mt-2">
          Use the address they use to sign in to Knowledge Futures. The role takes effect at their
          first sign-in, and their Knowledge Futures name replaces the one entered here.
        </p>
      </form>
      {msg ? (
        <Notice tone={msg.ok ? 'success' : 'error'} className="mb-4">
          {msg.text}
        </Notice>
      ) : null}

      <FilterBar>
        <Field id="people-q" label="Search" grow>
          <input
            id="people-q"
            type="search"
            className="input"
            placeholder="Name or email"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </Field>
        <Field id="people-role" label="Role">
          <select
            id="people-role"
            className="input"
            value={role}
            onChange={(e) => setRole(e.target.value)}
          >
            <option value="">All roles</option>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
            <option value="beta">Beta testers</option>
          </select>
        </Field>
      </FilterBar>

      {isLoading ? (
        <Loading label="Loading people" rows={4} />
      ) : error ? (
        <ErrorNote error={error} />
      ) : (
        <Table caption="People and roles">
          <thead>
            <tr className={THEAD_ROW}>
              <th scope="col" className={TH}>
                Person
              </th>
              <th scope="col" className={TH}>
                Role
              </th>
              <th scope="col" className={TH}>
                Reads
              </th>
              <th scope="col" className={TH}>
                Beta tester
              </th>
              <th scope="col" className={TH}>
                Activity
              </th>
              <th scope="col" className={TH}>
                Status
              </th>
            </tr>
          </thead>
          <tbody className={TBODY}>
            {data?.users.map((u) => {
              const self = u.id === ctx?.user?.id
              return (
                <tr key={u.id} className="align-top">
                  <td className={TD}>
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <span className="text-ink font-medium">{u.name}</span>
                      <RowStatus state={rowState[u.id]} />
                    </div>
                    <div className="text-ink-soft text-xs">{u.email}</div>
                    {u.invited ? (
                      <div className="mt-1">
                        <Badge tone="warning">Added, not yet signed in</Badge>
                      </div>
                    ) : null}
                  </td>
                  <td className={TD}>
                    <label className="sr-only" htmlFor={`role-${u.id}`}>
                      Role for {u.name}
                    </label>
                    <select
                      id={`role-${u.id}`}
                      className="input py-1 text-sm"
                      value={u.role}
                      disabled={self}
                      title={self ? "You can't change your own role" : undefined}
                      onChange={(e) => patch(u.id, { role: e.target.value as Role })}
                    >
                      {ROLES.map((r) => (
                        <option key={r} value={r}>
                          {ROLE_LABELS[r]}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className={TD}>
                    {u.role === 'author' ? (
                      <span className="text-muted text-xs">–</span>
                    ) : (
                      <LanguagesEditor
                        user={u}
                        onSave={(languages) => patch(u.id, { languages })}
                      />
                    )}
                  </td>
                  <td className={TD}>
                    <input
                      type="checkbox"
                      checked={u.betaTester}
                      aria-label={`Beta tester: ${u.name}`}
                      onChange={(e) => patch(u.id, { betaTester: e.target.checked })}
                    />
                  </td>
                  <td className={`${TD} text-ink-soft text-xs`}>
                    <div>{u.lastSeenAt ? `Seen ${timeAgo(u.lastSeenAt)}` : 'Never signed in'}</div>
                    <div>
                      {u.submissions} submission{u.submissions === 1 ? '' : 's'}
                      {u.decisions ? ` · ${u.decisions} decisions` : ''}
                    </div>
                  </td>
                  <td className={TD}>
                    {self ? (
                      <span className="text-muted text-xs">You</span>
                    ) : (
                      <button
                        type="button"
                        className={`btn btn-sm ${u.status === 'blocked' ? 'btn-secondary' : 'btn-ghost'}`}
                        onClick={() =>
                          patch(u.id, { status: u.status === 'blocked' ? 'active' : 'blocked' })
                        }
                      >
                        {u.status === 'blocked' ? 'Unblock' : 'Block'}
                      </button>
                    )}
                    {u.status === 'blocked' ? (
                      <div className="mt-1">
                        <Badge tone="danger">Blocked</Badge>
                      </div>
                    ) : null}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </Table>
      )}
    </AdminFrame>
  )
}
