/**
 * Step 1: the manuscript. Drag-and-drop or pick, then an inline preview so a wrong
 * file is caught here rather than by a moderator or after posting. The file can be
 * replaced as long as the submission is editable.
 */
import { FileText, UploadCloud } from 'lucide-react'
import { useEffect, useRef, useState, type DragEvent } from 'react'

import { DocumentPreview } from '~/components/DocumentPreview'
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
  // A file being dragged anywhere over the page. The preview is an iframe, which swallows drag
  // events, so while a file is in the air the preview gets a drop target laid over it.
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    if (!editable) return
    const isFile = (e: globalThis.DragEvent) => !!e.dataTransfer?.types.includes('Files')
    const enter = (e: globalThis.DragEvent) => {
      if (isFile(e)) setDragging(true)
    }
    const leave = (e: globalThis.DragEvent) => {
      if (!e.relatedTarget) setDragging(false)
    }
    // A file dropped beside the target would otherwise open in the tab, leaving the form.
    const stray = (e: globalThis.DragEvent) => {
      if (!isFile(e)) return
      e.preventDefault()
      if (e.type === 'drop') setDragging(false)
    }
    const end = () => setDragging(false)
    window.addEventListener('dragenter', enter)
    window.addEventListener('dragleave', leave)
    window.addEventListener('dragover', stray)
    window.addEventListener('drop', stray)
    window.addEventListener('dragend', end)
    return () => {
      window.removeEventListener('dragenter', enter)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('dragover', stray)
      window.removeEventListener('drop', stray)
      window.removeEventListener('dragend', end)
    }
  }, [editable])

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
    e.stopPropagation()
    setOver(false)
    setDragging(false)
    const f = e.dataTransfer.files[0]
    if (f) void send(f)
  }

  return (
    <div>
      <StepIntro title="Manuscript file">
        {sub.preprint ? (
          <>
            This update starts with the current version&rsquo;s manuscript. Replace it if the paper
            changed; keep it if you are changing only the details. Either way, the update is a new
            version, reviewed by a moderator.
          </>
        ) : (
          <>
            Upload the complete manuscript, including a title page with a contact email. PDF is
            preferred. PDF, Word (.docx), and Markdown files can be previewed here before
            submitting.
          </>
        )}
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
          <div className="border-line bg-surface relative flex h-[70vh] flex-col overflow-hidden rounded-[var(--radius-card)] border">
            {editable && dragging ? (
              <div
                onDragOver={(e) => {
                  e.preventDefault()
                  setOver(true)
                }}
                onDragLeave={() => setOver(false)}
                onDrop={onDrop}
                className={`absolute inset-0 z-10 flex items-center justify-center border-2 border-dashed p-6 text-center ${
                  over ? 'border-brand-500 bg-brand-50' : 'border-line bg-surface/90'
                }`}
              >
                <p className="text-ink font-medium">
                  Drop the file here to replace {sub.file.name}
                </p>
              </div>
            ) : null}
            <DocumentPreview
              url={sub.file.url}
              mime={sub.file.mime}
              name={sub.file.name}
              title={`Preview of ${sub.file.name}`}
              className="min-h-0 flex-1"
            />
          </div>
        </div>
      ) : null}
    </div>
  )
}
