import { Navigate, Outlet, useLocation } from 'react-router'
import { useAuth } from '../auth/context'

export function RequireAuth() {
  const { session, loading } = useAuth()
  const location = useLocation()

  if (loading) {
    return (
      <div className="mx-auto grid max-w-2xl gap-6" aria-busy="true">
        <div className="skeleton h-16 w-56" />
        <div className="skeleton h-96" />
      </div>
    )
  }
  if (!session) {
    const next = encodeURIComponent(location.pathname + location.search)
    return <Navigate to={`/login?next=${next}`} replace />
  }
  return <Outlet />
}
