/** Step 2: title, abstract, language, keywords, publication DOI, and for versions what changed. */
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useId, useState } from 'react'

import { apiGet } from '~/lib/api-client'
import { useDebounced } from '~/lib/debounce'
import { splitKeywords } from '~/shared/keywords'
import { LANGUAGES, MAX_ABSTRACT, MIN_ABSTRACT, type SubmissionDetail } from '~/shared/submission'

import { StepIntro, TextField } from './fields'

export function DetailsStep({
  sub,
  editable,
  save,
}: {
  sub: SubmissionDetail
  editable: boolean
  save: (body: Record<string, unknown>) => void
}) {
  const langId = useId()
  const tagsId = useId()
  const joined = sub.tags.join(', ')
  const [tags, setTags] = useState(joined)
  const [seen, setSeen] = useState(joined)
  if (joined !== seen) {
    setSeen(joined)
    setTags(joined)
  }
  const [typing, setTyping] = useState(false)

  const commit = (s: string) => {
    const list = splitKeywords(s)
    if (list.join('|') !== sub.tags.join('|')) save({ tags: list })
  }
  // Suggestions for the keyword being typed: the text after the last comma.
  const term = tags.split(/[,;]/).at(-1)?.trim() ?? ''
  // Asked once typing pauses, not per letter: each request counts against the API's rate limit.
  const asked = useDebounced(term.toLowerCase(), 300)
  const have = new Set(splitKeywords(tags).map((t) => t.toLowerCase()))
  const suggest = useQuery({
    queryKey: ['keyword-suggestions', asked],
    queryFn: () =>
      apiGet<{ keywords: { keyword: string; count: number }[] }>(
        `/api/v1/keywords?q=${encodeURIComponent(asked)}`,
      ),
    enabled: editable && typing && asked.length >= 2,
    retry: false,
    staleTime: 3_600_000,
    placeholderData: keepPreviousData,
  })
  const suggestions =
    typing && term.length >= 2
      ? (suggest.data?.keywords ?? []).filter(
          (k) => !have.has(k.keyword) || k.keyword === term.toLowerCase(),
        )
      : []
  const choose = (keyword: string) => {
    const before = tags.slice(0, Math.max(tags.lastIndexOf(','), tags.lastIndexOf(';')) + 1)
    const next = `${before}${before ? ' ' : ''}${keyword}, `
    setTags(next)
    commit(next)
  }

  return (
    <div className="space-y-5">
      <StepIntro title="Details">
        Use the title and abstract exactly as they appear in the manuscript: moderators check that
        they match.
      </StepIntro>

      {sub.preprint ? (
        <TextField
          label={`What changed in version ${sub.preprint.currentVersion + 1}`}
          value={sub.changeNote ?? ''}
          onSave={(v) => save({ changeNote: v })}
          multiline
          rows={3}
          disabled={!editable}
          hint="Shown to moderators and on the version history, e.g. “Added a contact email; corrected Table 2.”"
        />
      ) : null}

      <TextField
        label="Title"
        value={sub.title}
        onSave={(v) => save({ title: v })}
        disabled={!editable}
        required
      />
      <TextField
        label="Abstract"
        value={sub.abstract}
        onSave={(v) => save({ abstract: v })}
        multiline
        rows={10}
        maxLength={MAX_ABSTRACT}
        hint={`At least ${MIN_ABSTRACT} characters; ideally 100 to 250 words.`}
        disabled={!editable}
        required
      />

      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <label htmlFor={langId} className="label">
            Language of the manuscript
          </label>
          <select
            id={langId}
            className="input"
            value={sub.language}
            disabled={!editable}
            onChange={(e) => save({ language: e.target.value })}
          >
            {LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.name}
              </option>
            ))}
          </select>
          <p className="hint">
            Manuscripts in any language are accepted. Moderators use it to find a colleague who
            reads the language.
          </p>
        </div>
        <div>
          <label htmlFor={tagsId} className="label">
            Keywords
          </label>
          <input
            id={tagsId}
            className="input"
            value={tags}
            disabled={!editable}
            placeholder="working memory, children, replication"
            onChange={(e) => {
              setTags(e.target.value)
              setTyping(true)
            }}
            onBlur={() => {
              setTyping(false)
              commit(tags)
            }}
            aria-describedby={`${tagsId}-hint`}
          />
          {suggestions.length ? (
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-sm">
              <span className="text-muted text-xs">Used on PsyArXiv:</span>
              {suggestions.map((k) => (
                <button
                  key={k.keyword}
                  type="button"
                  className="badge border-line bg-surface hover:border-brand-300 cursor-pointer"
                  // Keep focus in the field, so choosing doesn't first save the half-typed word.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(k.keyword)}
                  aria-label={`Use keyword ${k.keyword}, on ${k.count} preprints`}
                >
                  {k.keyword} <span className="text-muted tabular-nums">{k.count}</span>
                </button>
              ))}
            </div>
          ) : null}
          <p id={`${tagsId}-hint`} className="hint">
            Separate with commas. Up to 20. Keywords already used on PsyArXiv are suggested as you
            type.
          </p>
        </div>
      </div>

      <TextField
        label="Journal article DOI (optional)"
        value={sub.publicationDoi ?? ''}
        onSave={(v) => save({ publicationDoi: v || null })}
        disabled={!editable}
        placeholder="10.1037/abc0000123"
        hint="If this preprint has since been published in a journal, the journal article DOI links readers to the journal article version of this preprint. You can also add it later under My preprints, without a new version."
      />
    </div>
  )
}
