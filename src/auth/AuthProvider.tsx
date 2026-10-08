import type { Session } from '@supabase/supabase-js'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { supabase, type Profile } from '../lib/supabase'
import { AuthContext, type AuthNotice, type AuthState } from './context'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  // Remember whose profile we fetched, so a missing row still counts as "loaded".
  const [fetched, setFetched] = useState<{ userId: string; row: Profile | null } | null>(null)

  const [notice, setNotice] = useState<AuthNotice | null>(null)

  useEffect(() => {
    // Fires INITIAL_SESSION straight away, then on every sign-in, sign-out and token refresh.
    // No Supabase calls inside this callback: the profile fetch happens in the effect below.
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      setSession(next)
      setLoading(false)
      if (event === 'INITIAL_SESSION') {
        const found = readRedirectResult(Boolean(next))
        if (found) setNotice(found)
      }
    })
    return () => data.subscription.unsubscribe()
  }, [])

  const userId = session?.user.id

  const loadProfile = useCallback(async (id: string) => {
    const { data } = await supabase.from('profiles').select('*').eq('id', id).maybeSingle()
    return data
  }, [])

  useEffect(() => {
    if (!userId) return
    let cancelled = false
    loadProfile(userId).then((row) => {
      if (!cancelled) setFetched({ userId, row })
    })
    return () => {
      cancelled = true
    }
  }, [userId, loadProfile])

  const refreshProfile = useCallback(async () => {
    if (userId) setFetched({ userId, row: await loadProfile(userId) })
  }, [userId, loadProfile])

  const signOut = useCallback(async () => {
    await supabase.auth.signOut()
    setFetched(null)
  }, [])

  const value = useMemo<AuthState>(
    () => ({
      session,
      profile: fetched && fetched.userId === userId ? fetched.row : null,
      loading,
      profileLoading: Boolean(userId) && fetched?.userId !== userId,
      refreshProfile,
      signOut,
      notice,
      dismissNotice: () => setNotice(null),
    }),
    [session, fetched, userId, loading, refreshProfile, signOut, notice],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

/**
 * Email links come back as ?code=... (PKCE) or with ?error_description=... when they fail.
 * supabase-js exchanges the code itself; this only explains the outcome.
 * A code that did not produce a session means the link was opened in another browser:
 * the email is confirmed, the user just has to sign in here.
 */
function readRedirectResult(signedIn: boolean): AuthNotice | null {
  const url = new URL(window.location.href)
  const hash = new URLSearchParams(url.hash.slice(1))
  const error = url.searchParams.get('error_description') ?? hash.get('error_description')
  const code = url.searchParams.get('code')
  if (!error && !code) return null
  // The router strips these params afterwards (AppShell), so its location stays in sync.
  if (error) return { tone: 'error', text: error }
  if (!signedIn) return { tone: 'info', text: 'Email confirmed. Sign in to continue.', action: 'signin' }
  return { tone: 'success', text: "You're in. Welcome to SeatSync." }
}
