// The built-in test checkout (Razorpay not configured, DEMO_PAYMENTS on): only test cards work,
// the price is the server's, the booking must be yours, and confirmation is the same idempotent path.
import { describe, expect, it } from 'vitest'
import { browserClient, makeOrganizer, publishWithSeats, sampleEvent, serviceClient, signUp, type TestUser } from './helpers.ts'

const PAID = {
  tiers: [{ name: 'Gold', price_paise: 25000, color: 'lemon' }],
  rows: [{ label: 'A', seats: 6, tier: 'Gold' }],
}
const GOOD = { card_number: '4111 1111 1111 1111', expiry: '12/30', cvv: '123' }

async function demoOrder(buyer: TestUser, count = 2) {
  const organizer = await makeOrganizer()
  const { data: ev } = await organizer.client.from('events').insert(sampleEvent()).select().single()
  await publishWithSeats(organizer.client, ev!.id, PAID)
  const { data: seats } = await browserClient().from('seats').select('id').eq('event_id', ev!.id).order('seat_number').limit(count)
  await buyer.client.rpc('hold_seats', { p_event_id: ev!.id, p_seat_ids: seats!.map((s) => s.id) }).throwOnError()
  const { data, error } = await buyer.client.functions.invoke('create-order', { body: { event_id: ev!.id } })
  if (error) throw error
  return data as { demo: boolean; booking_id: string; order_id: string; amount: number }
}

async function pay(buyer: TestUser, body: Record<string, unknown>) {
  const { data, error } = await buyer.client.functions.invoke('demo-payment', { body })
  const res = (error as { context?: Response } | null)?.context
  return { data, status: res?.status ?? 200, body: res ? await res.json() : data }
}

describe('Test payments', () => {
  it('a test order carries the server price, and 4111... confirms it with tickets and QR codes', async () => {
    const buyer = await signUp()
    const order = await demoOrder(buyer, 2)
    expect(order).toMatchObject({ demo: true, amount: 50000 })
    expect(order.order_id).toMatch(/^demo_order_/)

    const res = await pay(buyer, { order_id: order.order_id, ...GOOD })
    expect(res.status).toBe(200)
    expect(res.data).toEqual({ booking_id: order.booking_id, status: 'confirmed' })

    const { data: booking } = await buyer.client.from('bookings').select('status, payment_provider, amount_paise').eq('id', order.booking_id).single()
    expect(booking).toEqual({ status: 'confirmed', payment_provider: 'demo', amount_paise: 50000 })
    const { data: tickets } = await buyer.client.from('tickets').select('qr_path').eq('booking_id', order.booking_id)
    expect(tickets).toHaveLength(2)
    expect(tickets!.every((t) => t.qr_path)).toBe(true)

    // Paying again changes nothing.
    const again = await pay(buyer, { order_id: order.order_id, ...GOOD })
    expect(again.data?.status).toBe('already_confirmed')
    expect((await buyer.client.from('tickets').select('id').eq('booking_id', order.booking_id)).data).toHaveLength(2)
  })

  it('the decline card declines, other cards and bad details are refused, and nothing is booked', async () => {
    const buyer = await signUp()
    const order = await demoOrder(buyer, 1)
    const declined = await pay(buyer, { order_id: order.order_id, ...GOOD, card_number: '4000 0000 0000 0002' })
    expect(declined.status).toBe(402)
    expect(declined.body.error).toMatch(/declined/i)
    const realCard = await pay(buyer, { order_id: order.order_id, ...GOOD, card_number: '5555 5555 5555 4444' })
    expect(realCard.status).toBe(400)
    const expired = await pay(buyer, { order_id: order.order_id, ...GOOD, expiry: '01/20' })
    expect(expired.status).toBe(400)
    const badCvv = await pay(buyer, { order_id: order.order_id, ...GOOD, cvv: '12' })
    expect(badCvv.status).toBe(400)

    const { data } = await serviceClient().from('bookings').select('status').eq('id', order.booking_id).single()
    expect(data?.status).toBe('pending')
    expect((await serviceClient().from('tickets').select('id').eq('booking_id', order.booking_id)).data).toEqual([])
  })

  it("nobody can pay someone else's order, or settle a non-test order", async () => {
    const [owner, other] = await Promise.all([signUp(), signUp()])
    const order = await demoOrder(owner, 1)
    const foreign = await pay(other, { order_id: order.order_id, ...GOOD })
    expect(foreign.status).toBe(404)
    const forged = await pay(other, { order_id: 'order_RealRazorpayId', ...GOOD })
    expect(forged.status).toBe(400)
    const anon = await fetch(`${(await import('./helpers.ts')).API_URL}/functions/v1/demo-payment`, { method: 'POST', body: JSON.stringify({ order_id: order.order_id, ...GOOD }) })
    expect(anon.status).toBe(401)
  })
})
