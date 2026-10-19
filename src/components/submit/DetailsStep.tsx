/** Step 2: title, abstract, language, keywords, publication DOI, and for versions what changed. */
import { useId, useState } from 'react'

import { LANGUAGES, MAX_ABSTRACT, type SubmissionDetail } from '~/shared/submission'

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
            Manuscripts in any language are accepted. The language determines which moderators
            review the submission.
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
            onChange={(e) => setTags(e.target.value)}
            onBlur={() => {
              const list = [
                ...new Set(
                  tags
                    .split(/[,;]/)
                    .map((t) => t.trim())
                    .filter(Boolean),
                ),
              ]
              if (list.join('|') !== sub.tags.join('|')) save({ tags: list })
            }}
          />
          <p className="hint">Separate with commas. Up to 20.</p>
        </div>
      </div>

      <TextField
        label="Published article DOI (optional)"
        value={sub.publicationDoi ?? ''}
        onSave={(v) => save({ publicationDoi: v || null })}
        disabled={!editable}
        placeholder="10.1037/abc0000123"
        hint="If this preprint has since been published in a journal, its DOI links readers to the published version. You can add it later with a new version."
      />
    </div>
  )
}
