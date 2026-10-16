import { Link } from 'react-router'

export default function NotFound() {
  return (
    <div className="page py-24 text-center">
      <h1 className="text-3xl">Page not found</h1>
      <p className="text-muted mt-3">There's nothing at this address.</p>
      <Link to="/" className="btn btn-primary mt-6">
        Go to the home page
      </Link>
    </div>
  )
}
