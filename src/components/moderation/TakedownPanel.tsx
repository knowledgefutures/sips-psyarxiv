/**
 * Withdraw, remove the files of, restore, or purge a preprint, on the staff preprint page (beta
 * feedback #82, #148; Kailey and Katie, 2026-12-01). All for admins only; moderators see the state
 * and who to ask. Each form says what will and will not happen before anything is sent.
 *
 *  - Withdraw: the authors' or an admin's retraction. The page stays, with a banner; the title
 *    reads "Withdrawn: …" in the metadata and at Crossref. "Also remove the files" takes the
 *    download and reader off the page, with a category for staff.
 *  - Remove the files: of a preprint already withdrawn with its files kept.
 *  - Restore: a withdrawal made here, until purged, back to posted, files and all, with a note.
 *  - Purge: delete removed files for good and clear the content.
 */
import { useState } from 'react'

import { Notice, formatDate } from '~/components/ui'
import { apiPost } from '~/lib/api-client'

import { Badge, Panel } from './frame'
import { EMPTY_WITHDRAW, WithdrawFields, type WithdrawDraft } from './WithdrawForm'

export interface TakedownPreprint {
  id: string
  title: string
  state: 'published' | 'withdrawn'
  withdrawnAt: string | null
  withdrawalReason: string | null
  purgedAt: string | null
  authors: { name: string }[]
}

/** Staff-only details of a withdrawal (`GET /api/moderation/preprints/:id`). */
export interface Takedown {
  filesRemovedAt: string | null
  removalCategory: string | null
  restorable: boolean
}

/** Why the files were removed: for staff only, never shown publicly. */
export const REMOVAL_CATEGORY_LABELS: Record<string, string> = {
  person: 'Risk to a person',
  public: 'Risk to the public',
  legal: 'Copyright or legal',
  other: 'Other',
  osf: 'Withdrawn on OSF',
}
const CHOOSABLE = ['person', 'public', 'legal', 'other'] as const
export type RemovalChoice = (typeof CHOOSABLE)[number]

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
  'Nothing is deleted. Unless you also remove the files, they stay readable and downloadable.',
  'Earlier versions stay listed on the page, and the DOI keeps resolving to it.',
]
export const REMOVE_FILES_WILL = [
  'The download and reader leave the page, which says "The files are no longer available." The banner, title, authors, and abstract stay.',
  'The files are readable by admins only, until an admin purges them, which deletes them for good.',
  'The category is for staff only.',
]

/**
 * "Also remove the files", with the staff-only category: on the withdraw form and when approving
 * an author's withdrawal request.
 */
export function RemoveFilesField({
  value,
  onChange,
  idPrefix,
}: {
  value: RemovalChoice | null
  onChange: (v: RemovalChoice | null) => void
  idPrefix: string
}) {
  return (
    <div className="border-line mt-3 rounded-md border p-3 text-sm">
      <label className="flex items-center gap-2 font-medium">
        <input
          type="checkbox"
          checked={value != null}
          onChange={(e) => onChange(e.target.checked ? 'other' : null)}
        />
        Also remove the files
      </label>
      {value != null ? (
        <div className="mt-2">
          <label htmlFor={`${idPrefix}-category`} className="label">
            Why <span className="text-muted font-normal">(staff only)</span>
          </label>
          <select
            id={`${idPrefix}-category`}
            className="input"
            value={value}
            onChange={(e) => onChange(e.target.value as RemovalChoice)}
          >
            {CHOOSABLE.map((k) => (
              <option key={k} value={k}>
                {REMOVAL_CATEGORY_LABELS[k]}
              </option>
            ))}
          </select>
          <ul className="text-ink-soft mt-2 list-disc space-y-0.5 pl-4 text-xs">
            {REMOVE_FILES_WILL.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}

/** A second click before anything irreversible or public. */
function Confirmed({
  label,
  question,
  busyLabel,
  onConfirm,
}: {
  label: string
  question: string
  busyLabel: string
  onConfirm: () => Promise<void>
}) {
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const run = async () => {
    setBusy(true)
    try {
      await onConfirm()
    } finally {
      setBusy(false)
      setConfirming(false)
    }
  }
  return confirming ? (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-xs">{question}</span>
      <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={run}>
        {busy ? busyLabel : 'Yes'}
      </button>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirming(false)}>
        Cancel
      </button>
    </div>
  ) : (
    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setConfirming(true)}>
      {label}
    </button>
  )
}

export function TakedownPanel({
  p,
  takedown,
  isAdmin,
  onDone,
}: {
  p: TakedownPreprint
  takedown: Takedown
  isAdmin: boolean
  onDone: (message: string) => void
}) {
  const [mode, setMode] = useState<'withdraw' | 'remove-files' | 'restore' | null>(null)
  const [draft, setDraft] = useState<WithdrawDraft>(EMPTY_WITHDRAW)
  const [removeFiles, setRemoveFiles] = useState<RemovalChoice | null>(null)
  const [category, setCategory] = useState<RemovalChoice>('other')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const run = async (fn: () => Promise<string>) => {
    setBusy(true)
    setErr(null)
    try {
      onDone(await fn())
      setMode(null)
      setNote('')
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
          removeFiles,
        },
      )
      return `Withdrawn${removeFiles ? ', with its files removed' : ''}. ${res.notified ? `${res.notified} author${res.notified === 1 ? '' : 's'} notified.` : 'No author emails on record (imported from OSF).'}`
    })

  const removeTheFiles = () =>
    run(async () => {
      await apiPost(`/api/moderation/preprints/${p.id}/remove-files`, {
        category,
        ...(note.trim() ? { privateNote: note.trim() } : {}),
      })
      return 'Files removed. The page no longer offers the download or reader.'
    })

  const restore = () =>
    run(async () => {
      await apiPost(`/api/moderation/preprints/${p.id}/restore`, { privateNote: note.trim() })
      return 'Restored. The preprint is posted again, and its DOI records are being updated.'
    })

  const purgeOne = async () => {
    setErr(null)
    try {
      const res = await apiPost<{ files: number }>(`/api/moderation/preprints/${p.id}/purge`)
      onDone(
        `Purged: ${res.files} file${res.files === 1 ? '' : 's'} deleted and the content cleared.`,
      )
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    }
  }

  const error = err ? (
    <Notice tone="error" className="mt-3">
      {err}
    </Notice>
  ) : null

  const filesRemoved = !!takedown.filesRemovedAt
  const status =
    p.state === 'withdrawn' ? (
      <Panel id="pp-withdrawn" title="Withdrawn" className="text-sm">
        <div className="flex flex-wrap gap-2">
          <Badge tone="danger">Withdrawn {formatDate(p.withdrawnAt)}</Badge>
          {filesRemoved ? <Badge tone="warning">Files removed</Badge> : null}
        </div>
        <p className="text-ink-soft mt-2">Public reason: {p.withdrawalReason ?? '–'}</p>
        {filesRemoved ? (
          <p className="text-ink-soft mt-1">
            Files removed {formatDate(takedown.filesRemovedAt)}
            {takedown.removalCategory
              ? ` (${REMOVAL_CATEGORY_LABELS[takedown.removalCategory] ?? takedown.removalCategory})`
              : ''}
            .{' '}
            {p.purgedAt
              ? `Content purged ${formatDate(p.purgedAt)}.`
              : 'Admins can still read them until they are purged.'}
          </p>
        ) : (
          <p className="text-ink-soft mt-1">Its files are still available.</p>
        )}
        {error}
        {isAdmin ? (
          <div className="mt-3 flex flex-wrap gap-2">
            {takedown.restorable ? (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setMode('restore')}
              >
                Restore…
              </button>
            ) : null}
            {!filesRemoved ? (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setMode('remove-files')}
              >
                Remove the files…
              </button>
            ) : null}
            {filesRemoved && !p.purgedAt ? (
              <Confirmed
                label="Purge now…"
                question="Delete its files and clear its content for good?"
                busyLabel="Purging…"
                onConfirm={purgeOne}
              />
            ) : null}
          </div>
        ) : null}
      </Panel>
    ) : null

  if (!isAdmin) {
    return (
      status ?? (
        <p className="text-muted text-xs">
          Only admins can withdraw a preprint. Ask an admin, or reply on a withdrawal request.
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
        <RemoveFilesField value={removeFiles} onChange={setRemoveFiles} idPrefix="wd" />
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

  if (mode === 'remove-files') {
    return (
      <Panel id="pp-remove-files" title="Remove the files">
        <WillWont
          will={REMOVE_FILES_WILL}
          wont={[
            'The withdrawal and its public reason stay as they are.',
            'No email goes to the authors; write to them yourself if needed.',
          ]}
        />
        <label htmlFor="rf-category" className="label">
          Why <span className="text-muted font-normal">(staff only)</span>
        </label>
        <select
          id="rf-category"
          className="input"
          value={category}
          onChange={(e) => setCategory(e.target.value as RemovalChoice)}
        >
          {CHOOSABLE.map((k) => (
            <option key={k} value={k}>
              {REMOVAL_CATEGORY_LABELS[k]}
            </option>
          ))}
        </select>
        <label htmlFor="rf-note" className="label mt-3">
          Note for staff <span className="text-muted font-normal">(not public)</span>
        </label>
        <textarea
          id="rf-note"
          className="input min-h-14 text-sm"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        {error}
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            className="btn btn-danger flex-1"
            disabled={busy}
            onClick={removeTheFiles}
          >
            {busy ? 'Removing…' : 'Remove the files'}
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => setMode(null)}>
            Cancel
          </button>
        </div>
      </Panel>
    )
  }

  if (mode === 'restore') {
    return (
      <Panel id="pp-restore" title="Restore this preprint">
        <WillWont
          will={[
            'The preprint is posted again: the banner goes, and its title no longer reads "Withdrawn: …".',
            filesRemoved
              ? 'Its files come back: the download and reader return to the page.'
              : 'Its files stay available.',
            'Its DOI metadata at Crossref is updated to drop the withdrawn status.',
            'The restore and your note are kept in its history.',
          ]}
          wont={[
            'No email goes to the authors; write to them yourself if needed.',
            'Versions withdrawn before this withdrawal stay withdrawn.',
          ]}
        />
        <label htmlFor="rs-note" className="label">
          Why it is restored <span className="text-muted font-normal">(staff only)</span>
        </label>
        <textarea
          id="rs-note"
          className="input min-h-14 text-sm"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        {error}
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            className="btn btn-primary flex-1"
            disabled={busy || note.trim().length < 3}
            onClick={restore}
          >
            {busy ? 'Restoring…' : 'Restore preprint'}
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
    </div>
  )
}
