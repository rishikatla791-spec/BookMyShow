import { Navigate, Outlet, useLocation } from 'react-router'
import { useAuth } from '../auth/context'

export function RequireAuth() {
  const { session, loading } = useAuth()
  const location = useLocation()

  if (loading) {
    return (
      <div className="mx-auto grid max-w-xl gap-4" aria-busy="true">
        <div className="skeleton h-9 w-40" />
        <div className="skeleton h-64" />
      </div>
    )
  }
  if (!session) {
    const next = encodeURIComponent(location.pathname + location.search)
    return <Navigate to={`/login?next=${next}`} replace />
  }
  return <Outlet />
}
