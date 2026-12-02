import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'

import { api } from '~/lib/api-client'

/**
 * A posted preprint's keywords. Like the journal article DOI they sit around the paper, not in
 * it, so whoever may update the preprint changes them here without a new version (#190).
 */
export function PreprintKeywords({
  preprintId,
  keywords,
  invalidate,
}: {
  preprintId: string
  keywords: string[]
  /** The query to refresh after saving. */
  invalidate: readonly unknown[]
}) {
  const qc = useQueryClient()
  const id = useId()
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(keywords.join(', '))
  const save = useMutation({
    mutationFn: (list: string[]) =>
      api(`/api/submissions/preprints/${preprintId}/keywords`, {
        method: 'PUT',
        body: { keywords: list },
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: invalidate })
      setEditing(false)
    },
  })

  if (!editing) {
    return (
      <p className="text-ink-soft mt-2 text-sm">
        {keywords.length ? <>Keywords: {keywords.join(', ')} </> : null}
        <button
          type="button"
          className="btn-link"
          onClick={() => {
            setValue(keywords.join(', '))
            setEditing(true)
          }}
        >
          {keywords.length ? (
            <>
              Edit<span className="sr-only"> keywords</span>
            </>
          ) : (
            'Add keywords'
          )}
        </button>
      </p>
    )
  }

  return (
    <form
      className="mt-2 flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        save.mutate(
          value
            .split(',')
            .map((k) => k.trim())
            .filter(Boolean),
        )
      }}
    >
      <div className="min-w-0 flex-1 basis-64">
        <label htmlFor={id} className="label">
          Keywords
        </label>
        <input
          id={id}
          className="input"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="working memory, children, replication"
          // Opened by the Edit button, so the cursor goes where the typing will be.
          // oxlint-disable-next-line jsx-a11y/no-autofocus
          autoFocus
          aria-describedby={`${id}-hint`}
        />
        <p id={`${id}-hint`} className="text-muted mt-1 text-xs">
          Separate with commas. Up to 20. Changing keywords does not make a new version.
        </p>
      </div>
      <button type="submit" className="btn btn-primary btn-sm" disabled={save.isPending}>
        {save.isPending ? 'Saving…' : 'Save'}
      </button>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(false)}>
        Cancel
      </button>
      {save.error ? (
        <p role="alert" className="text-accent-700 w-full text-sm">
          {save.error instanceof Error ? save.error.message : String(save.error)}
        </p>
      ) : null}
    </form>
  )
}
