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
import { api, ApiError, apiGet } from '~/lib/api-client'
import { newsStatus, slugify, type NewsDraft } from '~/shared/news'

interface Changes {
  title?: string
  slug?: string
  authorName?: string
  /** Comma-separated, as typed. */
  tags?: string
  body?: string
  publishedAt?: string | null
}

type SaveState = 'saved' | 'waiting' | 'saving' | 'failed' | 'conflict'

const DELAY_MS = 800
const RETRY_MS = 5000

const sqlNow = () => new Date().toISOString().slice(0, 19).replace('T', ' ')
const parseTags = (s: string) =>
  s
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)

/**
 * Saves changes a moment after the last one, one request at a time. Changes made while a save
 * is in flight wait for it and go in the next.
 */
function createSaver(
  id: string,
  revision: number,
  on: {
    saved: (post: NewsDraft) => void
    state: (s: SaveState) => void
    error: (message: string | null) => void
  },
) {
  let pending: Changes = {}
  let inFlight: Promise<void> | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let stopped = false

  async function save(changes: Changes) {
    try {
      const { tags, ...rest } = changes
      const { post } = await api<{ post: NewsDraft }>(`/api/admin/news/${id}`, {
        method: 'PATCH',
        body: { ...rest, ...(tags !== undefined ? { tags: parseTags(tags) } : {}), revision },
      })
      revision = post.revision
      on.error(null)
      on.saved(post)
      on.state(Object.keys(pending).length ? 'waiting' : 'saved')
    } catch (err) {
      // Put them back, under anything typed since.
      pending = { ...changes, ...pending }
      const status = err instanceof ApiError ? err.statusCode : 0
      on.error(err instanceof Error ? err.message : 'The post could not be saved.')
      if (status === 409) {
        stopped = true
        on.state('conflict')
        return
      }
      on.state('failed')
      // A refusal (a taken address, say) waits for the next edit; anything else retries.
      if (status === 0 || status >= 500) timer = setTimeout(() => void flush(), RETRY_MS)
    }
  }

  async function flush(): Promise<void> {
    clearTimeout(timer)
    while (inFlight) await inFlight
    if (stopped) return
    const changes = pending
    if (!Object.keys(changes).length) return
    pending = {}
    on.state('saving')
    inFlight = save(changes)
    await inFlight
    inFlight = null
  }

  function change(c: Changes, now = false) {
    if (stopped) return
    Object.assign(pending, c)
    on.state('waiting')
    clearTimeout(timer)
    if (now) void flush()
    else timer = setTimeout(() => void flush(), DELAY_MS)
  }

  const unsaved = () => !!inFlight || Object.keys(pending).length > 0
  return { change, flush, unsaved }
}

/** The post as last saved, and the saver. */
function useAutosave(initial: NewsDraft) {
  const qc = useQueryClient()
  const [saved, setSaved] = useState(initial)
  const [state, setState] = useState<SaveState>('saved')
  const [error, setError] = useState<string | null>(null)
  const [saver] = useState(() =>
    createSaver(initial.id, initial.revision, {
      saved: (post) => {
        setSaved(post)
        void qc.invalidateQueries({ queryKey: ['admin-news'], exact: true })
      },
      state: setState,
      error: setError,
    }),
  )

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
                    Publication date
                  </label>
                  <input
                    id={ids.date}
                    type="date"
                    className="input"
                    value={saved.publishedAt.slice(0, 10)}
                    onChange={(e) => {
                      const day = e.target.value
                      if (/^\d{4}-\d{2}-\d{2}$/.test(day)) {
                        change(
                          { publishedAt: `${day} ${saved.publishedAt!.slice(11) || '12:00:00'}` },
                          true,
                        )
                      }
                    }}
                  />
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
                <button
                  type="button"
                  className="btn btn-secondary w-full"
                  disabled={state === 'conflict'}
                  onClick={() => change({ publishedAt: null }, true)}
                >
                  Unpublish
                </button>
              </>
            ) : (
              <button
                type="button"
                className="btn btn-primary w-full"
                disabled={!title.trim() || state === 'conflict'}
                onClick={() => {
                  setSlugFollows(false)
                  change({ publishedAt: sqlNow() }, true)
                }}
              >
                Publish
              </button>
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
