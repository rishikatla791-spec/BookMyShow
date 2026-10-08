import type { Session } from '@supabase/supabase-js'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { supabase, type Profile } from '../lib/supabase'
import { AuthContext, type AuthState } from './context'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  // Remember whose profile we fetched, so a missing row still counts as "loaded".
  const [fetched, setFetched] = useState<{ userId: string; row: Profile | null } | null>(null)

  useEffect(() => {
    // Fires INITIAL_SESSION straight away, then on every sign-in, sign-out and token refresh.
    // No Supabase calls inside this callback: the profile fetch happens in the effect below.
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next)
      setLoading(false)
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
    }),
    [session, fetched, userId, loading, refreshProfile, signOut],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
