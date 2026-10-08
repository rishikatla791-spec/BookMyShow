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

/** A signed-up user promoted to admin with the secret key (as a seed script would). */
export async function makeAdmin(): Promise<TestUser> {
  const user = await signUp({ full_name: 'Test Admin' })
  await serviceClient().from('profiles').update({ role: 'admin' }).eq('id', user.id).throwOnError()
  return user
}

/** Goes through the real flow: request organizer access, an admin approves it. */
export async function makeOrganizer(admin?: TestUser, orgName = 'Test Club'): Promise<TestUser> {
  const reviewer = admin ?? (await makeAdmin())
  const user = await signUp({ full_name: 'Test Organizer' })
  const { data: req, error } = await user.client.rpc('request_organizer', { p_org_name: orgName })
  if (error) throw error
  const { error: reviewError } = await reviewer.client.rpc('review_organizer_request', {
    p_request_id: req!.id,
    p_approve: true,
  })
  if (reviewError) throw reviewError
  return user
}

export function inDays(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString()
}

export const sampleEvent = (overrides: Record<string, unknown> = {}) => ({
  title: 'Spring Fest 2027',
  description: 'Music, food stalls and a battle of the bands.',
  category: 'fest',
  city: 'Hyderabad',
  venue: 'Main Auditorium',
  host_name: 'Test Club',
  starts_at: inDays(30),
  ...overrides,
})

export const SMALL_MAP = {
  tiers: [
    { name: 'Gold', price_paise: 50000, color: 'lemon' },
    { name: 'Silver', price_paise: 30000, color: 'lilac' },
  ],
  rows: [
    { label: 'A', seats: 4, tier: 'Gold' },
    { label: 'B', seats: 4, tier: 'Silver' },
  ],
}

/** Saves a seat map (default 2 rows x 4 seats) and publishes the event. */
export async function publishWithSeats(client: Client, eventId: string, map = SMALL_MAP) {
  const saved = await client.rpc('save_seat_map', { p_event_id: eventId, p_tiers: map.tiers, p_rows: map.rows })
  if (saved.error) throw saved.error
  const { error } = await client.from('events').update({ status: 'published' }).eq('id', eventId)
  if (error) throw error
}

export const FREE_MAP = { tiers: [{ name: 'Free', price_paise: 0, color: 'mint' }], rows: [{ label: 'A', seats: 6, tier: 'Free' }] }

/** A published free event and a confirmed booking through the real create-order function. */
export async function bookFreeSeats(buyer: TestUser, opts: { organizer?: TestUser; eventId?: string; count?: number } = {}) {
  let eventId = opts.eventId
  const organizer = opts.organizer ?? (eventId ? undefined : await makeOrganizer())
  if (!eventId) {
    const { data: ev } = await organizer!.client.from('events').insert(sampleEvent()).select().single()
    await publishWithSeats(organizer!.client, ev!.id, FREE_MAP)
    eventId = ev!.id
  }
  const { data: free } = await buyer.client.from('seats').select('id').eq('event_id', eventId).eq('status', 'available').order('seat_number').limit(opts.count ?? 1)
  await buyer.client.rpc('hold_seats', { p_event_id: eventId, p_seat_ids: free!.map((s) => s.id) }).throwOnError()
  const { data, error } = await buyer.client.functions.invoke('create-order', { body: { event_id: eventId } })
  if (error) throw error
  const { data: tickets } = await buyer.client.from('tickets').select('id, code, seat_id').eq('booking_id', data.booking_id)
  return { eventId: eventId!, organizer, bookingId: data.booking_id as string, tickets: tickets! }
}
