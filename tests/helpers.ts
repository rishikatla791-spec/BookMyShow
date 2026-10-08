import { execSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../src/lib/database.types.ts'

type LocalStatus = { API_URL: string; PUBLISHABLE_KEY: string; SECRET_KEY: string }

// Keys come from the running local stack, so no secret is ever written to a file.
const status = JSON.parse(
  execSync('npx supabase status -o json', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }),
) as LocalStatus

export const API_URL = status.API_URL

const noSession = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }

export type Client = SupabaseClient<Database>

/** Plays the part of the browser: publishable key, then whatever session it signs in to. */
export function browserClient(): Client {
  return createClient<Database>(status.API_URL, status.PUBLISHABLE_KEY, noSession)
}

/** Secret key: bypasses RLS. Only seed scripts, tests and Edge Functions may hold this. */
export function serviceClient(): Client {
  return createClient<Database>(status.API_URL, status.SECRET_KEY, noSession)
}

export type TestUser = { client: Client; id: string; email: string; password: string }

export async function signUp(metadata: Record<string, unknown> = {}): Promise<TestUser> {
  const client = browserClient()
  const email = `test-${randomUUID()}@seatsync.test`
  const password = `pw-${randomUUID()}`
  const { data, error } = await client.auth.signUp({ email, password, options: { data: metadata } })
  if (error) throw error
  if (!data.session || !data.user) throw new Error('Expected a session: are email confirmations off locally?')
  return { client, id: data.user.id, email, password }
}
