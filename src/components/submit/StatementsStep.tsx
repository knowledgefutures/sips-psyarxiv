/**
 * Step 5: the author's statements. Nothing is preselected (crum S10, the same default-button
 * problem as M3 on the author side); materials sit beside data and preregistration (S9); and
 * the license is CC BY or CC0, with no "no license" (S5).
 */
import { useQuery } from '@tanstack/react-query'

import { apiGet } from '~/lib/api-client'
import { licenseAllowedAfter, type SubmissionDetail } from '~/shared/submission'

import { Choice, LinksField, StepIntro, TextField } from './fields'
import { SupplementsField } from './SupplementsField'

type Assertion = 'available' | 'no' | 'not_applicable'
const ASSERTION_OPTIONS: { value: Assertion; label: string }[] = [
  { value: 'available', label: 'Available' },
  { value: 'no', label: 'Not available' },
  { value: 'not_applicable', label: 'Not applicable' },
]

const LICENSE_TEXT: Record<string, string> = {
  'CC BY 4.0':
    'You keep the copyright. Anyone may share and adapt the work for any purpose, provided they give credit. The most widely used option.',
  'CC0 1.0':
    'You waive copyright and dedicate the work to the public domain: anyone may use it without conditions, including without credit.',
}

interface License {
  id: string
  name: string
  shortName: string | null
  url: string | null
  selectable: boolean
}

export function StatementsStep({
  sub,
  editable,
  save,
}: {
  sub: SubmissionDetail
  editable: boolean
  save: (body: Record<string, unknown>) => void
}) {
  const { data } = useQuery<{ licenses: License[] }>({
    queryKey: ['licenses'],
    queryFn: () => apiGet('/api/v1/licenses'),
    staleTime: 10 * 60_000,
  })
  // A new version may move to a more permissive license, never back (#151).
  const selectable = (data?.licenses ?? []).filter((l) => l.selectable)
  const licenses = selectable.filter((l) => licenseAllowedAfter(sub.preprint?.licenseId, l.id))
  const narrowed = licenses.length < selectable.length

  return (
    <div className="space-y-8">
      <StepIntro title="Statements and license">
        All questions require an answer. No answers are preselected.
      </StepIntro>

      <section className="space-y-3">
        <Choice
          legend="Do any authors have a conflict of interest?"
          value={sub.hasCoi == null ? null : sub.hasCoi ? 'yes' : 'no'}
          options={[
            {
              value: 'no',
              label: 'No',
              description: 'No author has a competing interest to declare.',
            },
            {
              value: 'yes',
              label: 'Yes',
              description: 'Describe it below; it is shown on the preprint.',
            },
          ]}
          onChange={(v) => save({ hasCoi: v === 'yes' })}
          disabled={!editable}
        />
        {sub.hasCoi ? (
          <TextField
            label="Conflict of interest statement"
            value={sub.coiStatement ?? ''}
            onSave={(v) => save({ coiStatement: v })}
            multiline
            rows={3}
            disabled={!editable}
            required
          />
        ) : null}
      </section>

      {(
        [
          [
            'data',
            'Are the data available?',
            'Link to where the data are deposited (OSF, Dataverse, Zenodo, …).',
            'Data links',
          ],
          [
            'prereg',
            'Was the study preregistered?',
            'Link to the preregistration. For a Registered Report, link to the accepted Stage 1 protocol.',
            'Preregistration links',
          ],
          [
            'materials',
            'Are the materials or code available?',
            'For example, stimuli, questionnaires, or analysis code.',
            'Materials links',
          ],
        ] as const
      ).map(([key, legend, hint, linksLabel]) => {
        const status = sub[`${key}Status`] as Assertion | null
        const links = sub[`${key}Links`]
        return (
          <section key={key}>
            <Choice
              legend={legend}
              hint={hint}
              value={status}
              options={ASSERTION_OPTIONS}
              onChange={(v) => save({ [`${key}Status`]: v })}
              disabled={!editable}
            />
            {status === 'available' ? (
              <LinksField
                label={linksLabel}
                links={links}
                onSave={(l) => save({ [`${key}Links`]: l })}
                disabled={!editable}
                required
              />
            ) : null}
          </section>
        )
      })}

      <section>
        <SupplementsField
          links={sub.supplementLinks ?? []}
          onSave={(l) => save({ supplementLinks: l })}
          disabled={!editable}
        />
      </section>

      <section>
        <Choice
          legend="License"
          hint={
            narrowed
              ? 'The license under which readers may reuse the preprint. Earlier versions are CC0, and a license can only become more permissive, so new versions stay CC0.'
              : 'The license under which readers may reuse the preprint.'
          }
          value={sub.licenseId}
          options={licenses.map((l) => ({
            value: l.id,
            label: l.shortName ?? l.name,
            description: (
              <>
                {LICENSE_TEXT[l.shortName ?? ''] ?? l.name}
                {l.url ? (
                  <>
                    {' '}
                    <a
                      className="link"
                      // The summary page, not the legal code
                      href={l.url.replace(/legalcode$/, '')}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Read the license
                    </a>
                  </>
                ) : null}
              </>
            ),
          }))}
          onChange={(v) => save({ licenseId: v })}
          disabled={!editable}
        />
      </section>
    </div>
  )
}
