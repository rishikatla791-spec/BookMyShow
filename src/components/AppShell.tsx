import { Link, NavLink, Outlet, useLocation } from 'react-router'
import { useAuth } from '../auth/context'
import { supabaseConfigured } from '../lib/supabase'
import { Avatar } from './Avatar'
import { Logo } from './Logo'

const navLink = ({ isActive }: { isActive: boolean }) =>
  `rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${
    isActive ? 'bg-action-soft text-action' : 'text-muted hover:text-ink'
  }`

export function AppShell() {
  const { session, profile, loading } = useAuth()
  const { pathname, search } = useLocation()
  const next = pathname === '/login' || pathname === '/signup' ? '' : `?next=${encodeURIComponent(pathname + search)}`

  return (
    <div className="relative z-0 flex min-h-svh flex-col">
      <header className="sticky top-0 z-40 border-b border-line/70 bg-paper/80 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-[1600px] items-center gap-2 px-4 sm:px-6">
          <Link to="/" className="mr-2 rounded-lg" aria-label="SeatSync home">
            <Logo />
          </Link>
          <nav className="hidden items-center gap-1 sm:flex" aria-label="Main">
            <NavLink to="/" end className={navLink}>
              Events
            </NavLink>
          </nav>
          <div className="ml-auto flex items-center gap-2">
            {loading ? (
              <span className="skeleton h-9 w-9 rounded-full" aria-hidden="true" />
            ) : session ? (
              <Link
                to="/profile"
                className="flex items-center gap-2 rounded-full py-1 pr-1 pl-3 text-sm font-semibold hover:bg-surface"
              >
                <span className="hidden max-w-40 truncate sm:inline">{profile?.full_name ?? 'Profile'}</span>
                <Avatar url={profile?.avatar_url} name={profile?.full_name} size={34} />
              </Link>
            ) : (
              <>
                <Link to={`/login${next}`} className="btn btn-quiet min-h-10 px-4">
                  Sign in
                </Link>
                <Link to={`/signup${next}`} className="btn btn-primary hidden min-h-10 px-4 sm:inline-flex">
                  Sign up
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {!supabaseConfigured && (
        <p role="alert" className="bg-danger-soft px-4 py-2 text-center text-sm font-semibold text-danger">
          Backend not configured: set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.
        </p>
      )}

      <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-8 sm:px-6 sm:py-12">
        <Outlet />
      </main>
    </div>
  )
}
