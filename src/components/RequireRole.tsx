import { Navigate, Outlet, useLocation } from 'react-router'
import { useAuth } from '../auth/context'
import type { Profile } from '../lib/supabase'

/** Signed in AND one of `roles`; attendees asking for organizer pages land on the request page. */
export function RequireRole({ roles, fallback }: { roles: Profile['role'][]; fallback: string }) {
  const { session, loading, profile, profileLoading } = useAuth()
  const location = useLocation()

  if (loading || (session && profileLoading)) {
    return (
      <div className="grid gap-6" aria-busy="true">
        <div className="skeleton h-16 w-64" />
        <div className="skeleton h-80" />
      </div>
    )
  }
  if (!session) {
    return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />
  }
  if (!profile || !roles.includes(profile.role)) {
    return <Navigate to={fallback} replace />
  }
  return <Outlet />
}
