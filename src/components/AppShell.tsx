import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, matchPath, useLocation, useNavigate } from 'react-router'
import { AUTH_REDIRECT_PARAMS, useAuth } from '../auth/context'
import { supabaseConfigured } from '../lib/supabase'
import { Avatar } from './Avatar'
import { Logo } from './Logo'
import { Roll } from './Roll'
import { Sparkle } from './TicketStub'

type NavItem = { to: string; label: string; end?: boolean }

/** Links depend on who is signed in: attendees can ask to host, organizers manage, admins review. */
function useNavItems(): NavItem[] {
  const { profile, session } = useAuth()
  const items: NavItem[] = [{ to: '/', label: 'Events', end: true }]
  if (session) items.push({ to: '/tickets', label: 'My tickets' })
  if (profile?.role === 'organizer' || profile?.role === 'admin') items.push({ to: '/organizer', label: 'Host' })
  else items.push({ to: '/organizer/request', label: 'Host events' })
  if (profile?.role === 'admin') items.push({ to: '/admin', label: 'Admin' })
  return items
}

/** Desktop nav: a lilac pill slides to whichever link is active. */
function NavPills() {
  const { pathname } = useLocation()
  const items = useNavItems()
  const wrap = useRef<HTMLDivElement>(null)
  const [pill, setPill] = useState<{ x: number; w: number } | null>(null)
  const signature = items.map((i) => i.to).join('|')

  useLayoutEffect(() => {
    const el = wrap.current?.querySelector<HTMLElement>('a[aria-current="page"]')
    setPill(el ? { x: el.offsetLeft, w: el.offsetWidth } : null)
  }, [pathname, signature])

  return (
    <nav ref={wrap} className="relative hidden items-center gap-1 sm:flex" aria-label="Main">
      <span
        aria-hidden="true"
        className="absolute top-0 left-0 h-full rounded-full border-2 border-ink bg-lilac shadow-hard-sm transition-[translate,width,opacity] duration-300 ease-[cubic-bezier(0.3,1.35,0.5,1)]"
        style={{ translate: `${pill?.x ?? 0}px 0`, width: pill?.w ?? 0, opacity: pill ? 1 : 0 }}
      />
      {items.map((n) => (
        <NavLink key={n.to} to={n.to} end={n.end} className="relative rounded-full px-4 py-1.5 text-sm font-extrabold">
          <Roll>{n.label}</Roll>
        </NavLink>
      ))}
    </nav>
  )
}

/** Phones: a sparkle sticker that unrolls into the menu. */
function StickerMenu() {
  const { session, signOut } = useAuth()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  // Open state belongs to the page it was opened on, so navigating closes it.
  const [openOn, setOpenOn] = useState<string | null>(null)
  const open = openOn === pathname
  const setOpen = (next: boolean | ((o: boolean) => boolean)) =>
    setOpenOn((typeof next === 'function' ? next(open) : next) ? pathname : null)
  const root = useRef<HTMLDivElement>(null)

  // Close on Escape or a tap outside.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpenOn(null)
    const onDown = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpenOn(null)
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onDown)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onDown)
    }
  }, [open])

  const item = 'block rounded-xl border-2 border-transparent px-3 py-2 font-display text-3xl font-extrabold tracking-tight hover:border-ink hover:bg-cream aria-[current=page]:bg-lilac aria-[current=page]:border-ink'
  const items = useNavItems()

  return (
    <div ref={root} className="relative sm:hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls="sticker-menu"
        aria-label={open ? 'Close menu' : 'Open menu'}
        className={`sticker h-11 w-11 rounded-full bg-lemon transition-transform duration-300 ease-[cubic-bezier(0.3,1.35,0.5,1)] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none ${
          open ? 'rotate-[135deg]' : 'rotate-0'
        }`}
      >
        <Sparkle className="h-6 w-6" />
      </button>
      <div
        id="sticker-menu"
        inert={!open}
        className={`slab absolute top-[calc(100%+12px)] right-0 w-[min(84vw,320px)] origin-top-right p-3 transition-[scale,opacity,rotate] duration-300 ease-[cubic-bezier(0.3,1.3,0.5,1)] ${
          open ? 'scale-100 rotate-0 opacity-100' : 'pointer-events-none scale-[0.15] -rotate-6 opacity-0'
        }`}
      >
        {items.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.end} className={item}>
            {n.label}
          </NavLink>
        ))}
        {session ? (
          <>
            <NavLink to="/profile" className={item}>
              Profile
            </NavLink>
            <button
              type="button"
              className={`${item} w-full text-left`}
              onClick={async () => {
                await signOut()
                navigate('/', { replace: true })
              }}
            >
              Sign out
            </button>
          </>
        ) : (
          <>
            <NavLink to="/login" className={item}>
              Sign in
            </NavLink>
            <Link to="/signup" className="btn btn-primary mt-2 w-full">
              Create account
            </Link>
          </>
        )}
      </div>
    </div>
  )
}

const TONE = { info: 'bg-lilac', success: 'bg-mint', error: 'bg-danger-soft text-danger' } as const

/** One-off message after an email link (confirmed, expired, opened in another browser). */
function NoticeBanner() {
  const { notice, dismissNotice, session } = useAuth()
  if (!notice) return null
  return (
    <div role="status" className={`enter border-b-2 border-ink ${TONE[notice.tone]}`}>
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-3 px-4 py-3 sm:px-6">
        <p className="font-extrabold">{notice.text}</p>
        {notice.action === 'signin' && !session && (
          <Link to="/login" onClick={dismissNotice} className="btn btn-primary min-h-9 px-4 text-sm">
            <Roll>Sign in</Roll>
          </Link>
        )}
        <button
          type="button"
          onClick={dismissNotice}
          aria-label="Dismiss"
          className="sticker ml-auto h-8 w-8 rounded-full bg-paper text-lg leading-none font-extrabold active:translate-x-[2px] active:translate-y-[2px] active:shadow-none"
        >
          ×
        </button>
      </div>
    </div>
  )
}

export function AppShell() {
  const { session, profile, loading } = useAuth()
  const { pathname, search, hash } = useLocation()
  const navigate = useNavigate()

  // Once supabase-js has finished with an auth redirect, drop its params through the router.
  useEffect(() => {
    if (loading) return
    const params = new URLSearchParams(search)
    const inSearch = AUTH_REDIRECT_PARAMS.some((k) => params.has(k))
    const inHash = AUTH_REDIRECT_PARAMS.some((k) => new URLSearchParams(hash.slice(1)).has(k))
    if (!inSearch && !inHash) return
    AUTH_REDIRECT_PARAMS.forEach((k) => params.delete(k))
    const rest = params.toString()
    navigate({ pathname, search: rest ? `?${rest}` : '', hash: inHash ? '' : hash }, { replace: true })
  }, [loading, pathname, search, hash, navigate])
  const onAuthPage = Boolean(matchPath('/login', pathname) || matchPath('/signup', pathname))
  const next = onAuthPage ? '' : `?next=${encodeURIComponent(pathname + search)}`

  return (
    <div className="flex min-h-svh flex-col">
      <header className="sticky top-0 z-40 border-b-2 border-ink bg-cream">
        <div className="mx-auto flex h-[4.25rem] max-w-[1600px] items-center gap-4 px-4 sm:px-6">
          <Link to="/" className="rounded-xl" aria-label="SeatSync home">
            <Logo />
          </Link>
          <NavPills />
          <div className="ml-auto flex items-center gap-2.5">
            {loading ? (
              <span className="skeleton h-10 w-10 rounded-full" aria-hidden="true" />
            ) : session ? (
              <Link
                to="/profile"
                className="flex items-center gap-2.5 rounded-full border-2 border-transparent py-0.5 pr-0.5 pl-0.5 text-sm font-extrabold hover:border-ink hover:bg-paper sm:pl-3"
              >
                <span className="hidden max-w-40 truncate sm:inline">{profile?.full_name ?? 'Profile'}</span>
                <Avatar url={profile?.avatar_url} name={profile?.full_name} size={38} />
              </Link>
            ) : (
              <div className="hidden items-center gap-2.5 sm:flex">
                <Link to={`/login${next}`} className="btn btn-quiet min-h-10 px-4">
                  <Roll>Sign in</Roll>
                </Link>
                <Link to={`/signup${next}`} className="btn btn-primary min-h-10 px-4">
                  <Roll>Sign up</Roll>
                </Link>
              </div>
            )}
            <StickerMenu />
          </div>
        </div>
      </header>

      <NoticeBanner />

      {!supabaseConfigured && (
        <p role="alert" className="border-b-2 border-ink bg-danger-soft px-4 py-2 text-center text-sm font-bold text-danger">
          Backend not configured: set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.
        </p>
      )}

      <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-8 sm:px-6 sm:py-12">
        {/* Keyed by path so every page drops in. */}
        <div key={pathname} className="enter">
          <Outlet />
        </div>
      </main>
    </div>
  )
}
