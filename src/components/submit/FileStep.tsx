/**
 * Step 1: the manuscript. Drag-and-drop or pick (crum S13), then an inline preview so a wrong
 * file is caught here rather than by a moderator or after posting (S2). The file can be
 * replaced as long as the submission is editable (S3).
 */
import { FileText, UploadCloud } from 'lucide-react'
import { useRef, useState, type DragEvent } from 'react'

import type { SubmissionDetail } from '~/shared/submission'

import { errorMessage, uploadFile } from './api'
import { formatBytes, StepIntro } from './fields'

const ACCEPT = '.pdf,.docx,.doc,.odt,.md,.txt'
const OK_EXT = ['pdf', 'docx', 'doc', 'odt', 'md', 'txt']
const MAX = 50 * 1024 * 1024

export function FileStep({
  sub,
  editable,
  onUploaded,
}: {
  sub: SubmissionDetail
  editable: boolean
  onUploaded: (s: SubmissionDetail) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)

  const send = async (file: File) => {
    setError(null)
    const ext = (file.name.split('.').pop() ?? '').toLowerCase()
    if (!OK_EXT.includes(ext)) {
      setError(
        'Upload a PDF, Word (.docx, .doc), OpenDocument (.odt), Markdown, or plain-text file.',
      )
      return
    }
    if (file.size > MAX) {
      setError(`This file is ${formatBytes(file.size)}; the limit is 50 MB.`)
      return
    }
    setProgress(0)
    try {
      onUploaded(await uploadFile(sub.id, file, setProgress))
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setProgress(null)
    }
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setOver(false)
    const f = e.dataTransfer.files[0]
    if (f) void send(f)
  }

  const isPdf = sub.file?.mime === 'application/pdf'
  const isText = sub.file && /^text\//.test(sub.file.mime)

  return (
    <div>
      <StepIntro title="Manuscript file">
        Upload the complete manuscript, including a title page with a contact email. PDF is
        preferred: moderators read it in the browser, and you can preview it here before submitting.
      </StepIntro>

      {editable ? (
        <div
          onDragOver={(e) => {
            e.preventDefault()
            setOver(true)
          }}
          onDragLeave={() => setOver(false)}
          onDrop={onDrop}
          className={`flex flex-col items-center justify-center rounded-[var(--radius-card)] border-2 border-dashed px-6 py-10 text-center transition ${
            over ? 'border-brand-500 bg-brand-50' : 'border-line bg-surface'
          }`}
        >
          <UploadCloud className="text-brand-500 h-8 w-8" aria-hidden="true" />
          <p className="text-ink mt-2 font-medium">
            {sub.file ? 'Drop a file here to replace it' : 'Drop your manuscript here'}
          </p>
          <p className="text-muted text-sm">
            PDF, Word, OpenDocument, Markdown, or text · up to 50 MB
          </p>
          <button
            type="button"
            className="btn btn-secondary mt-4"
            onClick={() => input.current?.click()}
            disabled={progress != null}
          >
            {sub.file ? 'Choose a different file' : 'Choose a file'}
          </button>
          <input
            ref={input}
            type="file"
            accept={ACCEPT}
            className="sr-only"
            aria-label="Manuscript file"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void send(f)
              e.target.value = ''
            }}
          />
          {progress != null ? (
            <div className="mt-4 w-full max-w-xs" role="status" aria-live="polite">
              <div className="bg-brand-100 h-2 overflow-hidden rounded-full">
                <div
                  className="bg-brand-600 h-full transition-all"
                  style={{ width: `${Math.round(progress * 100)}%` }}
                />
              </div>
              <p className="text-muted mt-1 text-xs">Uploading… {Math.round(progress * 100)}%</p>
            </div>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="text-accent-700 mt-3 text-sm">
          {error}
        </p>
      ) : null}

      {sub.file ? (
        <div className="mt-6">
          <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
            <FileText className="text-brand-600 h-4 w-4" aria-hidden="true" />
            <span className="text-ink font-medium">{sub.file.name}</span>
            <span className="text-muted">· {formatBytes(sub.file.size)}</span>
            <a href={sub.file.url} target="_blank" rel="noreferrer" className="link ml-auto">
              Open in a new tab
            </a>
          </div>
          {isPdf || isText ? (
            <iframe
              title={`Preview of ${sub.file.name}`}
              src={sub.file.url}
              className="border-line bg-surface h-[70vh] w-full rounded-[var(--radius-card)] border"
            />
          ) : (
            <div className="card text-ink-soft px-4 py-6 text-sm">
              Word and OpenDocument files are converted for reading when the preprint is posted.
              Open the file to check it is the right one before you continue.
            </div>
          )}
        </div>
      ) : null}
    </div>
  )
}
