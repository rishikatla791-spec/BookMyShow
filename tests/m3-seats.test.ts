// M3 "done when": creating a 10 x 20 map makes 200 seat rows in one RPC call.
import { describe, expect, it } from 'vitest'
import { browserClient, makeOrganizer, publishWithSeats, sampleEvent, serviceClient, signUp, type TestUser } from './helpers.ts'

const LETTERS = 'ABCDEFGHIJ'.split('')

function tenByTwenty() {
  return {
    tiers: [
      { name: 'Gold', price_paise: 50000, color: 'lemon' },
      { name: 'Silver', price_paise: 30000, color: 'lilac' },
    ],
    rows: LETTERS.map((label, i) => ({ label, seats: 20, tier: i < 3 ? 'Gold' : 'Silver' })),
  }
}

async function draftEvent(organizer: TestUser) {
  const { data, error } = await organizer.client.from('events').insert(sampleEvent()).select().single()
  if (error) throw error
  return data
}

describe('M3: building a seat map', () => {
  it('a 10 x 20 map is 200 seat rows from a single RPC call', async () => {
    const organizer = await makeOrganizer()
    const ev = await draftEvent(organizer)
    const map = tenByTwenty()

    const { data, error } = await organizer.client.rpc('save_seat_map', { p_event_id: ev.id, p_tiers: map.tiers, p_rows: map.rows })
    expect(error).toBeNull()
    expect(data).toEqual({ tiers: 2, rows: 10, seats: 200 })

    const { count } = await serviceClient().from('seats').select('id', { count: 'exact', head: true }).eq('event_id', ev.id)
    expect(count).toBe(200)

    const { data: tiers } = await organizer.client.from('price_tiers').select('id, name, price_paise').eq('event_id', ev.id).order('sort')
    expect(tiers?.map((t) => [t.name, t.price_paise])).toEqual([
      ['Gold', 50000],
      ['Silver', 30000],
    ])
    const gold = await serviceClient().from('seats').select('id', { count: 'exact', head: true }).eq('tier_id', tiers![0].id)
    expect(gold.count).toBe(60)

    const { data: a1 } = await serviceClient().from('seats').select('row_label, seat_number, status').eq('event_id', ev.id).eq('row_label', 'J').eq('seat_number', 20).single()
    expect(a1).toEqual({ row_label: 'J', seat_number: 20, status: 'available' })
  })

  it('saving again replaces the map', async () => {
    const organizer = await makeOrganizer()
    const ev = await draftEvent(organizer)
    const map = tenByTwenty()
    await organizer.client.rpc('save_seat_map', { p_event_id: ev.id, p_tiers: map.tiers, p_rows: map.rows })
    await organizer.client.rpc('save_seat_map', { p_event_id: ev.id, p_tiers: [{ name: 'GA', price_paise: 0 }], p_rows: [{ label: 'A', seats: 5, tier: 'GA' }] })
    const { count } = await serviceClient().from('seats').select('id', { count: 'exact', head: true }).eq('event_id', ev.id)
    expect(count).toBe(5)
  })

  it('only the organizer of the event can save its map', async () => {
    const organizer = await makeOrganizer()
    const other = await makeOrganizer()
    const attendee = await signUp()
    const ev = await draftEvent(organizer)
    const map = tenByTwenty()
    for (const intruder of [other, attendee]) {
      const { error } = await intruder.client.rpc('save_seat_map', { p_event_id: ev.id, p_tiers: map.tiers, p_rows: map.rows })
      expect(error?.code).toBe('42501')
    }
    const anon = await browserClient().rpc('save_seat_map', { p_event_id: ev.id, p_tiers: map.tiers, p_rows: map.rows })
    expect(anon.error).not.toBeNull()
  })

  it('rejects bad maps', async () => {
    const organizer = await makeOrganizer()
    const ev = await draftEvent(organizer)
    const tiers = [{ name: 'Gold', price_paise: 50000 }]
    const save = (t: unknown, r: unknown) => organizer.client.rpc('save_seat_map', { p_event_id: ev.id, p_tiers: t as never, p_rows: r as never })

    expect((await save([], [{ label: 'A', seats: 2, tier: 'Gold' }])).error?.message).toMatch(/between 1 and 8/)
    expect((await save(tiers, [{ label: 'A', seats: 2, tier: 'Gold' }, { label: 'A', seats: 3, tier: 'Gold' }])).error?.message).toMatch(/Row labels/)
    expect((await save(tiers, [{ label: 'A', seats: 2, tier: 'Platinum' }])).error?.message).toMatch(/price tiers/)
    expect((await save(tiers, [{ label: 'A', seats: 61, tier: 'Gold' }])).error?.message).toMatch(/between 1 and 60/)
    expect((await save(tiers, [{ label: 'A', seats: 2.5, tier: 'Gold' }])).error?.message).toMatch(/between 1 and 60/)
    expect((await save([{ name: 'Gold', price_paise: -1 }], [{ label: 'A', seats: 2, tier: 'Gold' }])).error?.code).toBe('23514')
    expect((await save([{ name: 'Gold', price_paise: 100, color: 'neon' }], [{ label: 'A', seats: 2, tier: 'Gold' }])).error?.code).toBe('23514')
    expect((await save(tiers, [{ label: 'a1', seats: 2, tier: 'Gold' }])).error?.code).toBe('23514')
    const unusedTier = await save([{ name: 'Gold', price_paise: 50000 }, { name: 'Ghost', price_paise: 20000 }], [{ label: 'A', seats: 2, tier: 'Gold' }])
    expect(unusedTier.error?.message).toMatch(/Tier "Ghost" has no rows/)
    const big = Array.from({ length: 40 }, (_, i) => ({ label: String.fromCharCode(65 + (i % 26)) + (i >= 26 ? 'A' : ''), seats: 60, tier: 'Gold' }))
    expect((await save(tiers, big)).error?.message).toMatch(/2000/)

    // A failed save changes nothing.
    const { count } = await serviceClient().from('seats').select('id', { count: 'exact', head: true }).eq('event_id', ev.id)
    expect(count).toBe(0)
  })

  it('is locked after the first sale and while seats are held', async () => {
    const organizer = await makeOrganizer()
    const ev = await draftEvent(organizer)
    const map = tenByTwenty()
    await organizer.client.rpc('save_seat_map', { p_event_id: ev.id, p_tiers: map.tiers, p_rows: map.rows })

    const { data: seat } = await serviceClient().from('seats').select('id').eq('event_id', ev.id).limit(1).single()
    await serviceClient()
      .from('seats')
      .update({ status: 'held', held_by: organizer.id, held_until: new Date(Date.now() + 600_000).toISOString() })
      .eq('id', seat!.id)
      .throwOnError()
    const whileHeld = await organizer.client.rpc('save_seat_map', { p_event_id: ev.id, p_tiers: map.tiers, p_rows: map.rows })
    expect(whileHeld.error?.message).toMatch(/being held/)

    await serviceClient().from('events').update({ first_sale_at: new Date().toISOString() }).eq('id', ev.id).throwOnError()
    const afterSale = await organizer.client.rpc('save_seat_map', { p_event_id: ev.id, p_tiers: map.tiers, p_rows: map.rows })
    expect(afterSale.error?.message).toMatch(/locked/)
  })
})

describe('M3: reading seats', () => {
  it('anyone reads the seats of a published event, but never who holds them', async () => {
    const organizer = await makeOrganizer()
    const ev = await draftEvent(organizer)
    await publishWithSeats(organizer.client, ev.id)

    const anon = browserClient()
    const { data, error } = await anon.from('seats').select('id, row_label, seat_number, status, held_until, tier_id').eq('event_id', ev.id)
    expect(error).toBeNull()
    expect(data).toHaveLength(8)

    const holder = await anon.from('seats').select('held_by').eq('event_id', ev.id)
    expect(holder.error?.code).toBe('42501')
    const star = await anon.from('seats').select('*').eq('event_id', ev.id)
    expect(star.error?.code).toBe('42501')
    const tiers = await anon.from('price_tiers').select('name, price_paise').eq('event_id', ev.id)
    expect(tiers.data).toHaveLength(2)
  })

  it("draft events' seats are visible only to their organizer", async () => {
    const organizer = await makeOrganizer()
    const attendee = await signUp()
    const ev = await draftEvent(organizer)
    await organizer.client.rpc('save_seat_map', { p_event_id: ev.id, p_tiers: [{ name: 'GA', price_paise: 0 }], p_rows: [{ label: 'A', seats: 3, tier: 'GA' }] })

    const own = await organizer.client.from('seats').select('id').eq('event_id', ev.id)
    expect(own.data).toHaveLength(3)
    for (const client of [attendee.client, browserClient()]) {
      const seats = await client.from('seats').select('id').eq('event_id', ev.id)
      expect(seats.data).toEqual([])
      const tiers = await client.from('price_tiers').select('id').eq('event_id', ev.id)
      expect(tiers.data).toEqual([])
    }
  })

  it('seats and tiers cannot be written directly', async () => {
    const organizer = await makeOrganizer()
    const ev = await draftEvent(organizer)
    await publishWithSeats(organizer.client, ev.id)
    const { data: seat } = await organizer.client.from('seats').select('id').eq('event_id', ev.id).limit(1).single()

    const book = await organizer.client.from('seats').update({ status: 'booked' } as never).eq('id', seat!.id)
    expect(book.error?.code).toBe('42501')
    const insert = await organizer.client.from('price_tiers').insert({ event_id: ev.id, name: 'Free', price_paise: 0 })
    expect(insert.error?.code).toBe('42501')
    const del = await organizer.client.from('seats').delete().eq('id', seat!.id)
    expect(del.error?.code).toBe('42501')
  })
})
