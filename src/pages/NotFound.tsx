import { Link } from 'react-router'

export function NotFound() {
  return (
    <div className="mx-auto max-w-md py-16 text-center">
      <h1 className="text-4xl">Page not found</h1>
      <Link to="/" className="btn btn-primary mt-8">
        Back to events
      </Link>
    </div>
  )
}
