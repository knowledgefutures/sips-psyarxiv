/**
 * People and roles. An admin adds a moderator or admin by email; the account takes the role the
 * first time that person signs in with KF. Moderators' languages route non-English submissions
 * to someone who reads them (crum M7).
 */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useSearchParams } from 'react-router'

import { AdminFrame } from '~/components/admin/AdminNav'
import { LANGUAGES, languageName } from '~/components/moderation/languages'
import { ErrorNote, Loading, timeAgo } from '~/components/ui'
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
}

function LanguagesEditor({ user, onSave }: { user: User; onSave: (langs: string[]) => void }) {
  const [open, setOpen] = useState(false)
  const [sel, setSel] = useState<string[]>(user.languages)
  if (!open) {
    return (
      <button
        type="button"
        className="text-ink-soft hover:text-ink text-left text-xs"
        onClick={() => setOpen(true)}
      >
        {user.languages.length ? (
          user.languages.map(languageName).join(', ')
        ) : (
          <span className="text-muted">Add languages</span>
        )}
      </button>
    )
  }
  return (
    <div className="space-y-2">
      <div className="flex max-w-xs flex-wrap gap-1">
        {LANGUAGES.map(([c, n]) => {
          const on = sel.includes(c)
          return (
            <button
              key={c}
              type="button"
              aria-pressed={on}
              onClick={() => setSel(on ? sel.filter((x) => x !== c) : [...sel, c])}
              className={`badge ${on ? 'border-brand-600 bg-brand-600 text-white' : 'border-line text-ink-soft'}`}
            >
              {n}
            </button>
          )
        })}
      </div>
      <div className="flex gap-2">
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={() => {
            onSave(sel)
            setOpen(false)
          }}
        >
          Save
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </div>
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
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const refresh = () => void qc.invalidateQueries({ queryKey: ['admin-users'] })

  const patch = async (id: string, body: Partial<Pick<User, 'role' | 'status' | 'languages'>>) => {
    try {
      await api(`/api/admin/users/${id}`, { method: 'PATCH', body })
      setMsg(null)
      refresh()
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) })
    }
  }

  const add = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      const res = await apiPost<{ created?: boolean; updated?: boolean }>('/api/admin/users', {
        email,
        role: newRole,
        ...(name.trim() ? { name: name.trim() } : {}),
      })
      setMsg({
        ok: true,
        text: res.created
          ? `${email} will be ${ROLE_LABELS[newRole].toLowerCase()} the first time they sign in with this address.`
          : `${email} is now ${ROLE_LABELS[newRole].toLowerCase()}.`,
      })
      setEmail('')
      setName('')
      refresh()
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : String(err) })
    }
  }

  return (
    <AdminFrame
      title="People"
      subtitle="Who can moderate and administer PsyArXiv. Everyone else can read and submit."
    >
      {params.get('name') ? (
        <p className="border-brand-200 bg-brand-50 text-brand-900 mb-3 rounded-md border border-dashed px-4 py-2 text-sm">
          Adding <strong>{params.get('name')}</strong> from the OSF moderator roster. OSF doesn’t
          share email addresses, so enter the one they’ll sign in with.
        </p>
      ) : null}
      <form
        onSubmit={add}
        className="card mb-6 grid gap-3 p-4 sm:grid-cols-[1fr_1fr_auto_auto] sm:items-end"
      >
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
          <p className="hint">Their KF name replaces it at first sign-in.</p>
        </div>
        <div>
          <label htmlFor="add-email" className="label">
            Add someone by email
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
          <p className="hint">Use the address they sign in to Knowledge Futures with.</p>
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
        <button className="btn btn-primary sm:mb-5">Add</button>
      </form>
      {msg ? (
        <p
          role={msg.ok ? 'status' : 'alert'}
          className={`mb-4 text-sm ${msg.ok ? 'text-emerald-800' : 'text-accent-700'}`}
        >
          {msg.text}
        </p>
      ) : null}

      <div className="mb-3 flex flex-wrap gap-3">
        <div className="min-w-60 flex-1">
          <label htmlFor="people-q" className="sr-only">
            Search people
          </label>
          <input
            id="people-q"
            className="input"
            placeholder="Search name or email"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <div>
          <label htmlFor="people-role" className="sr-only">
            Filter by role
          </label>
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
          </select>
        </div>
      </div>

      {isLoading ? (
        <Loading />
      ) : error ? (
        <ErrorNote error={error} />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-line bg-paper text-muted border-b text-xs">
              <tr>
                <th scope="col" className="px-4 py-2 font-medium">
                  Person
                </th>
                <th scope="col" className="px-4 py-2 font-medium">
                  Role
                </th>
                <th scope="col" className="px-4 py-2 font-medium">
                  Reads
                </th>
                <th scope="col" className="px-4 py-2 font-medium">
                  Activity
                </th>
                <th scope="col" className="px-4 py-2 font-medium">
                  Status
                </th>
              </tr>
            </thead>
            <tbody className="divide-line divide-y">
              {data?.users.map((u) => {
                const self = u.id === ctx?.user?.id
                return (
                  <tr key={u.id} className="align-top">
                    <td className="px-4 py-2.5">
                      <div className="text-ink font-medium">{u.name}</div>
                      <div className="text-ink-soft text-xs">{u.email}</div>
                      {u.invited ? (
                        <div className="text-xs text-amber-800">Added, hasn't signed in yet</div>
                      ) : null}
                    </td>
                    <td className="px-4 py-2.5">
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
                    <td className="px-4 py-2.5">
                      {u.role === 'author' ? (
                        <span className="text-muted text-xs">—</span>
                      ) : (
                        <LanguagesEditor
                          user={u}
                          onSave={(languages) => patch(u.id, { languages })}
                        />
                      )}
                    </td>
                    <td className="text-ink-soft px-4 py-2.5 text-xs">
                      <div>
                        {u.lastSeenAt ? `Seen ${timeAgo(u.lastSeenAt)}` : 'Never signed in'}
                      </div>
                      <div>
                        {u.submissions} submission{u.submissions === 1 ? '' : 's'}
                        {u.decisions ? ` · ${u.decisions} decisions` : ''}
                      </div>
                    </td>
                    <td className="px-4 py-2.5">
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
                        <div className="text-accent-700 mt-1 text-xs">Blocked</div>
                      ) : null}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </AdminFrame>
  )
}
