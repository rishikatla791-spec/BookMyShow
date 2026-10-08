import type { Session } from '@supabase/supabase-js'
import { createContext, useContext } from 'react'
import type { Profile } from '../lib/supabase'

export type AuthNotice = { tone: 'info' | 'success' | 'error'; text: string; action?: 'signin' }

export type AuthState = {
  session: Session | null
  profile: Profile | null
  /** True until the stored session has been read on first load. */
  loading: boolean
  /** True while the signed-in user's profile row is being fetched. */
  profileLoading: boolean
  refreshProfile: () => Promise<void>
  signOut: () => Promise<void>
  /** Outcome of an email-link redirect, shown once as a banner. */
  notice: AuthNotice | null
  dismissNotice: () => void
}

export const AuthContext = createContext<AuthState | null>(null)

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}

/** Query/hash params an auth redirect leaves behind. */
export const AUTH_REDIRECT_PARAMS = ['code', 'error', 'error_code', 'error_description'] as const
