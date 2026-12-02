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

/**
 * The "Can submit feedback" checkbox. Turning it on asks first whether to email the invitation, since it
 * goes out for real; a few clicks in a demo should not send a few emails. Turning it off sends
 * nothing and asks nothing. The question is a small popover fixed to the window, like the
 * languages checklist.
 */
function BetaToggle({
  user,
  onChange,
}: {
  user: User
  onChange: (on: boolean, sendInvitation: boolean) => void
}) {
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
  const box = useRef<HTMLInputElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const open = pos != null

  useEffect(() => {
    if (!open) return
    const close = () => setPos(null)
    const onDown = (e: MouseEvent) => {
      if (!panel.current?.contains(e.target as Node)) close()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        close()
        box.current?.focus()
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

  const choose = (send: boolean) => {
    setPos(null)
    onChange(true, send)
  }

  return (
    <>
      <input
        ref={box}
        type="checkbox"
        checked={user.betaTester || open}
        aria-label={`Can submit feedback: ${user.name}`}
        onChange={(e) => {
          if (!e.target.checked) return onChange(false, false)
          const r = box.current!.getBoundingClientRect()
          setPos({ top: r.bottom + 6, left: Math.min(r.left - 8, window.innerWidth - 296) })
        }}
      />
      {open ? (
        <div
          ref={panel}
          role="dialog"
          aria-label={`Let ${user.name} submit feedback`}
          className="border-line bg-surface fixed z-30 w-72 rounded-md border p-3 text-sm shadow-lg"
          style={{ top: pos.top, left: pos.left }}
        >
          <p className="text-ink">
            Let <strong>{user.name}</strong> submit feedback?
          </p>
          <p className="text-muted mt-1 text-xs">
            KF Auth emails {user.email} a one-click sign-in link (a real email).
          </p>
          <div className="mt-3 flex flex-col gap-1.5">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              autoFocus
              onClick={() => choose(true)}
            >
              Add and send invitation
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => choose(false)}
            >
              Add without email
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPos(null)}>
              Cancel
            </button>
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
  state: { kind: 'saving' | 'saved' | 'partial' | 'error'; text?: string } | undefined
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
      ) : state?.kind === 'partial' ? (
        <span className="text-amber-800">Saved; {state.text}</span>
      ) : state?.kind === 'error' ? (
        <span className="text-accent-700">Not saved: {state.text}</span>
      ) : null}
    </span>
  )
}

/**
 * Everyone with an account here: whoever has signed in to PsyArXiv with a KF account, plus anyone
 * an admin added who hasn't signed in yet.
 */
function peopleCount(total: number, signedIn: number, filtered: boolean): string {
  const n = (x: number) => x.toLocaleString('en')
  const people = (x: number) => `${n(x)} ${x === 1 ? 'person' : 'people'}`
  const head = `${people(total)} ${filtered ? 'matching' : 'with accounts'}`
  const waiting = total - signedIn
  return waiting > 0
    ? `${head}: ${n(signedIn)} signed in to PsyArXiv, ${n(waiting)} added and not yet signed in.`
    : `${head}, all signed in to PsyArXiv.`
}

export default function People() {
  const qc = useQueryClient()
  const { data: ctx } = useAppContext()
  const [q, setQ] = useState('')
  const [role, setRole] = useState('')
  const { data, isLoading, error } = useQuery({
    enabled: !!ctx?.capabilities.isAdmin,
    queryKey: ['admin-users', q, role],
    queryFn: () =>
      apiGet<{ total: number; signedIn: number; users: User[] }>(
        `/api/admin/users?q=${encodeURIComponent(q)}&role=${role}`,
      ),
  })
  // Arriving from Staff → OSF migration's roster: the name is known, the email isn't (OSF doesn't
  // expose emails).
  const [params] = useSearchParams()
  const [name, setName] = useState(params.get('name') ?? '')
  const [email, setEmail] = useState('')
  const [newRole, setNewRole] = useState<Role>(
    params.get('role') === 'admin' ? 'admin' : 'moderator',
  )
  const [newBeta, setNewBeta] = useState(false)
  const [newInvite, setNewInvite] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const refresh = () => void qc.invalidateQueries({ queryKey: ['admin-users'] })

  // Each row says what happened to its last change: Saving…, then Saved (for a few seconds), or
  // the error, so a toggle in the table always gets an answer where it was made.
  const [rowState, setRowState] = useState<
    Record<string, { kind: 'saving' | 'saved' | 'partial' | 'error'; text?: string }>
  >({})
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({})
  const setRow = (
    id: string,
    s: { kind: 'saving' | 'saved' | 'partial' | 'error'; text?: string } | null,
  ) =>
    setRowState((prev) => {
      const next = { ...prev }
      if (s) next[id] = s
      else delete next[id]
      return next
    })

  /** Start viewing as this person (#150), then show their My preprints with a banner to stop. */
  const viewAs = async (id: string) => {
    await apiPost(`/api/admin/users/${id}/view-as`, {})
    window.location.assign('/my')
  }

  const patch = async (
    id: string,
    body: Partial<Pick<User, 'role' | 'status' | 'languages' | 'betaTester'>> & {
      sendInvitation?: boolean
    },
  ) => {
    clearTimeout(timers.current[id])
    setRow(id, { kind: 'saving' })
    try {
      const res = await api<{ invited?: boolean; inviteError?: string }>(`/api/admin/users/${id}`, {
        method: 'PATCH',
        body,
      })
      setMsg(null)
      refresh()
      if (res.inviteError) {
        // Saved, but KF Auth did not send the invitation: say why and leave it showing.
        setRow(id, { kind: 'partial', text: `invitation not sent: ${res.inviteError}` })
        return
      }
      setRow(id, { kind: 'saved', ...(res.invited ? { text: 'invitation sent' } : {}) })
      timers.current[id] = setTimeout(() => setRow(id, null), res.invited ? 5000 : 2500)
    } catch (e) {
      setRow(id, { kind: 'error', text: e instanceof Error ? e.message : String(e) })
    }
  }

  const add = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      const res = await apiPost<{
        created?: boolean
        updated?: boolean
        invited?: boolean
        inviteError?: string
      }>('/api/admin/users', {
        email,
        role: newRole,
        betaTester: newBeta,
        sendInvitation: newInvite,
        ...(name.trim() ? { name: name.trim() } : {}),
      })
      setMsg({
        ok: !res.inviteError,
        text: `${
          res.created
            ? `${email} will be ${ROLE_LABELS[newRole].toLowerCase()} the first time they sign in with this address.`
            : `${email} is now ${ROLE_LABELS[newRole].toLowerCase()}.`
        }${
          res.inviteError
            ? ` The invitation was not sent: ${res.inviteError}.`
            : res.invited
              ? ' KF Auth has emailed them an invitation with a sign-in link.'
              : ''
        }`,
      })
      setEmail('')
      setName('')
      setNewBeta(false)
      setNewInvite(false)
      refresh()
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : String(err) })
    }
  }

  return (
    <AdminFrame
      title="People"
      actions={
        <a
          className="btn btn-secondary btn-sm"
          href={`/api/admin/users.csv?q=${encodeURIComponent(q)}&role=${role}`}
          download
        >
          Download CSV
        </a>
      }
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
          Can submit feedback
        </label>
        <label className="mt-2 flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={newInvite}
            disabled={newRole === 'author' && !newBeta}
            onChange={(e) => setNewInvite(e.target.checked)}
          />
          Email them an invitation
        </label>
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
            <option value="beta">Can submit feedback</option>
          </select>
        </Field>
      </FilterBar>

      {data ? (
        <p className="text-muted mb-2 text-sm tabular-nums" aria-live="polite">
          {peopleCount(data.total, data.signedIn, !!(q || role))}
        </p>
      ) : null}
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
                Can submit feedback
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
                    <BetaToggle
                      user={u}
                      onChange={(on, sendInvitation) =>
                        patch(u.id, { betaTester: on, ...(on ? { sendInvitation } : {}) })
                      }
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
                      <div className="flex flex-wrap gap-1">
                        <button
                          type="button"
                          className={`btn btn-sm ${u.status === 'blocked' ? 'btn-secondary' : 'btn-ghost'}`}
                          onClick={() =>
                            patch(u.id, { status: u.status === 'blocked' ? 'active' : 'blocked' })
                          }
                        >
                          {u.status === 'blocked' ? 'Unblock' : 'Block'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          title="See the site as this person does, read only"
                          onClick={() => void viewAs(u.id)}
                        >
                          View as
                        </button>
                      </div>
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
      {data && data.total > data.users.length ? (
        <p className="text-muted mt-3 text-sm tabular-nums">
          First {data.users.length.toLocaleString('en')} shown; the CSV has all{' '}
          {data.total.toLocaleString('en')}.
        </p>
      ) : null}
    </AdminFrame>
  )
}
