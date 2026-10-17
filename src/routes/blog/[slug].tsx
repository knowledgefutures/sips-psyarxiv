/** One blog post. The HTML is the WordPress export, sanitized at scrape time. */
import { ArrowLeft } from 'lucide-react'
import { useEffect } from 'react'
import { Link, useParams } from 'react-router'

import { ErrorNote, formatDate, Loading } from '~/components/ui'
import { stripHtml, useBlog } from '~/lib/catalog'

export default function BlogPost() {
  const { slug = '' } = useParams()
  const { data, error, isLoading } = useBlog()
  const post = data?.find((p) => p.slug === slug)

  useEffect(() => {
    if (post) document.title = `${stripHtml(post.title)} — PsyArXiv`
    return () => {
      document.title = 'PsyArXiv'
    }
  }, [post])

  if (isLoading) return <Loading />
  if (error)
    return (
      <div className="page py-8">
        <ErrorNote error={error} />
      </div>
    )
  if (!post)
    return (
      <div className="page py-24 text-center">
        <h1 className="text-2xl">Post not found</h1>
        <Link to="/blog" className="btn btn-primary mt-6">
          All posts
        </Link>
      </div>
    )
  return (
    <article className="page max-w-3xl py-8">
      <Link
        to="/blog"
        className="text-brand-600 inline-flex items-center gap-1 text-sm hover:underline"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> All posts
      </Link>
      <h1 className="mt-4 text-3xl leading-tight sm:text-4xl">{stripHtml(post.title)}</h1>
      <p className="text-muted mt-2 text-sm">
        <time dateTime={post.date}>{formatDate(post.date)}</time>
        {post.authorName ? ` · ${post.authorName}` : ''}
      </p>
      <div className="prose-body mt-8" dangerouslySetInnerHTML={{ __html: post.html }} />
    </article>
  )
}
