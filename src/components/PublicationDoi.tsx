import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'

import { api } from '~/lib/api-client'
import { doiUrl } from '~/lib/catalog'

/**
 * The DOI of the published version a preprint became (a journal article, a chapter, a report). The submitter adds or changes it on My
 * preprints without moderation, and moderators can correct it; it shows on the preprint page
 * and in the API.
 */
export function PublicationDoi({
  preprintId,
  publicationDoi,
  invalidate,
}: {
  preprintId: string
  publicationDoi: string | null
  /** The query to refresh after saving. */
  invalidate: readonly unknown[]
}) {
  const qc = useQueryClient()
  const id = useId()
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(publicationDoi ?? '')
  const save = useMutation({
    mutationFn: (doi: string | null) =>
      api(`/api/submissions/preprints/${preprintId}/publication-doi`, {
        method: 'PUT',
        body: { publicationDoi: doi },
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: invalidate })
      setEditing(false)
    },
  })

  if (!editing) {
    return (
      <p className="text-ink-soft mt-2 text-sm">
        {publicationDoi ? (
          <>
            Published as{' '}
            <a
              className="link break-all"
              href={doiUrl(publicationDoi)}
              target="_blank"
              rel="noreferrer"
            >
              {doiUrl(publicationDoi)}
            </a>{' '}
            <button
              type="button"
              className="btn-link"
              onClick={() => {
                setValue(publicationDoi ?? '')
                setEditing(true)
              }}
            >
              Change<span className="sr-only"> the DOI of the published version</span>
            </button>
          </>
        ) : (
          <button type="button" className="btn-link" onClick={() => setEditing(true)}>
            Published elsewhere? Add its DOI
          </button>
        )}
      </p>
    )
  }

  return (
    <form
      className="mt-2 flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        save.mutate(value.trim() || null)
      }}
    >
      <div className="min-w-0 flex-1 basis-64">
        <label htmlFor={id} className="label">
          Journal article DOI
        </label>
        <input
          id={id}
          className="input"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="10.1037/abc0000123"
          aria-describedby={`${id}-hint`}
        />
        <p id={`${id}-hint`} className="text-muted mt-1 text-xs">
          Shown on the preprint page and in the API. Leave it empty to remove it.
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
