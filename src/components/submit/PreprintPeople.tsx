/**
 * Manage co-author access to a posted preprint. For one with a version made here: the authors
 * of its latest version, each able to edit or only view, and its other OSF contributors; the
 * submitter keeps full access. For one from OSF only: its OSF contributors, whose access its admins change here; admins stay admins.
 * Shown under My preprints only where the user can change someone's access (`managesAccess`).
 */
import { Users } from 'lucide-react'
import { useState } from 'react'

import { ErrorNote, Loading } from '~/components/ui'
import type { PreprintPerson } from '~/shared/submission'

import { usePreprintPeople, useSetPreprintAccess } from './api'

export function PreprintPeople({ preprintId }: { preprintId: string }) {
  const [open, setOpen] = useState(false)
  const q = usePreprintPeople(preprintId, open)
  const write = useSetPreprintAccess(preprintId)
  const panelId = `people-${preprintId}`
  const osf = q.data?.source === 'osf'

  const status = (p: PreprintPerson) =>
    osf || p.id.startsWith('osf:')
      ? `${osf ? '' : 'Contributor on OSF · '}${p.signedIn ? 'Has an account here' : 'No account here yet'}`
      : `${p.email ?? (p.emailOnFile ? 'Address on file' : 'No email')}${p.submitter ? '' : p.signedIn ? ' · Signed in' : ' · Not signed in yet'}`

  return (
    <div className="mt-2">
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen(!open)}
      >
        <Users className="h-3.5 w-3.5" aria-hidden="true" /> Manage co-author access
      </button>
      {open ? (
        <div id={panelId} className="border-line mt-2 max-w-2xl rounded-md border p-3">
          {q.isLoading ? (
            <Loading label="Loading the authors" rows={2} />
          ) : q.error ? (
            <ErrorNote error={q.error} />
          ) : q.data ? (
            <>
              <ul className="divide-line divide-y">
                {q.data.people.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                    <div className="min-w-0 flex-1">
                      <div className="text-ink text-sm font-medium">{p.name}</div>
                      <div className="text-muted text-xs">{status(p)}</div>
                    </div>
                    {p.submitter ? (
                      <span className="text-muted text-sm">Submitter, full access</span>
                    ) : p.admin ? (
                      <span className="text-muted text-sm">Admin, full access</span>
                    ) : q.data!.canChange ? (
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
                    ) : (
                      <span className="text-muted text-sm">
                        {p.access === 'edit' ? 'Can edit' : 'Can view'}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
              <p className="hint mt-2">
                {osf
                  ? 'These are the preprint’s contributors from OSF. Can edit may update the preprint and request a withdrawal; can view lists it under their preprints. The access reaches each person once they connect their OSF account here.'
                  : 'A co-author gets this access when they sign in with the email listed here. Can edit may update the preprint and request a withdrawal; can view lists it under their preprints.'}{' '}
                Changing someone to can view cancels any update they have in progress.
              </p>
              {write.error ? <ErrorNote error={write.error} /> : null}
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
