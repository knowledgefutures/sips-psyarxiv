/** Data hooks for the author pages. Every write returns the fresh submission, which replaces the cached one. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef } from 'react'

import { api, ApiError, apiGet } from '~/lib/api-client'
import type { DeclarationAnswers, DeclarationSet } from '~/shared/declarations'
import type {
  MyPreprintRow,
  MySubmissionRow,
  OsfClaimNotice,
  PreprintAuthorView,
  PreprintPeopleList,
  SubmissionAuthor,
  SubmissionDetail,
  TimelineEntry,
  WithdrawalThread,
} from '~/shared/submission'

export const submissionKey = (id: string) => ['submission', id]

export function useSubmission(id: string) {
  return useQuery<SubmissionDetail>({
    queryKey: submissionKey(id),
    queryFn: () => apiGet<SubmissionDetail>(`/api/submissions/${id}`),
  })
}

export function useMine() {
  return useQuery<{
    submissions: MySubmissionRow[]
    preprints: MyPreprintRow[]
    osfClaim?: OsfClaimNotice | null
  }>({
    queryKey: ['my-submissions'],
    queryFn: () => apiGet('/api/submissions'),
  })
}

/**
 * The signed-in viewer as an author of one preprint, for the bar on its public page. Asked only
 * when someone is signed in (`enabled`), so anonymous readers never reach the database.
 */
export function usePreprintAuthor(preprintId: string, enabled: boolean) {
  return useQuery<PreprintAuthorView>({
    queryKey: ['preprint-author', preprintId],
    queryFn: () =>
      apiGet<PreprintAuthorView>(
        `/api/submissions/preprints/${encodeURIComponent(preprintId)}/author`,
      ),
    enabled,
  })
}

/** The declarations asked before submitting, in their current wording. */
export function useDeclarations(enabled = true) {
  return useQuery<DeclarationSet>({
    queryKey: ['declarations'],
    queryFn: () => apiGet('/api/submissions/declarations'),
    enabled,
  })
}

/** The authors of a posted preprint's latest version and their access. */
export function usePreprintPeople(preprintId: string, enabled: boolean) {
  return useQuery<PreprintPeopleList>({
    queryKey: ['preprint-people', preprintId],
    queryFn: () => apiGet(`/api/submissions/preprints/${preprintId}/people`),
    enabled,
  })
}

export function useSetPreprintAccess(preprintId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (people: { id: string; access: 'edit' | 'view' }[]) =>
      api<PreprintPeopleList>(`/api/submissions/preprints/${preprintId}/people`, {
        method: 'PUT',
        body: { people },
      }),
    onSuccess: (data) => qc.setQueryData(['preprint-people', preprintId], data),
  })
}

export function useTimeline(id: string) {
  return useQuery<{ timeline: TimelineEntry[] }>({
    queryKey: ['submission-timeline', id],
    queryFn: () => apiGet(`/api/submissions/${id}/timeline`),
  })
}

export function useWithdrawal(id: string | null) {
  return useQuery<WithdrawalThread>({
    queryKey: ['withdrawal', id],
    queryFn: () => apiGet(`/api/submissions/withdrawals/${id}`),
    enabled: !!id,
  })
}

/** PATCH, PUT authors/subjects, upload, transitions — all answer with the submission. */
export function useSubmissionWrite(id: string) {
  const qc = useQueryClient()
  const set = (s: SubmissionDetail) => {
    qc.setQueryData(submissionKey(id), s)
    void qc.invalidateQueries({ queryKey: ['my-submissions'] })
    void qc.invalidateQueries({ queryKey: ['submission-timeline', id] })
  }
  // A field shows its new value at once; the server's answer replaces it only when no later
  // change is still in flight, so quick successive choices don't flicker back.
  const latest = useRef(0)
  const patch = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api<SubmissionDetail>(`/api/submissions/${id}`, { method: 'PATCH', body }),
    onMutate: async (body) => {
      const seq = ++latest.current
      await qc.cancelQueries({ queryKey: submissionKey(id) })
      const prev = qc.getQueryData<SubmissionDetail>(submissionKey(id))
      if (prev) qc.setQueryData(submissionKey(id), { ...prev, ...body })
      return { prev, seq }
    },
    onError: (_err, _body, ctx) => {
      if (ctx?.prev && ctx.seq === latest.current) qc.setQueryData(submissionKey(id), ctx.prev)
    },
    onSuccess: (s, _body, ctx) => {
      if (ctx?.seq === latest.current) set(s)
    },
  })
  const authors = useMutation({
    mutationFn: (list: SubmissionAuthor[]) =>
      api<SubmissionDetail>(`/api/submissions/${id}/authors`, {
        method: 'PUT',
        body: {
          authors: list.map((a) => ({
            givenName: a.givenName?.trim() || null,
            familyName: a.familyName?.trim() || null,
            email: a.email || null,
            userId: a.userId ?? null,
            affiliation: a.affiliation || null,
            affiliationRor: a.affiliationRor || null,
            corresponding: !!a.corresponding,
            access: a.access ?? 'view',
          })),
        },
      }),
    onSuccess: set,
  })
  // Optimistic like `patch`: a ticked subject shows at once instead of after the round trip.
  const subjects = useMutation({
    // One at a time: each save replaces the whole list, so overlapping ones raced on the server.
    scope: { id: `subjects-${id}` },
    mutationFn: (list: SubmissionDetail['subjects']) =>
      api<SubmissionDetail>(`/api/submissions/${id}/subjects`, {
        method: 'PUT',
        body: { subjectIds: list.map((s) => s.id) },
      }),
    onMutate: async (list) => {
      const seq = ++latest.current
      await qc.cancelQueries({ queryKey: submissionKey(id) })
      const prev = qc.getQueryData<SubmissionDetail>(submissionKey(id))
      if (prev) qc.setQueryData(submissionKey(id), { ...prev, subjects: list })
      return { prev, seq }
    },
    onError: (_err, _list, ctx) => {
      if (ctx?.prev && ctx.seq === latest.current) qc.setQueryData(submissionKey(id), ctx.prev)
    },
    onSuccess: (s, _list, ctx) => {
      if (ctx?.seq === latest.current) set(s)
    },
  })
  const transition = useMutation({
    mutationFn: (
      v:
        | 'submit'
        | 'resubmit'
        | 'cancel'
        | 'retract'
        | {
            action: 'submit' | 'resubmit'
            turnstileToken?: string | null
            declarations: DeclarationAnswers
          },
    ) => {
      const action = typeof v === 'string' ? v : v.action
      const body =
        typeof v === 'string'
          ? undefined
          : { turnstileToken: v.turnstileToken ?? null, declarations: v.declarations }
      return api<SubmissionDetail>(`/api/submissions/${id}/${action}`, {
        method: 'POST',
        ...(body ? { body } : {}),
      })
    },
    onSuccess: set,
  })
  return { patch, authors, subjects, transition, set }
}

/**
 * Upload with progress. fetch() can't report upload progress, so this one is XHR; the
 * response is the same submission JSON as every other write.
 */
export function uploadFile(
  id: string,
  file: File,
  onProgress: (fraction: number) => void,
): Promise<SubmissionDetail> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', `/api/submissions/${id}/file`)
    xhr.withCredentials = true
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total)
    xhr.onload = () => {
      let body: unknown = null
      try {
        body = JSON.parse(xhr.responseText)
      } catch {
        // fall through to the status check
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(body as SubmissionDetail)
      else
        reject(
          new ApiError(
            xhr.status,
            (body as { error?: string } | null)?.error ?? `Upload failed (${xhr.status})`,
          ),
        )
    }
    xhr.onerror = () =>
      reject(new ApiError(0, 'The upload was interrupted. Check your connection and try again.'))
    const form = new FormData()
    form.append('file', file)
    xhr.send(form)
  })
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}
