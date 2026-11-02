import { Link, Navigate, useLocation } from 'react-router'

import { StatusPage } from '~/components/public/states'
import { legacyRootId, preprintPath } from '~/shared/preprint-urls'

export default function NotFound() {
  const { pathname } = useLocation()
  // psyarxiv.org/<guid> used to forward to the preprint on OSF; those short links still work.
  const legacy = legacyRootId(pathname)
  if (legacy) return <Navigate replace to={preprintPath(legacy)} />
  return (
    <StatusPage
      title="Page not found"
      actions={
        <>
          <Link to="/" className="btn btn-primary">
            Go to the home page
          </Link>
          <Link to="/search" className="btn btn-secondary">
            Search preprints
          </Link>
        </>
      }
    >
      <p>
        No page exists at this address. If you followed a link to a preprint, try searching for it.
      </p>
    </StatusPage>
  )
}
