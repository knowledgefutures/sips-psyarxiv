/**
 * Withdraw or remove a preprint, on the staff preprint page (beta feedback #82, #148). Both are
 * for admins only; moderators see the state and who to ask. Each form says what will and will
 * not happen before anything is sent.
 *
 *  - Withdraw: the authors' or an admin's retraction. The page and files stay, with a banner;
 *    the title reads "Withdrawn: …" in the metadata and at Crossref. Nothing is deleted.
 *  - Remove: a legal or ethical takedown. A tombstone, out of every list, files for admins only
 *    until an admin purges removed content.
 */
import { useState } from 'react'

import { Notice, formatDate } from '~/components/ui'
import { apiPost } from '~/lib/api-client'

import { Badge, Panel } from './frame'
import { EMPTY_WITHDRAW, WithdrawFields, type WithdrawDraft } from './WithdrawForm'

export interface TakedownPreprint {
  id: string
  title: string
  state: 'published' | 'withdrawn' | 'removed'
  withdrawnAt: string | null
  withdrawalReason: string | null
  removedAt: string | null
  removalReason: string | null
  purgedAt: string | null
  authors: { name: string }[]
}

function WillWont({ will, wont }: { will: string[]; wont: string[] }) {
  return (
    <div className="text-ink-soft mb-3 space-y-2 text-xs">
      <div>
        <div className="text-ink font-semibold">What happens</div>
        <ul className="mt-1 list-disc space-y-0.5 pl-4">
          {will.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      </div>
      <div>
        <div className="text-ink font-semibold">What does not</div>
        <ul className="mt-1 list-disc space-y-0.5 pl-4">
          {wont.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      </div>
    </div>
  )
}

export const WITHDRAW_WILL = [
  'The preprint keeps its page, with a banner at the top saying it was withdrawn and the public reason.',
  'Its title reads "Withdrawn: …" wherever it leaves the site: the page title, citation metadata, the API, and exports.',
  'Its DOI metadata at Crossref is updated to show the withdrawal, so indexes such as OpenAlex mark it as withdrawn.',
  'It drops out of the default search and stays listed under withdrawn preprints.',
]
export const WITHDRAW_WONT = [
  'Nothing is deleted. The files stay readable and downloadable.',
  'Earlier versions stay listed on the page, and the DOI keeps resolving to it.',
  'It cannot be undone here.',
]

const REMOVE_WILL = [
  'The page becomes a tombstone with only the dates, the DOI, and the public reason. The title, authors, abstract, and files are hidden.',
  'It leaves search, the API, bulk data, and search engines.',
  'Its DOI metadata at Crossref is updated to mark it as removed.',
  'Its files are readable by admins only, until an admin purges removed preprints, which deletes them for good.',
]
const REMOVE_WONT = [
  'No email goes to the authors; write to them yourself if needed.',
  'The DOI is not deleted: it resolves to the tombstone.',
  'It cannot be undone here.',
]

/** Purge this removed preprint now: delete its files and clear its content, after a second click. */
function PurgeOne({ id, onDone }: { id: string; onDone: (message: string) => void }) {
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const run = async () => {
    setBusy(true)
    setErr(null)
    try {
      const res = await apiPost<{ files: number }>(`/api/moderation/preprints/${id}/purge`)
      onDone(
        `Purged: ${res.files} file${res.files === 1 ? '' : 's'} deleted and the content cleared.`,
      )
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="mt-3">
      {confirming ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs">Delete its files and clear its content for good?</span>
          <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={run}>
            {busy ? 'Purging…' : 'Yes, purge'}
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setConfirming(false)}
          >
            Cancel
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => setConfirming(true)}
        >
          Purge now…
        </button>
      )}
      {err ? (
        <Notice tone="error" className="mt-2">
          {err}
        </Notice>
      ) : null}
    </div>
  )
}

export function TakedownPanel({
  p,
  isAdmin,
  onDone,
}: {
  p: TakedownPreprint
  isAdmin: boolean
  onDone: (message: string) => void
}) {
  const [mode, setMode] = useState<'withdraw' | 'remove' | null>(null)
  const [draft, setDraft] = useState<WithdrawDraft>(EMPTY_WITHDRAW)
  const [reason, setReason] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const run = async (fn: () => Promise<string>) => {
    setBusy(true)
    setErr(null)
    try {
      onDone(await fn())
      setMode(null)
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const withdraw = () =>
    run(async () => {
      const res = await apiPost<{ notified: number }>(
        `/api/moderation/preprints/${p.id}/withdraw`,
        {
          publicReason: draft.publicReason,
          ...(draft.message.trim() ? { message: draft.message.trim() } : {}),
          ...(draft.privateNote.trim() ? { privateNote: draft.privateNote.trim() } : {}),
          ...(draft.templateId ? { templateId: draft.templateId } : {}),
        },
      )
      return `Withdrawn. ${res.notified ? `${res.notified} author${res.notified === 1 ? '' : 's'} notified.` : 'No author emails on record (imported from OSF).'}`
    })

  const remove = () =>
    run(async () => {
      await apiPost(`/api/moderation/preprints/${p.id}/remove`, {
        publicReason: reason.trim(),
        ...(note.trim() ? { privateNote: note.trim() } : {}),
      })
      return 'Removed. The public page is now a tombstone.'
    })

  const error = err ? (
    <Notice tone="error" className="mt-3">
      {err}
    </Notice>
  ) : null

  const status =
    p.state === 'removed' ? (
      <Panel id="pp-removed" title="Removed" className="text-sm">
        <Badge tone="danger">Removed {formatDate(p.removedAt)}</Badge>
        <p className="text-ink-soft mt-2">Public reason: {p.removalReason ?? '–'}</p>
        <p className="text-ink-soft mt-1">
          {p.purgedAt
            ? `Content purged ${formatDate(p.purgedAt)}.`
            : 'Files are kept for admins until it is purged, here or with the others under Staff, Preprints, Removed.'}
        </p>
        {isAdmin && !p.purgedAt ? <PurgeOne id={p.id} onDone={onDone} /> : null}
      </Panel>
    ) : p.state === 'withdrawn' ? (
      <Panel id="pp-withdrawn" title="Withdrawn" className="text-sm">
        <Badge tone="danger">Withdrawn {formatDate(p.withdrawnAt)}</Badge>
        <p className="text-ink-soft mt-2">Public reason: {p.withdrawalReason ?? '–'}</p>
      </Panel>
    ) : null

  if (!isAdmin) {
    return (
      status ?? (
        <p className="text-muted text-xs">
          Only admins can withdraw or remove a preprint. Ask an admin, or reply on a withdrawal
          request.
        </p>
      )
    )
  }

  if (mode === 'withdraw') {
    return (
      <Panel id="pp-withdraw" title="Withdraw this preprint">
        <WillWont will={WITHDRAW_WILL} wont={WITHDRAW_WONT} />
        <WithdrawFields
          kind="withdraw"
          draft={draft}
          setDraft={setDraft}
          vars={{
            title: p.title,
            authorName: p.authors[0]?.name ?? 'author',
            url: `${window.location.origin}/preprint/${p.id}`,
          }}
          showPublic
          messageLabel="Message to the authors"
        />
        {error}
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            className="btn btn-danger flex-1"
            disabled={busy || !draft.publicReason.trim()}
            onClick={withdraw}
          >
            {busy ? 'Withdrawing…' : 'Withdraw preprint'}
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => setMode(null)}>
            Cancel
          </button>
        </div>
      </Panel>
    )
  }

  if (mode === 'remove') {
    return (
      <Panel id="pp-remove" title="Remove this preprint">
        <p className="mb-2 text-xs font-medium">
          For legal or ethical takedowns only: a court order, a copyright claim, personal data, or
          an ethics finding. Use Withdraw for everything else.
        </p>
        <WillWont will={REMOVE_WILL} wont={REMOVE_WONT} />
        <label htmlFor="rm-reason" className="label">
          Public reason <span className="text-muted font-normal">(shown on the tombstone)</span>
        </label>
        <input
          id="rm-reason"
          className="input"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="e.g. Removed for legal reasons"
        />
        <label htmlFor="rm-note" className="label mt-3">
          Note for staff <span className="text-muted font-normal">(not public)</span>
        </label>
        <textarea
          id="rm-note"
          className="input min-h-14 text-sm"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        {error}
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            className="btn btn-danger flex-1"
            disabled={busy || reason.trim().length < 3}
            onClick={remove}
          >
            {busy ? 'Removing…' : 'Remove preprint'}
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => setMode(null)}>
            Cancel
          </button>
        </div>
      </Panel>
    )
  }

  return (
    <div className="space-y-2">
      {status}
      {p.state === 'published' ? (
        <button type="button" className="btn btn-danger w-full" onClick={() => setMode('withdraw')}>
          Withdraw this preprint…
        </button>
      ) : null}
      {p.state !== 'removed' ? (
        <button
          type="button"
          className="btn btn-secondary w-full"
          onClick={() => setMode('remove')}
        >
          Remove (legal or ethical takedown)…
        </button>
      ) : null}
    </div>
  )
}
