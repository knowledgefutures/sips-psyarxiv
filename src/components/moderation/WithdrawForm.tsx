/**
 * Shared form for withdrawal decisions: a vague public reason for the banner, and a specific
 * message that goes privately to the authors (crum W2). Canned messages of the given kind fill
 * both.
 */
import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import { apiGet } from '~/lib/api-client'

import { fill } from './DecisionPanel'
import type { Template } from './types'

export interface WithdrawDraft {
  templateId: string | null
  publicReason: string
  message: string
  privateNote: string
}

export const EMPTY_WITHDRAW: WithdrawDraft = {
  templateId: null,
  publicReason: '',
  message: '',
  privateNote: '',
}

export function WithdrawFields({
  kind,
  draft,
  setDraft,
  vars,
  showPublic,
  messageLabel,
}: {
  kind: 'withdraw' | 'approve_withdrawal' | 'decline_withdrawal'
  draft: WithdrawDraft
  setDraft: (d: WithdrawDraft) => void
  vars: Record<string, string>
  showPublic: boolean
  messageLabel: string
}) {
  const { data } = useQuery({
    queryKey: ['templates', kind],
    queryFn: () => apiGet<{ templates: Template[] }>(`/api/moderation/templates?kind=${kind}`),
    staleTime: 300_000,
  })
  const templates = data?.templates ?? []
  const [prefix] = useState(kind)

  useEffect(() => {
    if (draft.message || !templates.length) return
    const t = templates[0]!
    setDraft({
      ...draft,
      templateId: t.id,
      publicReason: t.publicReason ?? draft.publicReason,
      message: fill(t.body, vars),
    })
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [templates])

  return (
    <div className="space-y-3">
      <div>
        <label htmlFor={`${prefix}-tpl`} className="label">
          Canned message
        </label>
        <select
          id={`${prefix}-tpl`}
          className="input"
          value={draft.templateId ?? ''}
          onChange={(e) => {
            const t = templates.find((x) => x.id === e.target.value)
            setDraft(
              t
                ? {
                    ...draft,
                    templateId: t.id,
                    publicReason: t.publicReason ?? draft.publicReason,
                    message: fill(t.body, vars),
                  }
                : { ...draft, templateId: null },
            )
          }}
        >
          <option value="">Write my own</option>
          {templates.map((t) => (
            <option key={t.id} value={t.id}>
              {t.title}
            </option>
          ))}
        </select>
      </div>
      {showPublic ? (
        <div>
          <label htmlFor={`${prefix}-public`} className="label">
            Public reason{' '}
            <span className="text-muted font-normal">(shown in the banner on its page)</span>
          </label>
          <input
            id={`${prefix}-public`}
            className="input"
            value={draft.publicReason}
            onChange={(e) => setDraft({ ...draft, publicReason: e.target.value })}
            placeholder="e.g. Withdrawn at the authors' request"
          />
          <p className="hint">
            Keep it short and general. The specifics go in the private message below.
          </p>
        </div>
      ) : null}
      <div>
        <label htmlFor={`${prefix}-msg`} className="label">
          {messageLabel} <span className="text-muted font-normal">(private)</span>
        </label>
        <textarea
          id={`${prefix}-msg`}
          className="input min-h-36 text-sm leading-relaxed"
          value={draft.message}
          onChange={(e) => setDraft({ ...draft, message: e.target.value })}
        />
      </div>
      <div>
        <label htmlFor={`${prefix}-note`} className="label">
          Note for moderators <span className="text-muted font-normal">(not sent)</span>
        </label>
        <textarea
          id={`${prefix}-note`}
          className="input min-h-14 text-sm"
          value={draft.privateNote}
          onChange={(e) => setDraft({ ...draft, privateNote: e.target.value })}
        />
      </div>
    </div>
  )
}
