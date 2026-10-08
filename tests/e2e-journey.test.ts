// The whole product from every side, as one story: a new user becomes a host, the admin approves,
// the host publishes a hackathon, an attendee finds it and books, the door admits her once, she
// reviews it, and the host cancels. Mirrors the manual walkthrough done in the browser.
import { describe, expect, it } from 'vitest'
import { makeAdmin, makeOrganizer, browserClient, sampleEvent, signUp } from './helpers.ts'

describe('Journey: user, admin, host, attendee', () => {
  it('works end to end, and every role stays inside its lane', async () => {
    const admin = await makeAdmin()
    const host = await signUp({ full_name: 'Nisha Host' })
    const attendee = await signUp({ full_name: 'Bela' })
    const otherHost = await makeOrganizer(admin)

    // A new user cannot host until approved.
    expect((await host.client.from('events').insert(sampleEvent())).error?.code).toBe('42501')
    const { data: req } = await host.client.rpc('request_organizer', { p_org_name: 'Hackers Guild' })
    await admin.client.rpc('review_organizer_request', { p_request_id: req!.id, p_approve: true }).throwOnError()

    // The host creates a draft hackathon: invisible to everyone else.
    const title = `Journey Hack ${Date.now()}`
    const { data: ev } = await host.client.from('events').insert(sampleEvent({ title, category: 'hackathon', host_name: 'Hackers Guild' })).select().single()
    expect((await attendee.client.from('events').select('id').eq('id', ev!.id)).data).toEqual([])
    expect((await host.client.from('events').update({ status: 'published' }).eq('id', ev!.id)).error?.message).toMatch(/seat map/)

    await host.client
      .rpc('save_seat_map', {
        p_event_id: ev!.id,
        p_tiers: [
          { name: 'Gold', price_paise: 50000, color: 'lemon' },
          { name: 'Silver', price_paise: 0, color: 'lilac' },
        ],
        p_rows: Array.from({ length: 10 }, (_, i) => ({ label: String.fromCharCode(65 + i), seats: 20, tier: i < 3 ? 'Gold' : 'Silver' })),
      })
      .throwOnError()
    await host.client.from('events').update({ status: 'published' }).eq('id', ev!.id).throwOnError()

    // The attendee finds it by searching "journey" in the hackathon category.
    const found = await browserClient().from('events').select('id').eq('status', 'published').eq('category', 'hackathon').textSearch('fts', 'journey:*')
    expect(found.data?.map((e) => e.id)).toContain(ev!.id)

    // Holds two free Silver seats and checks out through the real function.
    const { data: seats } = await attendee.client.from('seats').select('id').eq('event_id', ev!.id).eq('row_label', 'D').order('seat_number').limit(2)
    await attendee.client.rpc('hold_seats', { p_event_id: ev!.id, p_seat_ids: seats!.map((s) => s.id) }).throwOnError()
    const { data: order, error } = await attendee.client.functions.invoke('create-order', { body: { event_id: ev!.id } })
    expect(error).toBeNull()
    expect(order).toMatchObject({ free: true, status: 'confirmed' })
    const { data: tickets } = await attendee.client.from('tickets').select('id, code, qr_path').eq('booking_id', order.booking_id)
    expect(tickets).toHaveLength(2)
    expect(tickets!.every((t) => t.qr_path)).toBe(true)

    // The host sees the sale; another host sees nothing.
    const stats = (await host.client.rpc('event_stats', { p_event_id: ev!.id })).data as { tickets: number }
    expect(stats.tickets).toBe(2)
    expect((await otherHost.client.rpc('event_stats', { p_event_id: ev!.id })).error?.code).toBe('42501')

    // The door: other host refused, real host admits once.
    const code = tickets![0].code
    expect((await otherHost.client.rpc('check_in', { p_code: code, p_event_id: ev!.id })).data).toEqual({ status: 'forbidden' })
    expect((await host.client.rpc('check_in', { p_code: code, p_event_id: ev!.id })).data).toMatchObject({ status: 'admitted', holder: 'Bela' })
    expect((await host.client.rpc('check_in', { p_code: code, p_event_id: ev!.id })).data).toMatchObject({ status: 'already_used' })

    // Having been scanned in, the attendee may review it.
    await attendee.client.from('reviews').insert({ event_id: ev!.id, rating: 5, body: 'Mentors were great.' }).throwOnError()

    // The host cancels: the attendee keeps her tickets, the booking is cancelled, the door is closed.
    await host.client.rpc('cancel_event', { p_event_id: ev!.id, p_reason: 'Lab maintenance' }).throwOnError()
    const { data: booking } = await attendee.client.from('bookings').select('status').eq('id', order.booking_id).single()
    expect(booking?.status).toBe('cancelled')
    expect((await attendee.client.from('tickets').select('id').eq('booking_id', order.booking_id)).data).toHaveLength(2)
    expect((await host.client.rpc('check_in', { p_code: tickets![1].code, p_event_id: ev!.id })).data).toEqual({ status: 'event_cancelled' })

    // The admin sees it all in the platform totals.
    const totals = (await admin.client.rpc('admin_platform_stats')).data as { events_cancelled: number }
    expect(totals.events_cancelled).toBeGreaterThanOrEqual(1)
  })
})
