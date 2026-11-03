/**
 * OSF claims, for admins (src/worker/osf-claim.ts). People claim their OSF-era preprints by
 * signing in with OSF or a verified ORCID; this is for the rest: a claim that stopped because the
 * OSF person already belongs to another account, and claiming by hand for a merged OSF account
 * or someone who lost access to theirs.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { Section, Table, TBODY, TD, TH, THEAD_ROW } from '~/components/admin/AdminNav'
import { ErrorNote, formatDate } from '~/components/ui'
import { apiGet, apiPost } from '~/lib/api-client'

interface Conflict {
  id: string
  kind: 'osf.claim_conflict' | 'osf.guid_conflict'
  at: string
  userName: string | null
  userEmail: string | null
  personId: string | null
  guid: string | null
  linkedToName: string | null
  linkedToEmail: string | null
}

interface ClaimResult {
  people: string[]
  preprints: number
}

export function OsfClaims() {
  const qc = useQueryClient()
  const conflicts = useQuery<{ conflicts: Conflict[] }>({
    queryKey: ['admin-osf-claims'],
    queryFn: () => apiGet('/api/admin/osf/claims'),
  })
  const [personId, setPersonId] = useState('')
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<string | null>(null)
  const [error, setError] = useState<unknown>(null)

  return (
    <Section
      title="OSF claims"
      hint="People get their OSF preprints by signing in with OSF, or with an ORCID OSF verified. Claims that stopped are listed here; claim by hand for a merged OSF account or lost access."
    >
      <form
        className="card mb-4 flex flex-wrap items-end gap-3 p-4"
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          setError(null)
          setResult(null)
          try {
            const r = await apiPost<ClaimResult>('/api/admin/osf/claims', {
              personId: personId.trim(),
              email: email.trim(),
            })
            setResult(
              r.people.length || r.preprints
                ? `Claimed: ${r.preprints} ${r.preprints === 1 ? 'preprint' : 'preprints'}.`
                : 'Nothing new to claim: that person already belongs to that account.',
            )
            setPersonId('')
            void qc.invalidateQueries({ queryKey: ['admin-osf-claims'] })
          } catch (err) {
            setError(err)
          } finally {
            setBusy(false)
          }
        }}
      >
        <div>
          <label htmlFor="claim-person" className="label">
            OSF person
          </label>
          <input
            id="claim-person"
            className="input font-mono"
            placeholder="osf:abc12"
            required
            value={personId}
            onChange={(e) => setPersonId(e.target.value)}
          />
        </div>
        <div className="min-w-56 flex-1">
          <label htmlFor="claim-email" className="label">
            Account email
          </label>
          <input
            id="claim-email"
            className="input"
            type="email"
            placeholder="someone@example.org"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <button className="btn btn-primary" disabled={busy}>
          {busy ? 'Claiming…' : 'Claim'}
        </button>
        {result ? (
          <p className="text-ink-soft w-full text-sm" role="status">
            {result}
          </p>
        ) : null}
        {error ? (
          <div className="w-full">
            <ErrorNote error={error} />
          </div>
        ) : null}
      </form>

      {conflicts.error ? (
        <ErrorNote error={conflicts.error} />
      ) : conflicts.data?.conflicts.length ? (
        <Table caption="OSF claims that stopped">
          <thead>
            <tr className={THEAD_ROW}>
              <th className={TH}>When</th>
              <th className={TH}>Signed in</th>
              <th className={TH}>Matched</th>
              <th className={TH}>Already belongs to</th>
            </tr>
          </thead>
          <tbody className={TBODY}>
            {conflicts.data.conflicts.map((k) => (
              <tr key={k.id}>
                <td className={TD}>{formatDate(k.at)}</td>
                <td className={TD}>
                  {k.userName ?? '–'}
                  <div className="text-muted text-xs">{k.userEmail}</div>
                </td>
                <td className={`${TD} font-mono`}>
                  {k.personId ?? (k.guid ? `OSF GUID ${k.guid}` : '–')}
                </td>
                <td className={TD}>
                  {k.linkedToName ?? '–'}
                  <div className="text-muted text-xs">{k.linkedToEmail}</div>
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      ) : conflicts.data ? (
        <p className="text-muted text-sm">No stopped claims.</p>
      ) : null}
    </Section>
  )
}
