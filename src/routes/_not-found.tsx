import { Link } from 'react-router'

import { StatusPage } from '~/components/public/states'

export default function NotFound() {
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
        There's nothing at this address. If you followed a link to a preprint, try searching for it.
      </p>
    </StatusPage>
  )
}
