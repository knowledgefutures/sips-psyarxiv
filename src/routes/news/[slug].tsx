/**
 * One news post (from the old blog). The HTML is the WordPress export, sanitized at scrape time. A header band
 * carries the title and the post's details; after the text, the newer and older posts.
 */
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { useEffect } from 'react'
import { Link, useParams } from 'react-router'

import { PageLoading, StatusPage } from '~/components/public/states'
import { formatDate, Page } from '~/components/ui'
import { postTags, stripHtml, useBlog, type BlogPost } from '~/lib/catalog'

/** Minutes at about 230 words a minute, never under one. */
function readingMinutes(html: string): number {
  const words = stripHtml(html).split(/\s+/).filter(Boolean).length
  return Math.max(1, Math.round(words / 230))
}

function Adjacent({ post, dir }: { post: BlogPost | undefined; dir: 'newer' | 'older' }) {
  if (!post) return <div className="hidden sm:block" />
  return (
    <Link
      to={`/news/${post.slug}`}
      className={`group block py-5 ${dir === 'older' ? 'sm:text-right' : ''}`}
    >
      <span className="text-muted inline-flex items-center gap-1 text-xs font-semibold tracking-wide uppercase">
        {dir === 'newer' ? <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> : null}
        {dir === 'newer' ? 'Newer post' : 'Older post'}
        {dir === 'older' ? <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" /> : null}
      </span>
      <span className="text-ink group-hover:text-brand-700 mt-1 block text-lg leading-snug group-hover:underline">
        {stripHtml(post.title)}
      </span>
      <time dateTime={post.date} className="text-muted mt-1 block text-xs">
        {formatDate(post.date)}
      </time>
    </Link>
  )
}

export default function BlogPostPage() {
  const { slug = '' } = useParams()
  const { data, error, isLoading } = useBlog()
  const index = data?.findIndex((p) => p.slug === slug) ?? -1
  const post = index >= 0 ? data![index] : undefined

  useEffect(() => {
    if (post) document.title = `${stripHtml(post.title)} | PsyArXiv`
    return () => {
      document.title = 'PsyArXiv'
    }
  }, [post])

  if (isLoading) return <PageLoading label="Loading post" variant="block" />
  if (error) return <StatusPage title="This post could not be loaded" error={error} />
  if (!post)
    return (
      <StatusPage
        title="Post not found"
        actions={
          <Link to="/news" className="btn btn-primary">
            All posts
          </Link>
        }
      >
        <p>
          No post exists at this address. It may have been renamed when the PsyArXiv blog moved to
          this site.
        </p>
      </StatusPage>
    )

  // Posts are newest first, so the newer post is the one before this.
  const newer = data![index - 1]
  const older = data![index + 1]
  const tags = postTags(post)
  const minutes = readingMinutes(post.html)

  return (
    <article>
      <header className="border-line bg-surface border-b">
        <div className="page py-10 sm:py-14">
          <div className="max-w-3xl">
            <Link
              to="/news"
              className="text-accent-600 hover:text-accent-700 text-xs font-semibold tracking-wide uppercase hover:underline"
            >
              News and updates
            </Link>
            <h1 className="mt-3 text-3xl leading-tight sm:text-4xl">{stripHtml(post.title)}</h1>
            <dl className="text-ink-soft mt-5 flex flex-wrap gap-x-6 gap-y-2 text-sm">
              {post.authorName ? (
                <div>
                  <dt className="sr-only">Author</dt>
                  <dd className="text-ink font-medium">{post.authorName}</dd>
                </div>
              ) : null}
              <div>
                <dt className="sr-only">Published</dt>
                <dd>
                  <time dateTime={post.date}>{formatDate(post.date)}</time>
                </dd>
              </div>
              <div>
                <dt className="sr-only">Reading time</dt>
                <dd>{minutes} min read</dd>
              </div>
              {tags.length ? (
                <div>
                  <dt className="sr-only">Topics</dt>
                  <dd className="flex flex-wrap gap-1.5">
                    {tags.map((t) => (
                      <span key={t} className="badge border-line bg-paper text-ink-soft">
                        {t}
                      </span>
                    ))}
                  </dd>
                </div>
              ) : null}
            </dl>
          </div>
        </div>
      </header>

      <Page width="reading">
        <div className="prose-body" dangerouslySetInnerHTML={{ __html: post.html }} />

        <nav aria-label="More posts" className="border-line mt-14 border-t">
          <div className="divide-line grid divide-y sm:grid-cols-2 sm:gap-8 sm:divide-y-0">
            <Adjacent post={newer} dir="newer" />
            <Adjacent post={older} dir="older" />
          </div>
          <div className="border-line border-t pt-5">
            <Link to="/news" className="btn-link">
              All posts
            </Link>
          </div>
        </nav>
      </Page>
    </article>
  )
}
