/**
 * Co-authors' access to a posted preprint (SIPS, 2026-12-02): the authors of its latest version,
 * each able to edit or only view. The submitter keeps full access and isn't listed as a choice.
 * Shown to whoever may manage the preprint, under My preprints.
 */
import { Users } from 'lucide-react'
import { useState } from 'react'

import { ErrorNote, Loading } from '~/components/ui'

import { usePreprintPeople, useSetPreprintAccess } from './api'

export function PreprintPeople({ preprintId }: { preprintId: string }) {
  const [open, setOpen] = useState(false)
  const q = usePreprintPeople(preprintId, open)
  const write = useSetPreprintAccess(preprintId)
  const panelId = `people-${preprintId}`

  return (
    <div className="mt-2">
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen(!open)}
      >
        <Users className="h-3.5 w-3.5" aria-hidden="true" /> Co-authors&rsquo; access
      </button>
      {open ? (
        <div id={panelId} className="border-line mt-2 max-w-2xl rounded-md border p-3">
          {q.isLoading ? (
            <Loading label="Loading the authors" rows={2} />
          ) : q.error ? (
            <ErrorNote error={q.error} />
          ) : !q.data?.people.length ? (
            <p className="text-muted m-0 text-sm">
              This preprint was posted on OSF, where its contributors&rsquo; permissions were set.
            </p>
          ) : (
            <>
              <ul className="divide-line divide-y">
                {q.data.people.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                    <div className="min-w-0 flex-1">
                      <div className="text-ink text-sm font-medium">{p.name}</div>
                      <div className="text-muted text-xs">
                        {p.email ?? 'No email'}
                        {p.submitter ? '' : p.signedIn ? ' · Signed in' : ' · Not signed in yet'}
                      </div>
                    </div>
                    {p.submitter ? (
                      <span className="text-muted text-sm">Submitter, full access</span>
                    ) : (
                      <>
                        <label htmlFor={`${panelId}-${p.id}`} className="sr-only">
                          Access for {p.name}
                        </label>
                        <select
                          id={`${panelId}-${p.id}`}
                          className="input w-auto py-1 text-sm"
                          value={p.access}
                          disabled={write.isPending}
                          onChange={(e) =>
                            write.mutate([
                              { id: p.id, access: e.target.value === 'edit' ? 'edit' : 'view' },
                            ])
                          }
                        >
                          <option value="view">Can view</option>
                          <option value="edit">Can edit</option>
                        </select>
                      </>
                    )}
                  </li>
                ))}
              </ul>
              <p className="hint mt-2">
                A co-author gets this access when they sign in with the email listed here. Can edit
                may add versions, correct details, and request a withdrawal; can view lists it under
                their preprints.
              </p>
              {write.error ? <ErrorNote error={write.error} /> : null}
            </>
          )}
        </div>
      ) : null}
    </div>
  )
}
