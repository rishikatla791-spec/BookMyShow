import { createClient } from '@supabase/supabase-js'
import type { Database, Tables } from './database.types'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined

export const supabaseConfigured = Boolean(url && publishableKey)

// The publishable key is public by design: it ships in this bundle. Every protection lives in
// Postgres (grants + RLS), so the client is deliberately reachable from the console as
// `window.supabase` — try `update profiles set role` from there and watch it fail.
export const supabase = createClient<Database>(url ?? 'http://localhost', publishableKey ?? 'missing', {
  auth: { flowType: 'pkce' },
})

if (typeof window !== 'undefined') {
  ;(window as unknown as { supabase: typeof supabase }).supabase = supabase
}

export type Profile = Tables<'profiles'>

/** Which OAuth providers are switched on for this project (public endpoint, no session needed). */
export async function fetchEnabledProviders(): Promise<{ google: boolean }> {
  if (!supabaseConfigured) return { google: false }
  try {
    const res = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: publishableKey! } })
    const settings = (await res.json()) as { external?: Record<string, boolean> }
    return { google: Boolean(settings.external?.google) }
  } catch {
    return { google: false }
  }
}
