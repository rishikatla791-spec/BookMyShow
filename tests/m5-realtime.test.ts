// M5 "done when": two browsers side by side see each other's holds within a second.
import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js'
import { afterEach, describe, expect, it } from 'vitest'
import { browserClient, makeOrganizer, publishWithSeats, sampleEvent, signUp } from './helpers.ts'

const channels: [SupabaseClient, RealtimeChannel][] = []
afterEach(async () => {
  await Promise.all(channels.splice(0).map(([client, ch]) => client.removeChannel(ch)))
})

/**
 * SUBSCRIBED only confirms the channel join. Postgres changes are flowing once the server sends
 * its system message "Subscribed to PostgreSQL" (the first subscription also creates the slot).
 */
function listening(channel: RealtimeChannel) {
  return new Promise<void>((resolve, reject) => {
    channel.on('system', {}, (payload: { extension?: string; status?: string; message?: string }) => {
      if (payload.extension === 'postgres_changes') {
        if (payload.status === 'ok') resolve()
        else reject(new Error(payload.message))
      }
    })
    channel.subscribe((status, err) => {
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') reject(err ?? new Error(status))
    })
  })
}

function subscribed(channel: RealtimeChannel) {
  return new Promise<void>((resolve, reject) => {
    channel.subscribe((status, err) => {
      if (status === 'SUBSCRIBED') resolve()
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') reject(err ?? new Error(status))
    })
  })
}

async function liveEvent() {
  const organizer = await makeOrganizer()
  const { data: ev } = await organizer.client.from('events').insert(sampleEvent()).select().single()
  await publishWithSeats(organizer.client, ev!.id)
  const { data: seats } = await browserClient().from('seats').select('id').eq('event_id', ev!.id).order('row_label').order('seat_number')
  return { eventId: ev!.id, seats: seats! }
}

describe('M5: live seat map', () => {
  it("a second browser sees a hold within a second, without learning who holds it", async () => {
    const { eventId, seats } = await liveEvent()
    const watcher = browserClient() // signed-out visitor with the page open
    const buyer = await signUp()

    const received: { at: number; record: Record<string, unknown> }[] = []
    const ch = watcher
      .channel(`seats:${eventId}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'seats', filter: `event_id=eq.${eventId}` }, (payload) =>
        received.push({ at: Date.now(), record: payload.new }),
      )
    channels.push([watcher, ch])
    await listening(ch)

    const sentAt = Date.now()
    const { error } = await buyer.client.rpc('hold_seats', { p_event_id: eventId, p_seat_ids: [seats[0].id] })
    expect(error).toBeNull()

    for (let i = 0; i < 40 && received.length === 0; i++) await new Promise((r) => setTimeout(r, 50))
    expect(received).toHaveLength(1)
    expect(received[0].at - sentAt).toBeLessThan(1000)
    expect(received[0].record).toMatchObject({ id: seats[0].id, status: 'held' })
    expect(received[0].record.held_until).toBeTruthy()
    // Column privileges apply to change payloads: the holder is never broadcast.
    expect(received[0].record).not.toHaveProperty('held_by')
    expect(received[0].record).not.toHaveProperty('booking_id')
  })

  it('draft events stream nothing to the public', async () => {
    const organizer = await makeOrganizer()
    const { data: ev } = await organizer.client.from('events').insert(sampleEvent()).select().single()
    await organizer.client.rpc('save_seat_map', { p_event_id: ev!.id, p_tiers: [{ name: 'GA', price_paise: 0 }], p_rows: [{ label: 'A', seats: 2, tier: 'GA' }] })
    const watcher = browserClient()
    const received: unknown[] = []
    const ch = watcher
      .channel(`seats:${ev!.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'seats', filter: `event_id=eq.${ev!.id}` }, (p) => received.push(p))
    channels.push([watcher, ch])
    await listening(ch)

    // The organizer rebuilds the draft map: inserts and deletes on seats nobody else may read.
    await organizer.client.rpc('save_seat_map', { p_event_id: ev!.id, p_tiers: [{ name: 'GA', price_paise: 0 }], p_rows: [{ label: 'A', seats: 3, tier: 'GA' }] })
    await new Promise((r) => setTimeout(r, 1200))
    expect(received.filter((p) => (p as { eventType: string }).eventType !== 'DELETE')).toEqual([])
  })

  it('presence counts the people viewing an event', async () => {
    const { eventId } = await liveEvent()
    const viewers = [browserClient(), browserClient(), browserClient()]
    const counts: number[] = []
    const subs = viewers.map((client, i) => {
      const ch = client.channel(`event:${eventId}`, { config: { presence: { key: `tab-${i}` } } })
      ch.on('presence', { event: 'sync' }, () => {
        if (i === 0) counts.push(Object.keys(ch.presenceState()).length)
      })
      channels.push([client, ch])
      return subscribed(ch).then(() => ch.track({ joined_at: Date.now() }))
    })
    await Promise.all(subs)
    for (let i = 0; i < 40 && counts.at(-1) !== 3; i++) await new Promise((r) => setTimeout(r, 100))
    expect(counts.at(-1)).toBe(3)

    // One tab closes: the others see the count drop.
    const [client, ch] = channels.pop()!
    await client.removeChannel(ch)
    for (let i = 0; i < 60 && counts.at(-1) !== 2; i++) await new Promise((r) => setTimeout(r, 100))
    expect(counts.at(-1)).toBe(2)
  })
})
