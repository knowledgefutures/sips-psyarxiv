/**
 * `/preprint/<id>`: the link to the work. It shows nothing itself and goes to the latest
 * version's page, replacing this entry in the history so Back skips it. The Worker does the
 * same as a 302 for direct visits; this covers navigation inside the app. OSF's `<id>_v<n>`
 * goes to that version.
 */
import { Navigate, useLocation, useParams } from 'react-router'

import { PageLoading, StatusPage } from '~/components/public/states'
import { usePreprint } from '~/lib/catalog'
import { preprintPath, splitVersionedId } from '~/shared/preprint-urls'

import { PreprintNotFound } from '../_states'

function Latest({ id }: { id: string }) {
  const { search, hash } = useLocation()
  const { data: p, error, isLoading } = usePreprint(id)
  if (isLoading) return <PageLoading label="Loading preprint" variant="block" />
  if (error?.statusCode === 404) return <PreprintNotFound id={id} />
  if (error || !p) return <StatusPage title="This preprint could not be loaded" error={error} />
  return <Navigate replace to={preprintPath(p.id, p.version) + search + hash} />
}

export default function PreprintLatest() {
  const { id = '' } = useParams()
  const { search, hash } = useLocation()
  const split = splitVersionedId(id)
  if (split) return <Navigate replace to={preprintPath(split.id, split.version) + search + hash} />
  return <Latest id={id} />
}
