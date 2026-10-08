// M8 "done when": scanning the same ticket twice shows "already used"; an organizer of another
// event cannot check it in.
import { execSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { bookFreeSeats, makeAdmin, makeOrganizer, serviceClient, signUp } from './helpers.ts'

describe('M8: door check-in', () => {
  it('admits a ticket once; the second scan says already used', async () => {
    const buyer = await signUp({ full_name: 'Kiran' })
    const { eventId, organizer, tickets } = await bookFreeSeats(buyer)

    const first = await organizer!.client.rpc('check_in', { p_code: tickets[0].code, p_event_id: eventId })
    expect(first.data).toMatchObject({ status: 'admitted', row: 'A', seat: 1, tier: 'Free', holder: 'Kiran' })

    const second = await organizer!.client.rpc('check_in', { p_code: tickets[0].code, p_event_id: eventId })
    expect(second.data).toMatchObject({ status: 'already_used', row: 'A', seat: 1 })
    expect((second.data as { checked_in_at: string }).checked_in_at).toBeTruthy()

    const { data } = await buyer.client.from('tickets').select('checked_in_at, checked_in_by').eq('id', tickets[0].id).single()
    expect(data?.checked_in_by).toBe(organizer!.id)
  })

  it('two scanners on the same screenshot at the same moment admit it once', async () => {
    const buyer = await signUp()
    const { eventId, organizer, tickets } = await bookFreeSeats(buyer)
    const results = await Promise.all(
      Array.from({ length: 8 }, () => organizer!.client.rpc('check_in', { p_code: tickets[0].code, p_event_id: eventId })),
    )
    const statuses = results.map((r) => (r.data as { status: string }).status)
    expect(statuses.filter((s) => s === 'admitted')).toHaveLength(1)
    expect(statuses.filter((s) => s === 'already_used')).toHaveLength(7)
  })

  it('an organizer of another event, or an attendee, cannot check it in', async () => {
    const buyer = await signUp()
    const { eventId, tickets } = await bookFreeSeats(buyer)
    const otherOrganizer = await makeOrganizer()
    const attendee = await signUp()

    for (const intruder of [otherOrganizer, attendee, buyer]) {
      const { data } = await intruder.client.rpc('check_in', { p_code: tickets[0].code, p_event_id: eventId })
      expect(data).toEqual({ status: 'forbidden' }) // and no seat or holder details leak
    }
    const { data: still } = await serviceClient().from('tickets').select('checked_in_at').eq('id', tickets[0].id).single()
    expect(still?.checked_in_at).toBeNull()
  })

  it("scanning another of your events' tickets says wrong event; junk says not found", async () => {
    const organizer = await makeOrganizer()
    const buyer = await signUp()
    const a = await bookFreeSeats(buyer, { organizer })
    const b = await bookFreeSeats(buyer, { organizer })
    const wrong = await organizer.client.rpc('check_in', { p_code: a.tickets[0].code, p_event_id: b.eventId })
    expect(wrong.data).toEqual({ status: 'wrong_event' })
    const junk = await organizer.client.rpc('check_in', { p_code: 'not-a-code', p_event_id: a.eventId })
    expect(junk.data).toEqual({ status: 'not_found' })
    const unknown = await organizer.client.rpc('check_in', { p_code: crypto.randomUUID(), p_event_id: a.eventId })
    expect(unknown.data).toEqual({ status: 'not_found' })
  })

  it('admins can scan any event', async () => {
    const admin = await makeAdmin()
    const buyer = await signUp()
    const { eventId, tickets } = await bookFreeSeats(buyer)
    const { data } = await admin.client.rpc('check_in', { p_code: tickets[0].code, p_event_id: eventId })
    expect((data as { status: string }).status).toBe('admitted')
  })
})

describe('M8: sales dashboard', () => {
  it('counts seats sold per tier, revenue and check-ins, for the organizer only', async () => {
    const organizer = await makeOrganizer()
    const [b1, b2] = await Promise.all([signUp(), signUp()])
    const first = await bookFreeSeats(b1, { organizer, count: 2 })
    await bookFreeSeats(b2, { eventId: first.eventId, count: 1 })
    await organizer.client.rpc('check_in', { p_code: first.tickets[0].code, p_event_id: first.eventId })

    const { data, error } = await organizer.client.rpc('event_stats', { p_event_id: first.eventId })
    expect(error).toBeNull()
    const stats = data as { tiers: { name: string; seats: number; sold: number }[]; tickets: number; checked_in: number; bookings: number; revenue_paise: number; recent_check_ins: { row: string }[] }
    expect(stats.tiers).toEqual([expect.objectContaining({ name: 'Free', seats: 6, sold: 3 })])
    expect(stats).toMatchObject({ tickets: 3, checked_in: 1, bookings: 2, revenue_paise: 0 })
    expect(stats.recent_check_ins).toHaveLength(1)

    const stranger = await makeOrganizer()
    const denied = await stranger.client.rpc('event_stats', { p_event_id: first.eventId })
    expect(denied.error?.code).toBe('42501')
  })
})

describe('M8: cancelling an event', () => {
  it('keeps tickets, cancels bookings, blocks check-in, and emails holders via pg_net', async () => {
    const buyer = await signUp()
    const { eventId, organizer, bookingId, tickets } = await bookFreeSeats(buyer, { count: 2 })
    const intruder = await makeOrganizer()
    const denied = await intruder.client.rpc('cancel_event', { p_event_id: eventId })
    expect(denied.error?.code).toBe('42501')

    const { data, error } = await organizer!.client.rpc('cancel_event', { p_event_id: eventId, p_reason: 'Venue flooded' })
    expect(error).toBeNull()
    expect(data).toEqual({ status: 'cancelled', bookings: 1 })

    const { data: booking } = await buyer.client.from('bookings').select('status').eq('id', bookingId).single()
    expect(booking?.status).toBe('cancelled') // free booking; a paid one becomes refund_pending
    expect((await buyer.client.from('tickets').select('id').eq('booking_id', bookingId)).data).toHaveLength(2)

    const scan = await organizer!.client.rpc('check_in', { p_code: tickets[0].code, p_event_id: eventId })
    expect(scan.data).toEqual({ status: 'event_cancelled' })
    const again = await organizer!.client.rpc('cancel_event', { p_event_id: eventId })
    expect(again.error?.message).toMatch(/already cancelled/)
    const edit = await organizer!.client.from('events').update({ title: 'Back on' }).eq('id', eventId)
    expect(edit.error?.message).toMatch(/Cancelled/)

    let found = ''
    for (let i = 0; i < 30 && !found; i++) {
      await new Promise((r) => setTimeout(r, 500))
      const out = execSync(
        `npx supabase db query --local -o json "select status_code, content from net._http_response where created > now() - interval '2 minutes' and content like '%holders%' order by id desc limit 3"`,
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
      )
      if (out.includes('"status_code": 200')) found = out
    }
    expect(found).toMatch(/holders\\":1|"holders":1/)
  })
})
