// M4 "done when": the race test passes (two users, one seat, exactly one wins), and a held seat
// frees itself after 10 minutes with the tab closed.
import { execSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { browserClient, makeOrganizer, publishWithSeats, sampleEvent, serviceClient, signUp, type TestUser } from './helpers.ts'

async function publishedEvent(organizer?: TestUser) {
  const org = organizer ?? (await makeOrganizer())
  const { data: ev, error } = await org.client.from('events').insert(sampleEvent()).select().single()
  if (error) throw error
  await publishWithSeats(org.client, ev.id)
  const { data: seats } = await browserClient()
    .from('seats')
    .select('id, row_label, seat_number')
    .eq('event_id', ev.id)
    .order('row_label')
    .order('seat_number')
  return { event: ev, seats: seats!, organizer: org }
}

async function seatState(seatId: string) {
  const { data } = await serviceClient().from('seats').select('status, held_by, held_until').eq('id', seatId).single()
  return data!
}

describe('M4: holding seats', () => {
  it('holds seats for 10 minutes; the holder sees them in my_holds(), others only see "held"', async () => {
    const { event, seats } = await publishedEvent()
    const buyer = await signUp()
    const before = Date.now()
    const { data: until, error } = await buyer.client.rpc('hold_seats', { p_event_id: event.id, p_seat_ids: [seats[0].id, seats[1].id] })
    expect(error).toBeNull()
    const ms = new Date(until!).getTime() - before
    expect(ms).toBeGreaterThan(9.5 * 60_000)
    expect(ms).toBeLessThan(10.5 * 60_000)

    const mine = await buyer.client.rpc('my_holds', { p_event_id: event.id })
    expect(mine.data?.map((h) => h.seat_id).sort()).toEqual([seats[0].id, seats[1].id].sort())

    const stranger = await signUp()
    const theirs = await stranger.client.rpc('my_holds', { p_event_id: event.id })
    expect(theirs.data).toEqual([])
    const publicView = await browserClient().from('seats').select('status').eq('id', seats[0].id).single()
    expect(publicView.data?.status).toBe('held')
  })

  it('two people, one seat, same moment: exactly one wins', async () => {
    const { event, seats } = await publishedEvent()
    const [a, b] = await Promise.all([signUp(), signUp()])
    const results = await Promise.all([
      a.client.rpc('hold_seats', { p_event_id: event.id, p_seat_ids: [seats[0].id] }),
      b.client.rpc('hold_seats', { p_event_id: event.id, p_seat_ids: [seats[0].id] }),
    ])
    const winners = results.filter((r) => !r.error)
    const losers = results.filter((r) => r.error)
    expect(winners).toHaveLength(1)
    expect(losers).toHaveLength(1)
    expect(losers[0].error?.message).toMatch(/Row A seat 1 was just taken/)
    expect(losers[0].error?.hint).toBe('SEAT_TAKEN')

    const winner = results[0].error ? b : a
    expect((await seatState(seats[0].id)).held_by).toBe(winner.id)
  })

  it('50 simultaneous holds on the same seat: exactly one succeeds', async () => {
    const { event, seats } = await publishedEvent()
    const buyers = await Promise.all(Array.from({ length: 50 }, () => signUp()))
    const results = await Promise.all(buyers.map((u) => u.client.rpc('hold_seats', { p_event_id: event.id, p_seat_ids: [seats[3].id] })))
    expect(results.filter((r) => !r.error)).toHaveLength(1)
    expect(results.filter((r) => r.error?.hint === 'SEAT_TAKEN')).toHaveLength(49)
  })

  it('overlapping holds in opposite orders never deadlock', async () => {
    const { event, seats } = await publishedEvent()
    for (let round = 0; round < 5; round++) {
      const [a, b] = await Promise.all([signUp(), signUp()])
      const pair = [seats[round].id, seats[round + 1].id]
      const results = await Promise.all([
        a.client.rpc('hold_seats', { p_event_id: event.id, p_seat_ids: pair }),
        b.client.rpc('hold_seats', { p_event_id: event.id, p_seat_ids: [...pair].reverse() }),
      ])
      expect(results.map((r) => r.error?.code).filter((c) => c === '40P01')).toEqual([]) // deadlock_detected
      expect(results.filter((r) => !r.error)).toHaveLength(1)
      await Promise.all([a, b].map((u) => u.client.rpc('release_my_holds', { p_event_id: event.id })))
    }
  })

  it('a failed hold changes nothing (all or none)', async () => {
    const { event, seats } = await publishedEvent()
    const [a, b] = await Promise.all([signUp(), signUp()])
    await a.client.rpc('hold_seats', { p_event_id: event.id, p_seat_ids: [seats[2].id] })
    const res = await b.client.rpc('hold_seats', { p_event_id: event.id, p_seat_ids: [seats[0].id, seats[1].id, seats[2].id] })
    expect(res.error?.hint).toBe('SEAT_TAKEN')
    expect((await seatState(seats[0].id)).status).toBe('available')
    expect((await seatState(seats[1].id)).status).toBe('available')
  })

  it('a new selection replaces your hold; release gives everything back', async () => {
    const { event, seats } = await publishedEvent()
    const buyer = await signUp()
    await buyer.client.rpc('hold_seats', { p_event_id: event.id, p_seat_ids: [seats[0].id, seats[1].id] })
    await buyer.client.rpc('hold_seats', { p_event_id: event.id, p_seat_ids: [seats[1].id, seats[2].id] })
    expect((await seatState(seats[0].id)).status).toBe('available')
    expect((await seatState(seats[1].id)).status).toBe('held')
    expect((await seatState(seats[2].id)).status).toBe('held')

    const { data: released } = await buyer.client.rpc('release_my_holds', { p_event_id: event.id })
    expect(released).toBe(2)
    expect((await seatState(seats[2].id)).status).toBe('available')
  })

  it('limits: 1 to 6 seats, signed in, published events, seats of this event only', async () => {
    const { event, seats } = await publishedEvent()
    const other = await publishedEvent()
    const buyer = await signUp()
    const ids = seats.map((s) => s.id)

    const seven = await buyer.client.rpc('hold_seats', { p_event_id: event.id, p_seat_ids: ids.slice(0, 7) })
    expect(seven.error?.message).toMatch(/between 1 and 6/)
    const none = await buyer.client.rpc('hold_seats', { p_event_id: event.id, p_seat_ids: [] })
    expect(none.error?.message).toMatch(/between 1 and 6/)
    const foreign = await buyer.client.rpc('hold_seats', { p_event_id: event.id, p_seat_ids: [other.seats[0].id] })
    expect(foreign.error?.message).toMatch(/do not exist/)
    const anon = await browserClient().rpc('hold_seats', { p_event_id: event.id, p_seat_ids: [ids[0]] })
    expect(anon.error).not.toBeNull()

    const { data: draft } = await other.organizer.client.from('events').insert(sampleEvent()).select().single()
    const notOnSale = await buyer.client.rpc('hold_seats', { p_event_id: draft!.id, p_seat_ids: [ids[0]] })
    expect(notOnSale.error?.message).toMatch(/not on sale/)
  })
})

describe('M4: expired holds', () => {
  it('an expired hold can be taken by someone else, and the sweeper frees it', async () => {
    const { event, seats } = await publishedEvent()
    const [a, b] = await Promise.all([signUp(), signUp()])
    await a.client.rpc('hold_seats', { p_event_id: event.id, p_seat_ids: [seats[0].id, seats[1].id] })
    // Pretend 10 minutes passed (the tab was closed).
    await serviceClient().from('seats').update({ held_until: new Date(Date.now() - 1000).toISOString() }).eq('event_id', event.id).eq('status', 'held').throwOnError()

    const steal = await b.client.rpc('hold_seats', { p_event_id: event.id, p_seat_ids: [seats[0].id] })
    expect(steal.error).toBeNull()
    expect((await a.client.rpc('my_holds', { p_event_id: event.id })).data).toEqual([])

    const { data: freed } = await serviceClient().rpc('release_expired_holds')
    expect(freed).toBeGreaterThanOrEqual(1)
    expect(await seatState(seats[1].id)).toEqual({ status: 'available', held_by: null, held_until: null })
    expect((await seatState(seats[0].id)).held_by).toBe(b.id) // b's fresh hold is untouched
  })

  it('only the service role may run the sweeper', async () => {
    const user = await signUp()
    const { error } = await user.client.rpc('release_expired_holds')
    expect(error?.code).toBe('42501')
  })

  it('pg_cron runs the sweeper every minute', () => {
    const out = execSync(`npx supabase db query --local -o json "select jobname, schedule, command, active from cron.job where jobname = 'release-expired-holds'"`, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    expect(out).toContain('"schedule": "* * * * *"')
    expect(out).toContain('select public.release_expired_holds()')
    expect(out).toContain('"active": true')
  })
})
