/**
 * Staff → News → one post. Every field saves as the admin types (a moment after they stop),
 * the body as Markdown from the editor. A save carries the revision it was made from; if
 * someone else saved first, saving stops and the page asks for a reload rather than
 * overwriting their work. Edits to a published post go live as they save.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ExternalLink } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'

import { AdminFrame } from '~/components/admin/AdminNav'
import { NewsEditor } from '~/components/news/NewsEditor'
import { ErrorNote, formatDate, Loading, Notice } from '~/components/ui'
import { api, apiGet } from '~/lib/api-client'
import { createSaver, type SaveState } from '~/lib/autosave'
import { splitKeywords } from '~/shared/keywords'
import { newsStatus, slugify, type NewsDraft } from '~/shared/news'
import { parseSqlTime, sqlNow } from '~/shared/sql-time'

interface Changes {
  title?: string
  slug?: string
  authorName?: string
  /** Comma-separated, as typed. */
  tags?: string
  body?: string
  /** `YYYY-MM-DD HH:MM:SS` UTC, `now` for the server's clock, or null for a draft. */
  publishedAt?: string | null
}

/** The post as last saved, and the saver. */
function useAutosave(initial: NewsDraft) {
  const qc = useQueryClient()
  const [saved, setSaved] = useState(initial)
  const [state, setState] = useState<SaveState>('saved')
  const [error, setError] = useState<string | null>(null)
  const [saver] = useState(() => {
    // Each save carries the revision it was made from (a 409 if someone saved since).
    let revision = initial.revision
    return createSaver<Changes>(
      async ({ tags, ...rest }) => {
        const { post } = await api<{ post: NewsDraft }>(`/api/admin/news/${initial.id}`, {
          method: 'PATCH',
          body: { ...rest, ...(tags !== undefined ? { tags: splitKeywords(tags) } : {}), revision },
        })
        revision = post.revision
        setSaved(post)
        void qc.invalidateQueries({ queryKey: ['admin-news'], exact: true })
      },
      { state: setState, error: setError },
    )
  })

  // Leaving the page saves what is left; closing the tab with something unsaved asks first.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (saver.unsaved()) e.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    return () => {
      window.removeEventListener('beforeunload', warn)
      void saver.flush()
    }
  }, [saver])

  return { saved, state, error, change: saver.change, flush: saver.flush }
}

function SaveStatus({ state, live }: { state: SaveState; live: boolean }) {
  const text = {
    saved: live ? 'Saved, live' : 'Saved',
    waiting: 'Saving soon…',
    saving: 'Saving…',
    failed: 'Not saved',
    conflict: 'Not saved',
  }[state]
  return (
    <span className="text-muted text-sm" role="status" aria-live="polite">
      {text}
    </span>
  )
}

/** A stored UTC timestamp as a `datetime-local` value in the editor's own time zone. */
function toLocalInput(sqlTime: string): string {
  const d = parseSqlTime(sqlTime)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** A `datetime-local` value, read in the editor's time zone, as a stored UTC timestamp. */
function fromLocalInput(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? null : sqlNow(d)
}

/** Tomorrow at 9:00 in the editor's time zone: where a new schedule starts. */
function tomorrowMorning(): string {
  const d = new Date()
  d.setDate(d.getDate() + 1)
  d.setHours(9, 0, 0, 0)
  return toLocalInput(sqlNow(d))
}

function PostEditor({ initial }: { initial: NewsDraft }) {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const ids = {
    title: useId(),
    body: useId(),
    slug: useId(),
    author: useId(),
    tags: useId(),
    date: useId(),
  }
  const [title, setTitle] = useState(initial.title)
  const [slug, setSlug] = useState(initial.slug)
  const [authorName, setAuthorName] = useState(initial.authorName ?? '')
  const [tags, setTags] = useState(initial.tags.join(', '))
  // A new post's address follows its title until someone edits the address or publishes it.
  const [slugFollows, setSlugFollows] = useState(
    !initial.publishedAt &&
      (initial.slug.startsWith('untitled-') || initial.slug === slugify(initial.title)),
  )
  // A draft's chosen time to go live, while the admin is scheduling it.
  const [scheduleAt, setScheduleAt] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<unknown>(null)

  const { saved, state, error, change, flush } = useAutosave(initial)

  const status = newsStatus(saved.publishedAt)
  const live = status === 'Published'

  return (
    <AdminFrame
      title={title.trim() || 'Untitled post'}
      actions={
        <div className="flex items-center gap-3">
          <SaveStatus state={state} live={live} />
          <Link to="/staff/news" className="btn btn-secondary">
            All posts
          </Link>
        </div>
      }
    >
      {state === 'conflict' ? (
        <Notice
          tone="error"
          title="Saving stopped"
          className="mb-4"
          action={
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => window.location.reload()}
            >
              Reload
            </button>
          }
        >
          {error}
        </Notice>
      ) : state === 'failed' && error ? (
        <Notice tone="error" className="mb-4">
          {error}
        </Notice>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="min-w-0 space-y-4">
          <div>
            <label className="label" htmlFor={ids.title}>
              Title
            </label>
            <input
              id={ids.title}
              className="input font-serif text-2xl"
              value={title}
              maxLength={300}
              onChange={(e) => {
                const t = e.target.value
                setTitle(t)
                const next = slugFollows ? slugify(t) : ''
                if (next && next !== slug) {
                  setSlug(next)
                  change({ title: t, slug: next })
                } else change({ title: t })
              }}
            />
          </div>
          <div>
            <span className="label" id={ids.body}>
              Text
            </span>
            <NewsEditor
              initial={initial.body}
              labelledBy={ids.body}
              onChange={(body) => change({ body })}
              uploadImage={async (file) => {
                const form = new FormData()
                form.append('file', file)
                return (
                  await api<{ url: string }>('/api/admin/news/images', {
                    method: 'POST',
                    body: form,
                  })
                ).url
              }}
            />
          </div>
        </div>

        <aside className="space-y-4">
          <section className="card space-y-3 p-4" aria-labelledby="news-status">
            <h2 id="news-status" className="text-lg">
              {status}
            </h2>
            {saved.publishedAt ? (
              <>
                <div>
                  <label className="label" htmlFor={ids.date}>
                    {status === 'Scheduled' ? 'Goes live' : 'Publication date'}
                  </label>
                  <input
                    id={ids.date}
                    type="datetime-local"
                    className="input"
                    value={toLocalInput(saved.publishedAt)}
                    onChange={(e) => {
                      const at = fromLocalInput(e.target.value)
                      if (at) change({ publishedAt: at }, true)
                    }}
                  />
                  <p className="hint">
                    {status === 'Scheduled'
                      ? 'Your time zone. It appears on the site within a few minutes of this time.'
                      : 'Your time zone. A later time takes the post off the site until then.'}
                  </p>
                </div>
                {live ? (
                  <a
                    href={`/news/${saved.slug}`}
                    target="_blank"
                    rel="noreferrer"
                    className="link inline-flex items-center gap-1 text-sm"
                  >
                    View on the site <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="sr-only">(opens in a new tab)</span>
                  </a>
                ) : null}
                {status === 'Scheduled' ? (
                  <button
                    type="button"
                    className="btn btn-primary w-full"
                    disabled={state === 'conflict'}
                    onClick={() => change({ publishedAt: 'now' }, true)}
                  >
                    Publish now
                  </button>
                ) : null}
                <button
                  type="button"
                  className="btn btn-secondary w-full"
                  disabled={state === 'conflict'}
                  onClick={() => change({ publishedAt: null }, true)}
                >
                  {status === 'Scheduled' ? 'Back to draft' : 'Unpublish'}
                </button>
              </>
            ) : scheduleAt !== null ? (
              <>
                <div>
                  <label className="label" htmlFor={ids.date}>
                    Goes live
                  </label>
                  <input
                    id={ids.date}
                    type="datetime-local"
                    className="input"
                    value={scheduleAt}
                    onChange={(e) => setScheduleAt(e.target.value)}
                  />
                  <p className="hint">Your time zone.</p>
                </div>
                <button
                  type="button"
                  className="btn btn-primary w-full"
                  disabled={!title.trim() || state === 'conflict' || !fromLocalInput(scheduleAt)}
                  onClick={() => {
                    const at = fromLocalInput(scheduleAt)
                    if (!at) return
                    setSlugFollows(false)
                    setScheduleAt(null)
                    change({ publishedAt: at }, true)
                  }}
                >
                  Schedule
                </button>
                <button
                  type="button"
                  className="btn btn-ghost w-full"
                  onClick={() => setScheduleAt(null)}
                >
                  Cancel
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn-primary w-full"
                  disabled={!title.trim() || state === 'conflict'}
                  onClick={() => {
                    setSlugFollows(false)
                    change({ publishedAt: 'now' }, true)
                  }}
                >
                  Publish
                </button>
                <button
                  type="button"
                  className="btn btn-secondary w-full"
                  disabled={!title.trim() || state === 'conflict'}
                  onClick={() => setScheduleAt(tomorrowMorning())}
                >
                  Schedule…
                </button>
              </>
            )}
            {saved.updatedByName ? (
              <p className="text-muted text-xs">
                Last saved {formatDate(saved.updatedAt, true)} by {saved.updatedByName}
              </p>
            ) : null}
          </section>

          <section className="card space-y-3 p-4" aria-label="Details">
            <div>
              <label className="label" htmlFor={ids.slug}>
                Address
              </label>
              <div className="flex items-center gap-1 text-sm">
                <span className="text-muted">/news/</span>
                <input
                  id={ids.slug}
                  className="input"
                  value={slug}
                  aria-describedby={saved.publishedAt ? `${ids.slug}-hint` : undefined}
                  onChange={(e) => {
                    const s = e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-')
                    setSlug(s)
                    setSlugFollows(false)
                    if (s && !s.startsWith('-') && !s.endsWith('-') && !s.includes('--')) {
                      change({ slug: s })
                    }
                  }}
                />
              </div>
              {saved.publishedAt ? (
                <p id={`${ids.slug}-hint`} className="hint">
                  Links to the old address stop working.
                </p>
              ) : null}
            </div>
            <div>
              <label className="label" htmlFor={ids.author}>
                Author
              </label>
              <input
                id={ids.author}
                className="input"
                value={authorName}
                maxLength={200}
                onChange={(e) => {
                  setAuthorName(e.target.value)
                  change({ authorName: e.target.value })
                }}
              />
            </div>
            <div>
              <label className="label" htmlFor={ids.tags}>
                Topics
              </label>
              <input
                id={ids.tags}
                className="input"
                value={tags}
                aria-describedby={`${ids.tags}-hint`}
                onChange={(e) => {
                  setTags(e.target.value)
                  change({ tags: e.target.value })
                }}
              />
              <p id={`${ids.tags}-hint`} className="hint">
                Separated by commas.
              </p>
            </div>
          </section>

          <section className="space-y-2" aria-label="Delete">
            {deleteError ? <ErrorNote error={deleteError} /> : null}
            {deleting ? (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={async () => {
                    try {
                      await flush()
                      await api(`/api/admin/news/${initial.id}`, { method: 'DELETE' })
                      void qc.invalidateQueries({ queryKey: ['admin-news'] })
                      void navigate('/staff/news')
                    } catch (err) {
                      setDeleteError(err)
                    }
                  }}
                >
                  Delete this post
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setDeleting(false)}
                >
                  Keep
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setDeleting(true)}
              >
                Delete post
              </button>
            )}
          </section>
        </aside>
      </div>
    </AdminFrame>
  )
}

export default function StaffNewsPost() {
  const { id = '' } = useParams()
  const { data, error, isLoading } = useQuery({
    queryKey: ['admin-news', id],
    queryFn: async () => (await apiGet<{ post: NewsDraft }>(`/api/admin/news/${id}`)).post,
    // The editor reads the post once; refetching would not reach it.
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
  })
  if (isLoading || error || !data) {
    return (
      <AdminFrame title="News">
        {isLoading ? <Loading /> : <ErrorNote error={error ?? new Error('No such post')} />}
      </AdminFrame>
    )
  }
  return <PostEditor key={data.id} initial={data} />
}
