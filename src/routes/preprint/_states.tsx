/** Not-found pages shared by the preprint routes. */
import { Link } from 'react-router'

import { StatusPage } from '~/components/public/states'
import { preprintPath } from '~/shared/preprint-urls'

export function PreprintNotFound({ id }: { id: string }) {
  return (
    <StatusPage
      title="Preprint not found"
      actions={
        <Link to="/search" className="btn btn-primary">
          Search preprints
        </Link>
      }
    >
      <p>No preprint has the identifier “{id}”.</p>
    </StatusPage>
  )
}

export function VersionNotFound({ id, version }: { id: string; version: string }) {
  return (
    <StatusPage
      title="Version not found"
      actions={
        <Link to={preprintPath(id)} className="btn btn-primary">
          Go to the latest version
        </Link>
      }
    >
      <p>
        Preprint “{id}” has no public version “{version}”.
      </p>
    </StatusPage>
  )
}
