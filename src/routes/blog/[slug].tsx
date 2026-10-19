/** One blog post. The HTML is the WordPress export, sanitized at scrape time. */
import { useEffect } from 'react'
import { Link, useParams } from 'react-router'

import { BackLink, PageLoading, StatusPage } from '~/components/public/states'
import { formatDate, Page } from '~/components/ui'
import { stripHtml, useBlog } from '~/lib/catalog'

export default function BlogPost() {
  const { slug = '' } = useParams()
  const { data, error, isLoading } = useBlog()
  const post = data?.find((p) => p.slug === slug)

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
          <Link to="/blog" className="btn btn-primary">
            All posts
          </Link>
        }
      >
        <p>
          No post exists at this address. It may have been renamed when the blog moved to this site.
        </p>
      </StatusPage>
    )
  return (
    <Page width="reading">
      <article>
        <BackLink to="/blog">All posts</BackLink>
        <h1 className="text-3xl leading-tight sm:text-4xl">{stripHtml(post.title)}</h1>
        <p className="text-muted mt-2 text-sm">
          <time dateTime={post.date}>{formatDate(post.date)}</time>
          {post.authorName ? ` · ${post.authorName}` : ''}
        </p>
        <div className="prose-body mt-8" dangerouslySetInnerHTML={{ __html: post.html }} />
      </article>
    </Page>
  )
}
