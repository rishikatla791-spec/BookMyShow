// M9: reviews only from people whose ticket was scanned; hourly reminders; admin totals.
import { execSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { API_URL, bookFreeSeats, browserClient, FREE_MAP, makeAdmin, makeOrganizer, publishWithSeats, sampleEvent, serviceClient, signUp } from './helpers.ts'

describe('M9: reviews', () => {
  it('only attendees whose ticket was scanned at the door can review, once', async () => {
    const [present, absent] = await Promise.all([signUp({ full_name: 'Present Priya' }), signUp()])
    const { eventId, organizer, tickets } = await bookFreeSeats(present)
    await bookFreeSeats(absent, { eventId })
    const stranger = await signUp()

    // Holding a ticket is not enough: it has to be checked in.
    const early = await present.client.from('reviews').insert({ event_id: eventId, rating: 5, body: 'Great!' })
    expect(early.error?.code).toBe('42501')

    await organizer!.client.rpc('check_in', { p_code: tickets[0].code, p_event_id: eventId })
    const ok = await present.client.from('reviews').insert({ event_id: eventId, rating: 5, body: 'Loved the bands' }).select().single()
    expect(ok.error).toBeNull()
    expect(ok.data).toMatchObject({ user_id: present.id, rating: 5 })

    const twice = await present.client.from('reviews').insert({ event_id: eventId, rating: 4 })
    expect(twice.error?.code).toBe('23505')
    for (const u of [absent, stranger]) {
      const { error } = await u.client.from('reviews').insert({ event_id: eventId, rating: 1, body: 'Spam' })
      expect(error?.code).toBe('42501')
    }
    const spoof = await stranger.client.from('reviews').insert({ event_id: eventId, rating: 1, user_id: present.id } as never)
    expect(spoof.error?.code).toBe('42501')

    const invalid = await present.client.from('reviews').update({ rating: 9 }).eq('id', ok.data!.id)
    expect(invalid.error?.code).toBe('23514')
    const edit = await present.client.from('reviews').update({ rating: 4 }).eq('id', ok.data!.id).select('rating').single()
    expect(edit.data?.rating).toBe(4)
    const hijack = await stranger.client.from('reviews').update({ rating: 1 }).eq('id', ok.data!.id).select()
    expect(hijack.data).toEqual([])

    // Everyone can read them, with the author's display name.
    const { data: list } = await browserClient().rpc('event_reviews', { p_event_id: eventId })
    expect(list).toEqual([expect.objectContaining({ rating: 4, body: 'Loved the bands', author: 'Present Priya', mine: false })])
  })
})

describe('M9: 24-hour reminders', () => {
  it('pg_cron calls send-reminders every hour', () => {
    const out = execSync(`npx supabase db query --local -o json "select schedule, command from cron.job where jobname = 'send-reminders'"`, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    expect(out).toContain('"schedule": "0 * * * *"')
    expect(out).toContain("call_edge_function('send-reminders'")
  })

  it('finds confirmed bookings for events starting in 22-24 hours', async () => {
    const organizer = await makeOrganizer()
    const { data: soon } = await organizer.client
      .from('events')
      .insert(sampleEvent({ starts_at: new Date(Date.now() + 23 * 3_600_000).toISOString() }))
      .select()
      .single()
    await publishWithSeats(organizer.client, soon!.id, FREE_MAP)
    const buyer = await signUp()
    const { bookingId } = await bookFreeSeats(buyer, { eventId: soon!.id, count: 2 })

    const call = (secret?: string) =>
      fetch(`${API_URL}/functions/v1/send-reminders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(secret ? { 'x-internal-secret': secret } : {}) },
        body: '{}',
      })
    expect((await call()).status).toBe(403)
    const res = await call('local-internal-secret')
    expect(res.status).toBe(200)
    const body = (await res.json()) as { events: number; due: number; sent: number }
    expect(body.events).toBeGreaterThanOrEqual(1)
    expect(body.due).toBeGreaterThanOrEqual(1)
    // No RESEND_API_KEY locally: nothing is sent and the booking stays due for the next run.
    const { data } = await serviceClient().from('bookings').select('reminder_sent_at').eq('id', bookingId).single()
    expect(data?.reminder_sent_at).toBeNull()
  })
})

describe('M9: admin platform totals', () => {
  it('counts users, events, tickets and revenue, for admins only', async () => {
    const admin = await makeAdmin()
    const buyer = await signUp()
    await bookFreeSeats(buyer, { count: 2 })
    const { data, error } = await admin.client.rpc('admin_platform_stats')
    expect(error).toBeNull()
    const stats = data as Record<string, number>
    for (const key of ['users', 'organizers', 'events', 'events_published', 'tickets_sold', 'checked_in', 'revenue_paise', 'pending_requests']) {
      expect(typeof stats[key]).toBe('number')
    }
    expect(stats.tickets_sold).toBeGreaterThanOrEqual(2)
    const denied = await buyer.client.rpc('admin_platform_stats')
    expect(denied.error?.code).toBe('42501')
  })
})
